use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use copc_core::LasPointRecord;
use copc_writer::CopcWriterParams;
use pcv_convert::preview::{
    PreviewChannel, PreviewFeed, PreviewSink, PreviewSource, PreviewUpdate,
};
use pcv_convert::stage_timings::ConversionStageTimings;
use pcv_convert::streaming::{
    convert_and_timings, convert_and_timings_with_preview, AtomicCancel, ReadProgress,
};

const POINTS_ABOVE_THE_PREVIEW_THRESHOLD: u32 = 1_050_000;
const SMALL_TEST_CAP: u64 = 20_000;
const SHORT_PUBLISH_INTERVAL: Duration = Duration::from_millis(20);

const FORMAT_WITH_COLOR: u8 = 2;
const FORMAT_WITHOUT_COLOR: u8 = 0;

fn write_grid_las(path: &Path, point_count: u32) {
    write_grid_las_in_format(path, point_count, FORMAT_WITH_COLOR);
}

fn write_grid_las_in_format(path: &Path, point_count: u32, format: u8) {
    let mut builder = las::Builder::from((1, 2));
    builder.point_format = las::point::Format::new(format).expect("point format");
    builder.point_format.is_compressed = path.extension().is_some_and(|e| e == "laz");
    let has_color = builder.point_format.has_color;
    let header = builder.into_header().expect("valid header");
    let mut writer = las::Writer::from_path(path, header).expect("LAS writer");
    for i in 0..point_count {
        let point = las::Point {
            x: f64::from(i % 1000) * 0.1,
            y: f64::from(i / 1000) * 0.1,
            z: f64::from(i % 7),
            intensity: (i % 65_000) as u16,
            color: has_color.then(|| las::Color::new((i % 256) as u16 * 256, 0, 65_535)),
            ..Default::default()
        };
        writer.write_point(point).expect("write point");
    }
    writer.close().expect("close LAS writer");
}

fn convert_file<P: PreviewSink>(
    source: &Path,
    output: &Path,
    spill_dir: &Path,
    cancel: &AtomicCancel,
    on_progress: impl FnMut(ReadProgress),
    preview: Option<P>,
) -> copc_core::Result<()> {
    std::fs::create_dir_all(spill_dir).expect("spill dir");
    let file = std::io::BufReader::new(std::fs::File::open(source).expect("open source"));
    let mut timings = ConversionStageTimings::default();
    let params = CopcWriterParams::default();
    match preview {
        Some(preview) => convert_and_timings_with_preview(
            file,
            output,
            spill_dir,
            &params,
            cancel,
            on_progress,
            preview,
            &mut timings,
        ),
        None => convert_and_timings(
            file,
            output,
            spill_dir,
            &params,
            cancel,
            on_progress,
            &mut timings,
        ),
    }
}

fn not_cancelled() -> AtomicCancel {
    AtomicCancel(Arc::new(AtomicBool::new(false)))
}

#[derive(Default)]
struct RecordingSink {
    begun: Vec<PreviewSource>,
    indices: Vec<u64>,
    batch_ends: usize,
}

impl PreviewSink for &mut RecordingSink {
    fn begin(&mut self, source: &PreviewSource) {
        self.begun.push(*source);
    }
    fn accept(&mut self, index: u64, _point: &LasPointRecord) {
        self.indices.push(index);
    }
    fn end_of_batch(&mut self) {
        self.batch_ends += 1;
    }
}

#[test]
fn the_preview_sink_sees_every_point_once_in_reading_order() {
    let dir = tempfile::tempdir().expect("tempdir");
    let source = dir.path().join("grid.las");
    write_grid_las(&source, 5_000);
    let mut sink = RecordingSink::default();

    convert_file(
        &source,
        &dir.path().join("out.copc.laz"),
        &dir.path().join("spill"),
        &not_cancelled(),
        |_| {},
        Some(&mut sink),
    )
    .expect("convert");

    assert_eq!(sink.begun.len(), 1);
    assert_eq!(sink.begun[0].total_points, 5_000);
    assert!(sink.begun[0].has_color);
    assert_eq!(sink.indices, (0..5_000).collect::<Vec<u64>>());
    assert!(sink.batch_ends >= 1);
}

#[test]
fn the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_feed() {
    assert_same_copc_with_and_without_the_preview("grid.las", FORMAT_WITH_COLOR);
}

#[test]
fn the_copc_of_a_las_without_color_is_byte_for_byte_the_same_with_and_without_the_preview_feed() {
    assert_same_copc_with_and_without_the_preview("grid.las", FORMAT_WITHOUT_COLOR);
}

#[test]
fn the_copc_of_a_laz_is_byte_for_byte_the_same_with_and_without_the_preview_feed() {
    assert_same_copc_with_and_without_the_preview("grid.laz", FORMAT_WITH_COLOR);
}

fn assert_same_copc_with_and_without_the_preview(file_name: &str, format: u8) {
    let dir = tempfile::tempdir().expect("tempdir");
    let source = dir.path().join(file_name);
    write_grid_las_in_format(&source, POINTS_ABOVE_THE_PREVIEW_THRESHOLD, format);
    let written = las::Reader::from_path(&source).expect("read back");
    let written_format = written.header().point_format();
    assert_eq!(written_format.is_compressed, file_name.ends_with(".laz"));
    assert_eq!(written_format.has_color, format == FORMAT_WITH_COLOR);
    drop(written);

    let without = dir.path().join("without.copc.laz");
    convert_file::<PreviewFeed>(
        &source,
        &without,
        &dir.path().join("spill-a"),
        &not_cancelled(),
        |_| {},
        None,
    )
    .expect("convert without preview");

    let channel = PreviewChannel::new(Arc::new(AtomicBool::new(false)));
    let with = dir.path().join("with.copc.laz");
    convert_file(
        &source,
        &with,
        &dir.path().join("spill-b"),
        &not_cancelled(),
        |_| {},
        Some(PreviewFeed::new(channel.clone(), SMALL_TEST_CAP)),
    )
    .expect("convert with preview");

    assert!(
        channel.stored_points() > 0,
        "the preview feed must have been active for this comparison to mean anything"
    );
    let without_bytes = std::fs::read(&without).expect("read without");
    let with_bytes = std::fs::read(&with).expect("read with");
    assert_eq!(without_bytes.len(), with_bytes.len());
    assert!(without_bytes == with_bytes, "COPC bytes differ");
}

#[test]
fn cancelling_stops_the_preview_and_no_update_goes_out_afterwards() {
    let dir = tempfile::tempdir().expect("tempdir");
    let source = dir.path().join("grid.las");
    write_grid_las(&source, POINTS_ABOVE_THE_PREVIEW_THRESHOLD);

    let cancel_flag = Arc::new(AtomicBool::new(false));
    let channel = PreviewChannel::new(cancel_flag.clone());
    let updates_after_cancel = Arc::new(Mutex::new(0usize));
    let publisher = {
        let channel = channel.clone();
        let cancel_flag = cancel_flag.clone();
        let updates_after_cancel = updates_after_cancel.clone();
        std::thread::spawn(move || {
            channel.run_publisher(SHORT_PUBLISH_INTERVAL, |_update: PreviewUpdate| {
                if cancel_flag.load(Ordering::Relaxed) {
                    *updates_after_cancel.lock().expect("lock") += 1;
                }
            });
        })
    };

    let flag_for_progress = cancel_flag.clone();
    let stored_at_cancel = Arc::new(Mutex::new(None::<u64>));
    let stored_at_cancel_in_progress = stored_at_cancel.clone();
    let channel_in_progress = channel.clone();
    let result = convert_file(
        &source,
        &dir.path().join("out.copc.laz"),
        &dir.path().join("spill"),
        &AtomicCancel(cancel_flag.clone()),
        move |progress| {
            if progress.points_read >= 600_000 && !flag_for_progress.load(Ordering::Relaxed) {
                flag_for_progress.store(true, Ordering::Relaxed);
                *stored_at_cancel_in_progress.lock().expect("lock") =
                    Some(channel_in_progress.stored_points());
            }
        },
        Some(PreviewFeed::new(channel.clone(), SMALL_TEST_CAP)),
    );
    channel.close();
    publisher.join().expect("publisher thread");

    assert!(matches!(result, Err(copc_core::Error::Cancelled)));
    let stored_at_cancel = stored_at_cancel.lock().expect("lock").expect("cancelled");
    assert_eq!(channel.stored_points(), stored_at_cancel);
    assert_eq!(*updates_after_cancel.lock().expect("lock"), 0);
}
