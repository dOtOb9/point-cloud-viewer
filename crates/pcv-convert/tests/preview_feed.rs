use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use copc_core::LasPointRecord;
use pcv_convert::preview::feed::PREVIEW_PENDING_LIMIT;
use pcv_convert::preview::store::MAX_TOTAL_POINTS_WITHOUT_PREVIEW;
use pcv_convert::preview::{PreviewChannel, PreviewFeed, PreviewSink, PreviewSource};

fn source(total_points: u64) -> PreviewSource {
    PreviewSource {
        bounds_min: [0.0, 0.0, 0.0],
        bounds_max: [100.0, 100.0, 1.0],
        total_points,
        has_color: true,
    }
}

fn record(index: u64) -> LasPointRecord {
    LasPointRecord {
        x: (index % 1_000) as f64 * 0.1,
        y: (index / 1_000 % 1_000) as f64 * 0.1,
        z: 0.5,
        intensity: 0,
        return_number: 1,
        number_of_returns: 1,
        classification: 1,
        scan_direction_flag: false,
        edge_of_flight_line: false,
        scan_angle: 0.0,
        user_data: 0,
        point_source_id: 0,
        synthetic: false,
        key_point: false,
        withheld: false,
        overlap: false,
        scan_channel: 0,
        gps_time: 0.0,
        red: 0,
        green: 0,
        blue: 0,
        nir: 0,
        wave_packet_descriptor_index: 0,
        byte_offset_to_waveform_data: 0,
        waveform_packet_size: 0,
        return_point_waveform_location: 0.0,
        extra_bytes: Vec::new(),
    }
}

#[test]
fn does_not_receive_points_for_a_source_of_one_million_points_or_fewer() {
    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    let mut feed = PreviewFeed::new(channel.clone(), 1_000);
    feed.begin(&source(MAX_TOTAL_POINTS_WITHOUT_PREVIEW));
    for i in 0..10_000 {
        feed.accept(i, &record(i));
    }
    feed.end_of_batch();
    assert!(!feed.is_receiving());
    assert_eq!(feed.pending_points(), 0);
    assert_eq!(channel.stored_points(), 0);
}

#[test]
fn holds_at_most_the_pending_limit_between_batch_ends() {
    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    let cap = 1_000_000;
    let mut feed = PreviewFeed::new(channel.clone(), cap);
    feed.begin(&source(cap + 1));
    let mut peak_pending = 0;
    for i in 0..3_000_000 {
        feed.accept(i, &record(i));
        peak_pending = peak_pending.max(feed.pending_points());
    }
    assert!(peak_pending <= PREVIEW_PENDING_LIMIT);
    assert!(channel.stored_points() <= cap);
    assert!(channel.stored_points() > 0);
}

#[test]
fn stops_receiving_once_the_conversion_is_cancelled() {
    let cancel = Arc::new(AtomicBool::new(false));
    let channel = PreviewChannel::new(cancel.clone());
    let mut feed = PreviewFeed::new(channel.clone(), 100_000);
    feed.begin(&source(2_000_000));
    for i in 0..100_000 {
        feed.accept(i, &record(i));
    }
    feed.end_of_batch();
    let stored = channel.stored_points();
    assert!(stored > 0);

    cancel.store(true, Ordering::Relaxed);
    for i in 100_000..200_000 {
        feed.accept(i, &record(i));
    }
    feed.end_of_batch();
    assert!(!feed.is_receiving());
    assert_eq!(channel.stored_points(), stored);
}
