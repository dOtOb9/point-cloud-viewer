use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use pcv_convert::preview::store::{sample_level, PREVIEW_GRID_SIDE};
use pcv_convert::preview::{
    PreviewChannel, PreviewPoint, PreviewSource, PreviewStore, PreviewUpdate,
};

const SIDE: f64 = 160.0;
const CELL: f64 = SIDE / PREVIEW_GRID_SIDE as f64;
const WAIT_LIMIT: Duration = Duration::from_secs(5);
const LONG_PUBLISH_INTERVAL: Duration = Duration::from_secs(30);
const CLOSE_TIME_LIMIT: Duration = Duration::from_secs(5);

fn store(cap: u64) -> PreviewStore {
    PreviewStore::new(
        PreviewSource {
            bounds_min: [0.0, 0.0, 0.0],
            bounds_max: [SIDE, SIDE, 1.0],
            total_points: 2_000_000,
            has_color: false,
        },
        cap,
    )
    .expect("store")
}

fn points_in_cell(
    first_index: u64,
    count: usize,
    cell: usize,
    min_level: u32,
) -> Vec<PreviewPoint> {
    let (ix, iy) = (cell % PREVIEW_GRID_SIDE, cell / PREVIEW_GRID_SIDE);
    (first_index..)
        .filter(|&i| sample_level(i) >= min_level)
        .take(count)
        .map(|index| PreviewPoint {
            index,
            position: [(ix as f64 + 0.5) * CELL, (iy as f64 + 0.5) * CELL, 0.5],
            rgb: [0, 0, 0],
            intensity: 0,
            classification: 1,
        })
        .collect()
}

fn spawn_publisher(
    channel: &Arc<PreviewChannel>,
) -> (std::thread::JoinHandle<()>, mpsc::Receiver<PreviewUpdate>) {
    let (sender, receiver) = mpsc::channel();
    let channel = channel.clone();
    let handle = std::thread::spawn(move || {
        channel.run_publisher(LONG_PUBLISH_INTERVAL, |update| {
            let _ = sender.send(update);
        });
    });
    (handle, receiver)
}

#[test]
fn closing_right_after_an_update_does_not_hold_the_conversion_for_the_publish_interval() {
    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    channel.start(store(1_000_000));
    let (publisher, updates) = spawn_publisher(&channel);
    channel.add(&points_in_cell(0, 100, 0, 1));
    updates.recv_timeout(WAIT_LIMIT).expect("first update");
    channel.add(&points_in_cell(1_000_000, 100, 1, 1));

    let closing = Instant::now();
    channel.close();
    publisher.join().expect("publisher");
    let held = closing.elapsed();

    assert!(
        held < CLOSE_TIME_LIMIT,
        "closing held the caller for {held:?}"
    );
}

#[test]
fn every_key_of_the_last_update_sent_before_a_cancel_stays_readable() {
    let cancel = Arc::new(AtomicBool::new(false));
    let channel = PreviewChannel::new(cancel.clone());
    let small = store(200);
    let k = small.coarseness();
    channel.start(small);
    let (publisher, updates) = spawn_publisher(&channel);
    channel.add(&points_in_cell(0, 150, 0, k));
    let last_sent = updates.recv_timeout(WAIT_LIMIT).expect("first update");
    channel.add(&points_in_cell(1u64 << 40, 150, 1, k));
    cancel.store(true, Ordering::Relaxed);
    channel.close();
    publisher.join().expect("publisher");
    let sent_after_cancel: Vec<PreviewUpdate> = updates.try_iter().collect();

    assert!(sent_after_cancel.is_empty());
    for node in &last_sent.nodes {
        assert!(
            channel.read_node(&node.key).is_ok(),
            "{} is in the hierarchy the screen holds but cannot be read: {:?}",
            node.key,
            channel.read_node(&node.key)
        );
    }
}
