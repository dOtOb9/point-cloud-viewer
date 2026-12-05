use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use pcv_convert::preview::channel::{next_publisher_step, PublisherStep, PublisherView};
use pcv_convert::preview::store::{sample_level, PREVIEW_GRID_SIDE};
use pcv_convert::preview::{
    PreviewChannel, PreviewPoint, PreviewReadError, PreviewSource, PreviewStore, PreviewUpdate,
};

const SIDE: f64 = 160.0;
const CELL: f64 = SIDE / PREVIEW_GRID_SIDE as f64;
const WAIT_LIMIT: Duration = Duration::from_secs(5);

fn store() -> PreviewStore {
    PreviewStore::new(
        PreviewSource {
            bounds_min: [0.0, 0.0, 0.0],
            bounds_max: [SIDE, SIDE, 1.0],
            total_points: 2_000_000,
            has_color: false,
        },
        1_000_000,
    )
    .expect("store")
}

fn points_in_cell(first_index: u64, count: usize, cell: usize) -> Vec<PreviewPoint> {
    let (ix, iy) = (cell % PREVIEW_GRID_SIDE, cell / PREVIEW_GRID_SIDE);
    (first_index..)
        .filter(|&i| sample_level(i) >= 1)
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

struct Published {
    at: Instant,
    update: PreviewUpdate,
}

fn spawn_publisher(
    channel: &Arc<PreviewChannel>,
    interval: Duration,
) -> (std::thread::JoinHandle<()>, mpsc::Receiver<Published>) {
    let (sender, receiver) = mpsc::channel();
    let channel = channel.clone();
    let handle = std::thread::spawn(move || {
        channel.run_publisher(interval, |update| {
            let _ = sender.send(Published {
                at: Instant::now(),
                update,
            });
        });
    });
    (handle, receiver)
}

fn not_cancelled() -> Arc<AtomicBool> {
    Arc::new(AtomicBool::new(false))
}

#[test]
fn the_first_update_goes_out_as_soon_as_points_arrive() {
    let channel = PreviewChannel::new(not_cancelled());
    channel.start(store());
    let (publisher, updates) = spawn_publisher(&channel, Duration::from_secs(60));

    let added_at = Instant::now();
    channel.add(&points_in_cell(0, 5, 0));
    let first = updates.recv_timeout(WAIT_LIMIT).expect("first update");
    assert!(first.at.duration_since(added_at) < Duration::from_secs(1));
    assert_eq!(first.update.nodes.len(), 1);

    channel.close();
    publisher.join().expect("publisher");
}

#[test]
fn updates_are_an_interval_apart_and_fold_the_changes_in_between() {
    let interval = Duration::from_millis(200);
    let channel = PreviewChannel::new(not_cancelled());
    channel.start(store());
    let (publisher, updates) = spawn_publisher(&channel, interval);

    let started = Instant::now();
    for cell in 0..100 {
        channel.add(&points_in_cell(cell as u64 * 1_000, 3, cell));
        std::thread::sleep(Duration::from_millis(10));
    }
    let adding_took = started.elapsed();
    channel.close();
    publisher.join().expect("publisher");

    let published: Vec<Published> = updates.try_iter().collect();
    let sent_while_running = &published[..published.len().saturating_sub(1)];
    for pair in sent_while_running.windows(2) {
        let gap = pair[1].at.duration_since(pair[0].at);
        assert!(gap >= interval - Duration::from_millis(5), "gap {gap:?}");
    }
    let most = adding_took.as_millis() / interval.as_millis() + 2;
    assert!(
        published.len() as u128 <= most,
        "{} updates in {adding_took:?}",
        published.len()
    );
    assert!(published.len() < 100);
    let last = published.last().expect("at least one update");
    assert_eq!(last.update.nodes.len(), 100);
}

#[test]
fn closing_still_sends_the_changes_made_since_the_last_update() {
    let interval = Duration::from_millis(100);
    let channel = PreviewChannel::new(not_cancelled());
    channel.start(store());
    let (publisher, updates) = spawn_publisher(&channel, interval);

    channel.add(&points_in_cell(0, 5, 0));
    updates.recv_timeout(WAIT_LIMIT).expect("first update");
    channel.add(&points_in_cell(10_000, 5, 1));
    channel.close();
    publisher.join().expect("publisher");

    let last = updates.try_iter().last().expect("final update");
    assert_eq!(last.update.nodes.len(), 2);
}

#[test]
fn nothing_is_received_or_sent_after_the_conversion_is_cancelled() {
    let cancel = not_cancelled();
    let channel = PreviewChannel::new(cancel.clone());
    channel.start(store());
    channel.add(&points_in_cell(0, 5, 0));
    cancel.store(true, Ordering::Relaxed);

    assert_eq!(channel.add(&points_in_cell(10_000, 5, 1)), None);
    let (publisher, updates) = spawn_publisher(&channel, Duration::from_millis(50));
    publisher.join().expect("publisher stops on its own");
    assert!(updates.try_iter().next().is_none());
    assert_eq!(channel.stored_points(), 5);
}

#[test]
fn the_store_stays_readable_after_the_channel_is_closed() {
    let channel = PreviewChannel::new(not_cancelled());
    assert_eq!(
        channel.read_node("cell-0-0@g1"),
        Err(PreviewReadError::Gone)
    );
    channel.start(store());
    channel.add(&points_in_cell(0, 5, 0));
    let (publisher, updates) = spawn_publisher(&channel, Duration::from_millis(50));
    updates.recv_timeout(WAIT_LIMIT).expect("update");
    channel.close();
    publisher.join().expect("publisher");

    assert!(channel.read_node("cell-0-0@g1").is_ok());
    assert_eq!(channel.add(&points_in_cell(10_000, 5, 1)), None);
}

#[test]
fn discarding_frees_the_store_and_stops_the_publisher_without_sending() {
    let channel = PreviewChannel::new(not_cancelled());
    channel.start(store());
    channel.add(&points_in_cell(0, 5, 0));
    channel.discard();
    let (publisher, updates) = spawn_publisher(&channel, Duration::from_millis(50));
    publisher.join().expect("publisher stops on its own");

    assert!(updates.try_iter().next().is_none());
    assert_eq!(channel.stored_points(), 0);
    assert_eq!(
        channel.read_node("cell-0-0@g1"),
        Err(PreviewReadError::Gone)
    );
    assert_eq!(channel.add(&points_in_cell(10_000, 5, 1)), None);
}

#[test]
fn every_update_carries_the_source_it_was_made_from() {
    let channel = PreviewChannel::new(not_cancelled());
    let store = store();
    let source = *store.source();
    channel.start(store);
    channel.add(&points_in_cell(0, 5, 0));
    let (publisher, updates) = spawn_publisher(&channel, Duration::from_millis(50));
    let first = updates.recv_timeout(WAIT_LIMIT).expect("update");
    channel.close();
    publisher.join().expect("publisher");
    assert_eq!(first.update.source, source);
}

fn view() -> PublisherView {
    PublisherView {
        cancelled: false,
        closed: false,
        has_changes: true,
        since_last_publish: Some(Duration::from_millis(100)),
        interval: Duration::from_millis(500),
    }
}

#[test]
fn the_publisher_waits_out_the_interval_while_the_conversion_runs() {
    assert_eq!(
        next_publisher_step(view()),
        PublisherStep::Wait(Duration::from_millis(400))
    );
    assert_eq!(
        next_publisher_step(PublisherView {
            since_last_publish: Some(Duration::from_millis(500)),
            ..view()
        }),
        PublisherStep::Publish
    );
    assert_eq!(
        next_publisher_step(PublisherView {
            since_last_publish: None,
            ..view()
        }),
        PublisherStep::Publish
    );
    assert_eq!(
        next_publisher_step(PublisherView {
            has_changes: false,
            ..view()
        }),
        PublisherStep::Wait(Duration::from_millis(500))
    );
}

#[test]
fn the_publisher_sends_the_last_changes_at_once_when_closed_and_then_stops() {
    assert_eq!(
        next_publisher_step(PublisherView {
            closed: true,
            ..view()
        }),
        PublisherStep::Publish
    );
    assert_eq!(
        next_publisher_step(PublisherView {
            closed: true,
            has_changes: false,
            ..view()
        }),
        PublisherStep::Stop
    );
}

#[test]
fn the_publisher_stops_on_cancel_whatever_else_holds() {
    for closed in [false, true] {
        for has_changes in [false, true] {
            for since_last_publish in [None, Some(Duration::ZERO), Some(Duration::from_secs(9))] {
                let step = next_publisher_step(PublisherView {
                    cancelled: true,
                    closed,
                    has_changes,
                    since_last_publish,
                    ..view()
                });
                assert_eq!(step, PublisherStep::Stop);
            }
        }
    }
}
