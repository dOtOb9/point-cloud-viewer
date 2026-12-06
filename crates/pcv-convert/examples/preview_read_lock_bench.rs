use std::fs::File;
use std::io::BufReader;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use copc_core::LasPointRecord;
use pcv_convert::preview::channel::PREVIEW_PUBLISH_INTERVAL;
use pcv_convert::preview::feed::PREVIEW_PENDING_LIMIT;
use pcv_convert::preview::store::sample_level;
use pcv_convert::preview::{
    preview_source_of_las_header, PreviewChannel, PreviewPoint, PreviewStore, PreviewUpdate,
    DESKTOP_PREVIEW_POINT_CAP,
};

const READ_BATCH_POINTS: u64 = 1024 * 1024;

#[derive(Clone, Copy)]
struct Span {
    start: Duration,
    end: Duration,
}

impl Span {
    fn length(&self) -> Duration {
        self.end.saturating_sub(self.start)
    }
}

struct NodeRead {
    span: Span,
    points: u32,
    ok: bool,
}

#[derive(PartialEq)]
enum Mode {
    WithReads,
    WithoutReads,
}

fn parse_mode(text: &str) -> Option<Mode> {
    match text {
        "with-reads" => Some(Mode::WithReads),
        "without-reads" => Some(Mode::WithoutReads),
        _ => None,
    }
}

fn read_every_node_of_each_update(
    channel: Arc<PreviewChannel>,
    updates: mpsc::Receiver<PreviewUpdate>,
    started: Instant,
    mode: Mode,
) -> Vec<NodeRead> {
    let mut reads = Vec::new();
    for update in updates {
        if mode == Mode::WithoutReads {
            continue;
        }
        let mut nodes = update.nodes;
        nodes.sort_by_key(|node| std::cmp::Reverse(node.point_count));
        for node in nodes {
            let start = started.elapsed();
            let ok = channel.read_node(&node.key).is_ok();
            let end = started.elapsed();
            reads.push(NodeRead {
                span: Span { start, end },
                points: node.point_count,
                ok,
            });
        }
    }
    reads
}

fn stall_of(add: Span, reads: &[NodeRead]) -> Duration {
    reads
        .iter()
        .filter(|read| read.span.start <= add.start && add.start < read.span.end)
        .map(|read| read.span.end.min(add.end).saturating_sub(add.start))
        .max()
        .unwrap_or(Duration::ZERO)
}

fn millis(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

fn median_millis(mut values: Vec<Duration>) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort();
    millis(values[values.len() / 2])
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (Some(mode), Some(input)) = (args.first().and_then(|m| parse_mode(m)), args.get(1)) else {
        eprintln!("usage: preview_read_lock_bench <with-reads|without-reads> <input.las/.laz>");
        std::process::exit(2);
    };
    let mut reader = match File::open(input)
        .map_err(|e| e.to_string())
        .and_then(|f| las::Reader::new(BufReader::new(f)).map_err(|e| e.to_string()))
    {
        Ok(reader) => reader,
        Err(e) => {
            eprintln!("cannot open {input}: {e}");
            std::process::exit(1);
        }
    };
    let source = preview_source_of_las_header(reader.header());
    let mut point_data = las::PointDataBuilder::new()
        .for_header(reader.header())
        .build();
    let Some(store) = PreviewStore::new(source, DESKTOP_PREVIEW_POINT_CAP) else {
        eprintln!("the input is too small for a preview");
        std::process::exit(1);
    };

    let started = Instant::now();
    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    let mut coarseness = store.coarseness();
    channel.start(store);
    let (sender, updates) = mpsc::channel();
    let publisher = {
        let channel = channel.clone();
        std::thread::spawn(move || {
            channel.run_publisher(PREVIEW_PUBLISH_INTERVAL, |update| {
                let _ = sender.send(update);
            })
        })
    };
    let node_reader = {
        let channel = channel.clone();
        std::thread::spawn(move || read_every_node_of_each_update(channel, updates, started, mode))
    };

    let mut adds: Vec<Span> = Vec::new();
    let mut pending: Vec<PreviewPoint> = Vec::new();
    let mut add_pending = |pending: &mut Vec<PreviewPoint>, coarseness: &mut u32| {
        if pending.is_empty() {
            return;
        }
        let start = started.elapsed();
        if let Some(next) = channel.add(pending) {
            *coarseness = next;
        }
        adds.push(Span {
            start,
            end: started.elapsed(),
        });
        pending.clear();
    };
    let mut index: u64 = 0;
    loop {
        let read = match reader.fill_points(READ_BATCH_POINTS, &mut point_data) {
            Ok(read) => read,
            Err(e) => {
                eprintln!("read failed: {e}");
                std::process::exit(1);
            }
        };
        if read == 0 {
            break;
        }
        for point in point_data.points().filter_map(Result::ok) {
            if sample_level(index) >= coarseness {
                let record = LasPointRecord::from_las_point(&point);
                pending.push(PreviewPoint {
                    index,
                    position: [record.x, record.y, record.z],
                    rgb: [record.red, record.green, record.blue],
                    intensity: record.intensity,
                    classification: record.classification,
                });
                if pending.len() >= PREVIEW_PENDING_LIMIT {
                    add_pending(&mut pending, &mut coarseness);
                }
            }
            index += 1;
        }
        add_pending(&mut pending, &mut coarseness);
    }
    channel.close();
    let _ = publisher.join();
    let reads = node_reader.join().unwrap_or_default();

    let largest = reads.iter().map(|r| r.points).max().unwrap_or(0);
    let largest_reads: Vec<Duration> = reads
        .iter()
        .filter(|r| r.points == largest)
        .map(|r| r.span.length())
        .collect();
    let all_reads: Vec<Duration> = reads.iter().map(|r| r.span.length()).collect();
    let stalls: Vec<Duration> = adds.iter().map(|add| stall_of(*add, &reads)).collect();
    let stalled: Vec<Duration> = stalls.iter().copied().filter(|s| !s.is_zero()).collect();
    let add_lengths: Vec<Duration> = adds.iter().map(Span::length).collect();

    println!("points                        : {index}");
    println!(
        "wall (s)                      : {:.3}",
        started.elapsed().as_secs_f64()
    );
    println!(
        "reads                         : {} ({} failed)",
        reads.len(),
        reads.iter().filter(|r| !r.ok).count()
    );
    println!("largest cell (points)         : {largest}");
    println!("largest cell reads            : {}", largest_reads.len());
    println!(
        "largest cell read median (ms) : {:.3}",
        median_millis(largest_reads.clone())
    );
    println!(
        "largest cell read max (ms)    : {:.3}",
        millis(largest_reads.iter().copied().max().unwrap_or_default())
    );
    println!(
        "any read max (ms)             : {:.3}",
        millis(all_reads.iter().copied().max().unwrap_or_default())
    );
    println!(
        "any read total (ms)           : {:.3}",
        millis(all_reads.iter().sum())
    );
    println!("adds                          : {}", adds.len());
    println!(
        "add median (ms)               : {:.3}",
        median_millis(add_lengths.clone())
    );
    println!(
        "add max (ms)                  : {:.3}",
        millis(add_lengths.iter().copied().max().unwrap_or_default())
    );
    println!(
        "add total (ms)                : {:.3}",
        millis(add_lengths.iter().sum())
    );
    println!("adds that waited for a read   : {}", stalled.len());
    println!(
        "wait for a read max (ms)      : {:.3}",
        millis(stalled.iter().copied().max().unwrap_or_default())
    );
    println!(
        "wait for reads total (ms)     : {:.3}",
        millis(stalled.iter().sum())
    );
}
