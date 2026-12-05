use std::fs::File;
use std::io::BufReader;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};

use copc_core::LasPointRecord;
use pcv_convert::preview::channel::PREVIEW_PUBLISH_INTERVAL;
use pcv_convert::preview::{
    preview_source_of_las_header, PreviewChannel, PreviewFeed, PreviewSink,
    DESKTOP_PREVIEW_POINT_CAP,
};

const READ_BATCH_POINTS: u64 = 1024 * 1024;

fn main() {
    let Some(input) = std::env::args().nth(1) else {
        eprintln!("usage: preview_cost_bench <input.las/.laz>");
        std::process::exit(2);
    };
    let mut reader = match File::open(&input)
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

    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    let publisher = {
        let channel = channel.clone();
        std::thread::spawn(move || channel.run_publisher(PREVIEW_PUBLISH_INTERVAL, |_| {}))
    };
    let mut feed = PreviewFeed::new(channel.clone(), DESKTOP_PREVIEW_POINT_CAP);

    let started = Instant::now();
    let mut feeding = Duration::ZERO;
    let mut index: u64 = 0;
    feed.begin(&source);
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
        let records: Vec<LasPointRecord> = point_data
            .points()
            .filter_map(Result::ok)
            .map(|p| LasPointRecord::from_las_point(&p))
            .collect();
        let feeding_started = Instant::now();
        for record in &records {
            feed.accept(index, record);
            index += 1;
        }
        feed.end_of_batch();
        feeding += feeding_started.elapsed();
    }
    channel.close();
    let publishing = publisher.join().unwrap_or_default();
    println!("points            : {index}");
    println!("wall (s)          : {:.3}", started.elapsed().as_secs_f64());
    println!("feed (s)          : {:.3}", feeding.as_secs_f64());
    println!("publish (s)       : {:.3}", publishing.as_secs_f64());
    println!("stored points     : {}", channel.stored_points());
}
