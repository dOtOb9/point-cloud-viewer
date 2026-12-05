use std::fs::File;
use std::io::BufReader;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use copc_core::NeverCancel;
use copc_writer::CopcWriterParams;
use pcv_convert::preview::channel::PREVIEW_PUBLISH_INTERVAL;
use pcv_convert::preview::{PreviewChannel, PreviewFeed, DESKTOP_PREVIEW_POINT_CAP};
use pcv_convert::stage_timings::ConversionStageTimings;
use pcv_convert::streaming::{convert_and_timings, convert_and_timings_with_preview};

struct PublishLog {
    first_update_at: Option<Duration>,
    first_update_nodes: usize,
    updates: usize,
    last_update_points: u64,
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (Some(mode), Some(input), Some(output), Some(spill)) =
        (args.first(), args.get(1), args.get(2), args.get(3))
    else {
        eprintln!(
            "usage: preview_bench <with|without> <input.las/.laz> <output.copc.laz> <spill_dir>"
        );
        std::process::exit(2);
    };
    let file = match File::open(input) {
        Ok(f) => BufReader::new(f),
        Err(e) => {
            eprintln!("cannot open {input}: {e}");
            std::process::exit(1);
        }
    };
    let mut timings = ConversionStageTimings::default();
    let params = CopcWriterParams::default();
    let started = Instant::now();
    let (result, log) = match mode.as_str() {
        "without" => (
            convert_and_timings(
                file,
                Path::new(output),
                Path::new(spill),
                &params,
                &NeverCancel,
                |_| {},
                &mut timings,
            ),
            None,
        ),
        "with" => {
            let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
            let log = Arc::new(Mutex::new(PublishLog {
                first_update_at: None,
                first_update_nodes: 0,
                updates: 0,
                last_update_points: 0,
            }));
            let publisher = {
                let channel = channel.clone();
                let log = log.clone();
                std::thread::spawn(move || {
                    channel.run_publisher(PREVIEW_PUBLISH_INTERVAL, |update| {
                        if let Ok(mut log) = log.lock() {
                            if log.first_update_at.is_none() {
                                log.first_update_at = Some(started.elapsed());
                                log.first_update_nodes = update.nodes.len();
                            }
                            log.updates += 1;
                            log.last_update_points =
                                update.nodes.iter().map(|n| u64::from(n.point_count)).sum();
                        }
                    });
                })
            };
            let result = convert_and_timings_with_preview(
                file,
                Path::new(output),
                Path::new(spill),
                &params,
                &NeverCancel,
                |_| {},
                PreviewFeed::new(channel.clone(), DESKTOP_PREVIEW_POINT_CAP),
                &mut timings,
            );
            channel.close();
            if publisher.join().is_err() {
                eprintln!("publisher thread panicked");
            }
            (result, Some(log))
        }
        other => {
            eprintln!("unknown mode {other} (with|without)");
            std::process::exit(2);
        }
    };
    let wall = started.elapsed().as_secs_f64();
    if let Err(e) = result {
        eprintln!("conversion failed: {e}");
        std::process::exit(1);
    }
    println!("mode              : {mode}");
    println!("wall (s)          : {wall:.3}");
    println!("stage total (s)   : {:.3}", timings.total().as_secs_f64());
    if let Some(log) = log {
        if let Ok(log) = log.lock() {
            match log.first_update_at {
                Some(at) => println!("first preview (s) : {:.3}", at.as_secs_f64()),
                None => println!("first preview (s) : none"),
            }
            println!("first nodes       : {}", log.first_update_nodes);
            println!("updates           : {}", log.updates);
            println!("last points       : {}", log.last_update_points);
        }
    }
}
