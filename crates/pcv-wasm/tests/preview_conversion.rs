use std::path::Path;

use copc_core::{serialize_le, LasPointRecord, NeverCancel, StreamingLayout};
use copc_writer::{
    write_copc_from_spill_with_fs, CopcWriteMetadata, CopcWriterParams, MemoryScratchFs,
    SpillWriter,
};
use pcv_core::conversion_preview::{
    preview_source_of_las_header, PreviewReadError, PreviewSource, PREVIEW_GRID_SIDE,
};
use pcv_core::{HEADER_BYTES, POINT_STRIDE};
use pcv_wasm::intake::{deserialize_records, ConversionIntake};
use pcv_wasm::preview::{node_or_gone, start_preview, ConversionPreviewDto, PreviewHandle};

const POINTS_ABOVE_THE_PREVIEW_THRESHOLD: u32 = 1_050_000;
const SMALL_TEST_CAP: u64 = 20_000;
const SEQUENTIAL_BATCH_POINTS: u64 = 64 * 1024;
const PARALLEL_BATCH_POINTS: usize = 64 * 1024;
const PARALLEL_WORKERS: usize = 3;
const PUBLISH_EVERY_BATCHES: usize = 4;
const MAX_POINTS_PER_NODE: u32 = 20_000;
const CONVERSION_ID: f64 = 7.0;

fn write_grid_las(path: &Path, point_count: u32) {
    let mut builder = las::Builder::from((1, 2));
    builder.point_format = las::point::Format::new(2).expect("point format");
    let header = builder.into_header().expect("valid header");
    let mut writer = las::Writer::from_path(path, header).expect("LAS writer");
    for i in 0..point_count {
        let point = las::Point {
            x: f64::from(i % 1000) * 0.1,
            y: f64::from(i / 1000) * 0.1,
            z: f64::from(i % 7),
            intensity: (i % 65_000) as u16,
            color: Some(las::Color::new((i % 256) as u16 * 256, 0, 65_535)),
            ..Default::default()
        };
        writer.write_point(point).expect("write point");
    }
    writer.close().expect("close LAS writer");
}

struct Input {
    source: PreviewSource,
    layout: StreamingLayout,
    records: Vec<LasPointRecord>,
}

fn read_input(path: &Path) -> Input {
    let mut reader = las::Reader::from_path(path).expect("LAS reader");
    let source = preview_source_of_las_header(reader.header());
    let layout = StreamingLayout::from_las_header(reader.header());
    let mut point_data = las::PointDataBuilder::new()
        .for_header(reader.header())
        .build();
    let mut records = Vec::new();
    while reader
        .fill_points(SEQUENTIAL_BATCH_POINTS, &mut point_data)
        .expect("fill points")
        > 0
    {
        records.extend(
            point_data
                .points()
                .map(|p| LasPointRecord::from_las_point(&p.expect("point"))),
        );
    }
    Input {
        source,
        layout,
        records,
    }
}

fn sequential_batches(input: &Input) -> Vec<Vec<LasPointRecord>> {
    input
        .records
        .chunks(SEQUENTIAL_BATCH_POINTS as usize)
        .map(<[LasPointRecord]>::to_vec)
        .collect()
}

fn serialized(records: &[LasPointRecord], layout: &StreamingLayout) -> Vec<u8> {
    let width = layout.record_width();
    let mut bytes = vec![0u8; records.len() * width];
    for (record, out) in records.iter().zip(bytes.chunks_exact_mut(width)) {
        serialize_le(record, layout, out).expect("serialize");
    }
    bytes
}

fn parallel_batches_in_arrival_order(input: &Input) -> Vec<Vec<u8>> {
    let per_worker = input.records.len().div_ceil(PARALLEL_WORKERS);
    let ranges: Vec<Vec<&[LasPointRecord]>> = input
        .records
        .chunks(per_worker)
        .map(|range| range.chunks(PARALLEL_BATCH_POINTS).collect())
        .collect();
    let longest = ranges.iter().map(Vec::len).max().unwrap_or(0);
    let mut arrivals = Vec::new();
    for turn in 0..longest {
        for range in ranges.iter().rev() {
            if let Some(batch) = range.get(turn) {
                arrivals.push(serialized(batch, &input.layout));
            }
        }
    }
    arrivals
}

enum Feed {
    Sequential(Vec<Vec<LasPointRecord>>),
    Parallel(Vec<Vec<u8>>),
}

struct Converted {
    copc: Vec<u8>,
    preview: Option<PreviewHandle>,
    updates: Vec<ConversionPreviewDto>,
    peak_retained_bytes: usize,
}

fn convert(input: &Input, feed: &Feed, preview_cap: Option<u64>) -> Converted {
    let fs = MemoryScratchFs::new();
    let spill = SpillWriter::create(&fs, input.layout.clone(), None).expect("spill");
    let mut intake = ConversionIntake::new(spill);
    let preview =
        preview_cap.and_then(|cap| start_preview(&mut intake, input.source, CONVERSION_ID, cap));
    let mut updates = Vec::new();
    let mut peak_retained_bytes = 0;
    let mut after_batch = |batch: usize, preview: &Option<PreviewHandle>| {
        if let Some(preview) = preview {
            peak_retained_bytes = peak_retained_bytes.max(preview.retained_bytes().expect("size"));
            if batch.is_multiple_of(PUBLISH_EVERY_BATCHES) {
                updates.extend(preview.publish().expect("publish"));
            }
        }
    };
    match feed {
        Feed::Sequential(batches) => {
            for (batch, records) in batches.iter().enumerate() {
                intake.push_records(records).expect("push records");
                after_batch(batch, &preview);
            }
        }
        Feed::Parallel(arrivals) => {
            for (batch, bytes) in arrivals.iter().enumerate() {
                let records = deserialize_records(bytes, &input.layout).expect("deserialize");
                intake.push_records(&records).expect("push records");
                after_batch(batch, &preview);
            }
        }
    }
    if let Some(preview) = &preview {
        updates.extend(preview.publish().expect("last publish"));
    }
    assert_eq!(intake.points_fed(), input.records.len() as u64);

    let reader = intake.into_spill().finalize().expect("finalize");
    let output = Path::new("out.copc.laz");
    write_copc_from_spill_with_fs(
        &fs,
        output,
        reader,
        &CopcWriterParams::new(MAX_POINTS_PER_NODE),
        &NeverCancel,
        &CopcWriteMetadata::default(),
    )
    .expect("write COPC");
    Converted {
        copc: fs.take_output(output).expect("output"),
        preview,
        updates,
        peak_retained_bytes,
    }
}

fn grid_input(dir: &Path, point_count: u32) -> Input {
    let path = dir.join("grid.las");
    write_grid_las(&path, point_count);
    read_input(&path)
}

fn retained_bytes_limit(cap: u64) -> usize {
    3 * (POINT_STRIDE + 1) * cap as usize + PREVIEW_GRID_SIDE * PREVIEW_GRID_SIDE * HEADER_BYTES
}

fn assert_preview_covers_the_input(converted: &Converted) {
    let preview = converted
        .preview
        .as_ref()
        .expect("a preview for an input above 1M points");
    let last = converted.updates.last().expect("at least one update");
    assert_eq!(last.conversion_id, CONVERSION_ID);
    assert_eq!(
        last.total_points,
        f64::from(POINTS_ABOVE_THE_PREVIEW_THRESHOLD)
    );
    assert!(last.has_color);
    assert!(last.nodes.len() > PREVIEW_GRID_SIDE);
    let mut points = 0u64;
    for node in &last.nodes {
        let bytes = preview
            .read_node(&node.key)
            .expect("read")
            .expect("a key of the last update is readable");
        assert_eq!(
            bytes.len(),
            HEADER_BYTES + node.point_count as usize * POINT_STRIDE
        );
        points += u64::from(node.point_count);
    }
    assert!(
        points > SMALL_TEST_CAP / 4,
        "only {points} points in the preview"
    );
    assert!(points <= SMALL_TEST_CAP);
}

#[test]
fn the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_on_the_sequential_path() {
    let dir = tempfile::tempdir().expect("temp dir");
    let input = grid_input(dir.path(), POINTS_ABOVE_THE_PREVIEW_THRESHOLD);
    let feed = Feed::Sequential(sequential_batches(&input));

    let without = convert(&input, &feed, None);
    let with = convert(&input, &feed, Some(SMALL_TEST_CAP));

    assert!(without.preview.is_none());
    assert!(
        with.copc == without.copc,
        "the COPC changed with the preview"
    );
    assert_preview_covers_the_input(&with);
}

#[test]
fn the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_on_the_parallel_path() {
    let dir = tempfile::tempdir().expect("temp dir");
    let input = grid_input(dir.path(), POINTS_ABOVE_THE_PREVIEW_THRESHOLD);
    let feed = Feed::Parallel(parallel_batches_in_arrival_order(&input));

    let without = convert(&input, &feed, None);
    let with = convert(&input, &feed, Some(SMALL_TEST_CAP));

    assert!(
        with.copc == without.copc,
        "the COPC changed with the preview"
    );
    assert_preview_covers_the_input(&with);
}

#[test]
fn both_paths_number_the_points_in_the_order_they_arrive_and_fill_the_same_kind_of_store() {
    let dir = tempfile::tempdir().expect("temp dir");
    let input = grid_input(dir.path(), POINTS_ABOVE_THE_PREVIEW_THRESHOLD);
    let sequential = convert(
        &input,
        &Feed::Sequential(sequential_batches(&input)),
        Some(SMALL_TEST_CAP),
    );
    let parallel = convert(
        &input,
        &Feed::Parallel(parallel_batches_in_arrival_order(&input)),
        Some(SMALL_TEST_CAP),
    );
    let total = |c: &Converted| -> u32 {
        c.updates
            .last()
            .expect("update")
            .nodes
            .iter()
            .map(|n| n.point_count)
            .sum()
    };
    assert_eq!(total(&sequential), total(&parallel));
    let keys = |c: &Converted| -> Vec<String> {
        c.updates
            .last()
            .expect("update")
            .nodes
            .iter()
            .map(|n| n.position_key.clone())
            .collect()
    };
    assert_eq!(keys(&sequential), keys(&parallel));
}

#[test]
fn the_preview_holds_a_bounded_number_of_bytes_however_many_points_come_in() {
    let dir = tempfile::tempdir().expect("temp dir");
    let mut peaks = Vec::new();
    for point_count in [
        POINTS_ABOVE_THE_PREVIEW_THRESHOLD,
        2 * POINTS_ABOVE_THE_PREVIEW_THRESHOLD,
    ] {
        let input = grid_input(dir.path(), point_count);
        let converted = convert(
            &input,
            &Feed::Sequential(sequential_batches(&input)),
            Some(SMALL_TEST_CAP),
        );
        assert!(
            converted.peak_retained_bytes <= retained_bytes_limit(SMALL_TEST_CAP),
            "{point_count} points: the preview held {} bytes",
            converted.peak_retained_bytes
        );
        peaks.push(converted.peak_retained_bytes);
    }
    assert!(peaks.iter().all(|&peak| peak > 0));
}

#[test]
fn an_input_of_one_million_points_or_fewer_gets_no_preview_and_converts_as_before() {
    let dir = tempfile::tempdir().expect("temp dir");
    let input = grid_input(dir.path(), 1_000_000);
    let feed = Feed::Sequential(sequential_batches(&input));
    let with = convert(&input, &feed, Some(SMALL_TEST_CAP));
    assert!(with.preview.is_none());
    assert!(with.copc == convert(&input, &feed, None).copc);
}

#[test]
fn a_cap_of_zero_gets_no_preview() {
    let dir = tempfile::tempdir().expect("temp dir");
    let input = grid_input(dir.path(), POINTS_ABOVE_THE_PREVIEW_THRESHOLD);
    let converted = convert(
        &input,
        &Feed::Sequential(sequential_batches(&input)),
        Some(0),
    );
    assert!(converted.preview.is_none());
}

#[test]
fn a_key_that_is_no_longer_sent_reads_as_gone_and_a_malformed_key_is_an_error() {
    assert_eq!(node_or_gone(Ok(vec![1, 2])), Ok(Some(vec![1, 2])));
    assert_eq!(node_or_gone(Err(PreviewReadError::Gone)), Ok(None));
    assert!(node_or_gone(Err(PreviewReadError::InvalidKey("x".into()))).is_err());
    assert!(node_or_gone(Err(PreviewReadError::Internal("boom".into()))).is_err());
}

#[test]
fn the_serialized_records_must_be_whole_records() {
    let layout = {
        let mut builder = las::Builder::from((1, 2));
        builder.point_format = las::point::Format::new(2).expect("format");
        StreamingLayout::from_las_header(&builder.into_header().expect("header"))
    };
    let bytes = serialized(&[LasPointRecord::default()], &layout);
    assert_eq!(
        deserialize_records(&bytes, &layout).expect("whole").len(),
        1
    );
    assert!(deserialize_records(&bytes[..bytes.len() - 1], &layout).is_err());
}
