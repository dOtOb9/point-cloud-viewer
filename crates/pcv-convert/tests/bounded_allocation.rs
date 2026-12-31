use std::alloc::{GlobalAlloc, Layout, System};
use std::io::{Cursor, Read, Seek, SeekFrom, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicIsize, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use copc_core::{NeverCancel, VoxelKey};
use copc_reader::{CopcRangeReader, CopcReader, PointQuery, RangeRead};
use copc_writer::CopcWriterParams;
use las::{LazParallelism, ReaderOptions};
use laz::las::file::SimpleReader;
use laz::las::selective::DecompressionSelection;
use laz::laszip::{ChunkTable, ChunkTableEntry};
use laz::record::{LayeredPointRecordDecompressor, RecordDecompressor};
use laz::{LazVlr, ParLasZipDecompressor};
use pcv_convert::streaming::convert_path;

const PEAK_LIMIT: isize = 256 * 1024 * 1024;
const REFUSED_ALLOCATION: isize = 1024 * 1024 * 1024;

static LIVE: AtomicIsize = AtomicIsize::new(0);
static PEAK: AtomicIsize = AtomicIsize::new(0);
static CASE: AtomicU64 = AtomicU64::new(0);
static ONE_MEASUREMENT_AT_A_TIME: Mutex<()> = Mutex::new(());

struct GuardedAlloc;

fn add_live(delta: isize) {
    let now = LIVE.fetch_add(delta, Ordering::SeqCst) + delta;
    PEAK.fetch_max(now, Ordering::SeqCst);
}

fn refuse(size: usize) -> bool {
    let refused = size as u64 > REFUSED_ALLOCATION as u64;
    if refused {
        let mut line = *b"refused a huge allocation in case 00000000\n";
        let mut case = CASE.load(Ordering::SeqCst);
        let end = line.len() - 1;
        for digit in line[end - 8..end].iter_mut().rev() {
            *digit = b'0' + (case % 10) as u8;
            case /= 10;
        }
        let _ = std::io::stderr().write_all(&line);
    }
    refused
}

// SAFETY: every call is forwarded unchanged to the system allocator, or refused with null.
unsafe impl GlobalAlloc for GuardedAlloc {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if refuse(layout.size()) {
            return std::ptr::null_mut();
        }
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            add_live(layout.size() as isize);
        }
        ptr
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) };
        add_live(-(layout.size() as isize));
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        if refuse(new_size) {
            return std::ptr::null_mut();
        }
        let new_ptr = unsafe { System.realloc(ptr, layout, new_size) };
        if !new_ptr.is_null() {
            add_live(new_size as isize - layout.size() as isize);
        }
        new_ptr
    }
}

#[global_allocator]
static ALLOCATOR: GuardedAlloc = GuardedAlloc;

fn measuring() -> MutexGuard<'static, ()> {
    ONE_MEASUREMENT_AT_A_TIME
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

fn peak_growth_of<T>(run: impl FnOnce() -> T) -> (T, isize) {
    let before = LIVE.load(Ordering::SeqCst);
    PEAK.store(before, Ordering::SeqCst);
    let value = run();
    (value, PEAK.load(Ordering::SeqCst) - before)
}

fn assert_bounded<T>(name: &str, run: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let (result, peak) = peak_growth_of(run);
    assert!(
        peak <= PEAK_LIMIT,
        "{name} took {peak} bytes of memory (limit {PEAK_LIMIT})"
    );
    result
}

fn assert_refused<T>(name: &str, run: impl FnOnce() -> Result<T, String>) -> String {
    let error = assert_bounded(name, run).err();
    error.unwrap_or_else(|| panic!("{name} did not report an error"))
}

fn las_header(point_format: u8) -> las::Header {
    let mut builder = las::Builder::from((1, 4));
    builder.point_format = las::point::Format::new(point_format).expect("point format");
    let millimetres = las::Transform {
        scale: 0.001,
        offset: 0.0,
    };
    builder.transforms = las::Vector {
        x: millimetres,
        y: millimetres,
        z: millimetres,
    };
    builder.into_header().expect("header")
}

fn write_points<W: Write + Seek + Send + Sync + std::fmt::Debug + 'static>(
    writer: &mut las::Writer<W>,
    point_format: u8,
    count: u32,
) {
    let has_color = matches!(point_format, 2 | 3 | 5 | 7 | 8);
    for i in 0..count {
        let shade = (i.wrapping_mul(2_654_435_761) >> 16) as u16;
        writer
            .write_point(las::Point {
                x: f64::from(i % 97) * 0.5 + f64::from(shade % 7) * 0.001,
                y: f64::from(i / 97) * 0.5,
                z: f64::from(shade % 100) * 0.01,
                intensity: shade,
                gps_time: (point_format != 2).then(|| f64::from(i)),
                color: has_color.then_some(las::Color {
                    red: shade,
                    green: shade / 2,
                    blue: shade / 3,
                }),
                ..Default::default()
            })
            .expect("write point");
    }
}

fn file_bytes(point_format: u8, count: u32, name: &str) -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().expect("dir");
    let path = dir.path().join(name);
    let mut writer =
        las::Writer::from_path(&path, las_header(point_format)).expect("create las writer");
    write_points(&mut writer, point_format, count);
    writer.close().expect("close");
    (dir, path)
}

fn laz_bytes(point_format: u8, count: u32) -> Vec<u8> {
    let (_dir, path) = file_bytes(point_format, count, "source.laz");
    std::fs::read(path).expect("read laz")
}

fn copc_bytes(point_format: u8, count: u32) -> Vec<u8> {
    let (dir, path) = file_bytes(point_format, count, "source.las");
    let copc = dir.path().join("cloud.copc.laz");
    let spill = tempfile::tempdir().expect("spill");
    convert_path(
        &path,
        &copc,
        spill.path(),
        &CopcWriterParams::new(400),
        &NeverCancel,
        |_| {},
    )
    .expect("convert");
    std::fs::read(copc).expect("read copc")
}

fn u16_at(bytes: &[u8], at: usize) -> u16 {
    u16::from_le_bytes(bytes[at..at + 2].try_into().expect("u16"))
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("u32"))
}

fn u64_at(bytes: &[u8], at: usize) -> u64 {
    u64::from_le_bytes(bytes[at..at + 8].try_into().expect("u64"))
}

fn put(bytes: &mut [u8], at: usize, value: &[u8]) {
    bytes[at..at + value.len()].copy_from_slice(value);
}

const HEADER_SIZE_AT: usize = 94;
const POINT_DATA_OFFSET_AT: usize = 96;
const POINT_RECORD_LENGTH_AT: usize = 105;
const FIRST_EVLR_AT: usize = 235;
const EVLR_COUNT_AT: usize = 243;
const POINT_COUNT_AT: usize = 247;
const EVLR_HEADER_BYTES: usize = 60;
const VLR_HEADER_BYTES: usize = 54;

fn point_data_start(bytes: &[u8]) -> usize {
    u32_at(bytes, POINT_DATA_OFFSET_AT) as usize
}

fn chunk_table_start(bytes: &[u8]) -> usize {
    u64_at(bytes, point_data_start(bytes)) as usize
}

fn laszip_vlr_data(bytes: &[u8]) -> std::ops::Range<usize> {
    let mut at = usize::from(u16_at(bytes, HEADER_SIZE_AT));
    while at + VLR_HEADER_BYTES <= point_data_start(bytes) {
        let length = usize::from(u16_at(bytes, at + 20));
        if u16_at(bytes, at + 18) == 22204 {
            return at + VLR_HEADER_BYTES..at + VLR_HEADER_BYTES + length;
        }
        at += VLR_HEADER_BYTES + length;
    }
    panic!("no laszip vlr");
}

fn laszip_vlr(bytes: &[u8]) -> LazVlr {
    LazVlr::read_from(&bytes[laszip_vlr_data(bytes)]).expect("laszip vlr")
}

fn fill_compressed_points_with_ff(mut bytes: Vec<u8>) -> Vec<u8> {
    let (start, table) = (point_data_start(&bytes), chunk_table_start(&bytes));
    bytes[start + 8..table].fill(0xff);
    bytes
}

fn text<E: std::fmt::Display>(error: E) -> String {
    error.to_string()
}

fn read_with_pcv_core(bytes: &[u8]) -> Result<u64, String> {
    let mut file = pcv_core::CopcFile::from_reader(Cursor::new(bytes.to_vec())).map_err(text)?;
    let keys: Vec<_> = file.hierarchy().nodes().map(|node| node.key).collect();
    let mut points = 0;
    for key in keys {
        points += u64::from(file.read_node(key).map_err(text)?.point_count);
    }
    Ok(points)
}

fn read_with_las(bytes: &[u8], parallelism: LazParallelism) -> Result<u64, String> {
    let options = ReaderOptions::default().with_laz_parallelism(parallelism);
    let mut reader =
        las::Reader::with_options(Cursor::new(bytes.to_vec()), options).map_err(text)?;
    let mut points = 0;
    loop {
        let batch = reader.read_points(1_000).map_err(text)?;
        if batch.is_empty() {
            return Ok(points);
        }
        points += batch.len() as u64;
        if points > 1_000_000 {
            return Err("more points than any test file holds".to_string());
        }
    }
}

struct Bytes(Vec<u8>);

impl RangeRead for Bytes {
    fn len(&mut self) -> copc_core::Result<u64> {
        Ok(self.0.len() as u64)
    }

    fn read_range(&mut self, offset: u64, buf: &mut [u8]) -> copc_core::Result<()> {
        let mut cursor = Cursor::new(&self.0);
        cursor
            .seek(SeekFrom::Start(offset))
            .and_then(|_| cursor.read_exact(buf))
            .map_err(|e| copc_core::Error::io("read range", e))
    }
}

fn point_keys(reader: &CopcReader<Cursor<Vec<u8>>>) -> Vec<VoxelKey> {
    reader
        .file()
        .hierarchy_entries()
        .filter(|entry| entry.has_point_data())
        .map(|entry| entry.key)
        .collect()
}

fn read_nodes_with_copc_reader(bytes: &[u8]) -> Result<u64, String> {
    let mut reader = CopcReader::open(Cursor::new(bytes.to_vec())).map_err(text)?;
    let mut points = 0;
    for key in point_keys(&reader) {
        points += reader.read_node(key).map_err(text)?.len() as u64;
    }
    Ok(points)
}

fn read_chunks_with_copc_reader(bytes: &[u8]) -> Result<u64, String> {
    let mut reader = CopcReader::open(Cursor::new(bytes.to_vec())).map_err(text)?;
    let mut points = 0;
    for key in point_keys(&reader) {
        let chunk = reader.read_node_chunk(key).map_err(text)?;
        let records = reader
            .file()
            .decompress_chunk(&chunk, DecompressionSelection::all())
            .map_err(text)?;
        points += (records.len() / usize::from(reader.header().point_data_record_length)) as u64;
    }
    Ok(points)
}

fn read_points_with_range_reader(bytes: &[u8]) -> Result<u64, String> {
    let mut reader = CopcRangeReader::open(Bytes(bytes.to_vec())).map_err(text)?;
    Ok(reader.read_points(PointQuery::all()).map_err(text)?.len() as u64)
}

type ReadAll = fn(&[u8]) -> Result<u64, String>;

const COPC_READS: [(&str, ReadAll); 4] = [
    ("pcv_core::CopcFile::read_node", read_with_pcv_core),
    ("CopcReader::read_node", read_nodes_with_copc_reader),
    ("CopcFile::decompress_chunk", read_chunks_with_copc_reader),
    (
        "CopcRangeReader::read_points",
        read_points_with_range_reader,
    ),
];

fn read_with_sequential_las(bytes: &[u8]) -> Result<u64, String> {
    read_with_las(bytes, LazParallelism::No)
}

fn read_with_parallel_las(bytes: &[u8]) -> Result<u64, String> {
    read_with_las(bytes, LazParallelism::Yes)
}

const LAS_READS: [(&str, ReadAll); 2] = [
    ("sequential las::Reader", read_with_sequential_las),
    ("parallel las::Reader", read_with_parallel_las),
];

#[test]
fn readers_return_every_point_of_an_intact_copc() {
    let _measurement = measuring();
    for point_format in [6, 7] {
        let bytes = copc_bytes(point_format, 3_000);
        for (name, read) in COPC_READS.iter().chain(&LAS_READS) {
            assert_eq!(assert_bounded(name, || read(&bytes)), Ok(3_000), "{name}");
        }
    }
}

#[test]
fn compressed_data_filled_with_ff_is_an_error_in_every_reader() {
    let _measurement = measuring();
    for point_format in [6, 7] {
        let bytes = fill_compressed_points_with_ff(copc_bytes(point_format, 3_000));
        for (name, read) in COPC_READS.iter().chain(&LAS_READS) {
            assert_refused(name, || read(&bytes));
        }
    }
}

#[test]
fn a_point_wise_compressed_laz_filled_with_ff_stays_within_the_memory_limit() {
    let _measurement = measuring();
    let bytes = fill_compressed_points_with_ff(laz_bytes(3, 3_000));
    for (name, read) in LAS_READS {
        let _ = assert_bounded(name, || read(&bytes));
    }
}

#[test]
fn a_huge_chunk_count_in_the_chunk_table_is_an_error() {
    let _measurement = measuring();
    let mut bytes = copc_bytes(6, 3_000);
    let table = chunk_table_start(&bytes);
    put(&mut bytes, table + 4, &u32::MAX.to_le_bytes());
    let vlr = laszip_vlr(&bytes);
    let start = point_data_start(&bytes) as u64;
    assert_refused("ChunkTable::read_from", || {
        let mut source = Cursor::new(&bytes);
        source.set_position(start);
        ChunkTable::read_from(&mut source, &vlr).map_err(text)
    });
    for (name, read) in LAS_READS {
        let _ = assert_bounded(name, || read(&bytes));
    }
    assert_refused("ChunkTable::read", || {
        let mut source = Cursor::new(&bytes);
        source.set_position(table as u64);
        ChunkTable::read(&mut source, true).map_err(text)
    });
}

#[test]
fn more_chunks_than_bytes_before_the_chunk_table_are_refused() {
    let _measurement = measuring();
    let mut bytes = copc_bytes(6, 3_000);
    let table = chunk_table_start(&bytes);
    put(&mut bytes, table + 4, &(table as u32 + 1).to_le_bytes());
    let vlr = laszip_vlr(&bytes);
    let mut source = Cursor::new(&bytes);
    source.set_position(point_data_start(&bytes) as u64);

    let error = ChunkTable::read_from(&mut source, &vlr).expect_err("too many chunks");

    assert!(error.to_string().contains("fill whole buffer"), "{error}");
}

fn read_in_parallel(
    data: &[u8],
    vlr: &LazVlr,
    points: usize,
    seek_to: Option<u64>,
) -> Result<(), String> {
    let mut decompressor =
        ParLasZipDecompressor::new(Cursor::new(data.to_vec()), vlr.clone()).map_err(text)?;
    if let Some(index) = seek_to {
        decompressor.seek(index).map_err(text)?;
    }
    let mut out = vec![0u8; points * vlr.items_size() as usize];
    decompressor.decompress_many(&mut out).map_err(text)
}

fn chunked_laz_data(chunk_points: &[u32]) -> (Vec<u8>, LazVlr) {
    let vlr = laz::LazVlrBuilder::default()
        .with_point_format(6, 0)
        .expect("point format")
        .with_variable_chunk_size()
        .build();
    let mut data = Cursor::new(Vec::new());
    let mut compressor = laz::LasZipCompressor::new(&mut data, vlr.clone()).expect("compressor");
    let record_size = vlr.items_size() as usize;
    for count in chunk_points {
        compressor
            .compress_many(&vec![0u8; record_size * *count as usize])
            .expect("compress");
        compressor.finish_current_chunk().expect("finish chunk");
    }
    compressor.done().expect("done");
    drop(compressor);
    (data.into_inner(), vlr)
}

fn rewrite_chunk_table(
    data: &[u8],
    vlr: &LazVlr,
    change: impl FnOnce(&mut Vec<ChunkTableEntry>),
) -> Vec<u8> {
    let table_start = u64_at(data, 0) as usize;
    let mut source = Cursor::new(data);
    let mut entries: Vec<ChunkTableEntry> = ChunkTable::read_from(&mut source, vlr)
        .expect("chunk table")
        .as_ref()
        .to_vec();
    change(&mut entries);
    let mut table = ChunkTable::with_capacity(entries.len());
    entries.into_iter().for_each(|entry| table.push(entry));
    let mut changed = data[..table_start].to_vec();
    table
        .write_to(&mut changed, vlr)
        .expect("write chunk table");
    changed
}

#[test]
fn a_huge_chunk_byte_count_is_an_error_for_the_parallel_decompressor() {
    let _measurement = measuring();
    let (data, vlr) = chunked_laz_data(&[500, 500]);
    let data = rewrite_chunk_table(&data, &vlr, |entries| {
        entries[0].byte_count = i32::MAX as u64;
    });
    assert_refused("parallel read", || read_in_parallel(&data, &vlr, 500, None));
    let _ = assert_bounded("parallel seek", || {
        read_in_parallel(&data, &vlr, 1, Some(10))
    });
}

#[test]
fn a_huge_chunk_point_count_stays_within_the_memory_limit_in_the_parallel_decompressor() {
    let _measurement = measuring();
    let (data, vlr) = chunked_laz_data(&[500, 500]);
    let data = rewrite_chunk_table(&data, &vlr, |entries| {
        entries[0].point_count = i32::MAX as u64;
    });
    let _ = assert_bounded("parallel read", || read_in_parallel(&data, &vlr, 10, None));
    let _ = assert_bounded("parallel seek", || {
        read_in_parallel(&data, &vlr, 1, Some(10))
    });
}

#[test]
fn a_huge_fixed_chunk_size_stays_within_the_memory_limit_in_the_parallel_reader() {
    let _measurement = measuring();
    let mut bytes = laz_bytes(6, 3_000);
    let chunk_size_at = laszip_vlr_data(&bytes).start + 12;
    put(&mut bytes, chunk_size_at, &(u32::MAX - 1).to_le_bytes());
    let _ = assert_bounded("parallel las::Reader", || read_with_parallel_las(&bytes));
}

const HIERARCHY_ENTRY_BYTES: usize = 32;
const ENTRY_POINT_COUNT_AT: usize = 28;

fn with_huge_node_point_count(mut bytes: Vec<u8>) -> Vec<u8> {
    let evlr = u64_at(&bytes, FIRST_EVLR_AT) as usize;
    let count_positions: Vec<usize> = (evlr + EVLR_HEADER_BYTES..bytes.len())
        .step_by(HIERARCHY_ENTRY_BYTES)
        .map(|entry| entry + ENTRY_POINT_COUNT_AT)
        .collect();
    put(&mut bytes, count_positions[0], &i32::MAX.to_le_bytes());
    let total: u64 = count_positions
        .iter()
        .map(|at| u64::from(u32_at(&bytes, *at)))
        .sum();
    put(&mut bytes, POINT_COUNT_AT, &total.to_le_bytes());
    bytes
}

#[test]
fn a_huge_node_point_count_in_the_hierarchy_is_an_error() {
    let _measurement = measuring();
    for point_format in [6, 7] {
        let bytes = with_huge_node_point_count(copc_bytes(point_format, 3_000));
        for (name, read) in COPC_READS {
            let error = assert_refused(name, || read(&bytes));
            assert!(error.contains("decompress"), "{name}: {error}");
        }
    }
}

#[test]
fn a_laszip_vlr_with_more_item_bytes_than_a_point_record_is_refused() {
    let _measurement = measuring();
    let mut data = Vec::new();
    laz::LazVlrBuilder::default()
        .with_point_format(6, 6)
        .expect("point format")
        .build()
        .write_to(&mut data)
        .expect("write vlr");
    let extra_bytes_size_at = data.len() - 4;
    put(&mut data, extra_bytes_size_at, &u16::MAX.to_le_bytes());

    let error = LazVlr::read_from(data.as_slice()).expect_err("oversized record");

    assert!(error.to_string().contains("point size"), "{error}");
}

#[test]
fn a_laszip_vlr_that_disagrees_with_the_record_length_is_refused_before_decompressing() {
    let _measurement = measuring();
    let mut bytes = copc_bytes(7, 3_000);
    let items = laszip_vlr_data(&bytes).start + 34;
    put(&mut bytes, items + 6, &14u16.to_le_bytes());
    put(&mut bytes, items + 8, &60_000u16.to_le_bytes());
    assert_eq!(u16_at(&bytes, POINT_RECORD_LENGTH_AT), 36);
    for (name, read) in COPC_READS {
        let (result, peak) = peak_growth_of(|| read(&bytes));
        assert!(result.is_err(), "{name}");
        assert!(peak < 16 * 1024 * 1024, "{name} took {peak} bytes");
    }
}

struct RefusesToSeek(Cursor<Vec<u8>>);

impl Read for RefusesToSeek {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(buf)
    }
}

impl Seek for RefusesToSeek {
    fn seek(&mut self, _: SeekFrom) -> std::io::Result<u64> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
}

#[test]
fn skipping_a_huge_layer_of_a_source_that_cannot_seek_is_an_error() {
    let _measurement = measuring();
    let (data, vlr) = chunked_laz_data(&[500]);
    let mut chunk = data[8..u64_at(&data, 0) as usize].to_vec();
    let first_layer_size_at = vlr.items_size() as usize + 4;
    put(&mut chunk, first_layer_size_at + 8, &u32::MAX.to_le_bytes());

    assert_refused("skipping the classification layer", || {
        let mut decompressor =
            LayeredPointRecordDecompressor::new(RefusesToSeek(Cursor::new(chunk.clone())));
        decompressor.set_fields_from(vlr.items()).map_err(text)?;
        decompressor.set_selection(DecompressionSelection::base());
        let mut point = vec![0u8; vlr.items_size() as usize];
        decompressor.decompress_next(&mut point).map_err(text)
    });
}

const POINT6_GPS_TIME_AT: usize = 22;
const POINT6_LAYER_COUNT: usize = 9;

fn layered_chunk_with_changing_gps_time() -> (Vec<u8>, LazVlr) {
    let vlr = laz::LazVlrBuilder::default()
        .with_point_format(6, 0)
        .expect("point format")
        .with_variable_chunk_size()
        .build();
    let record_size = vlr.items_size() as usize;
    let mut points = vec![0u8; record_size * 500];
    for (i, point) in points.chunks_exact_mut(record_size).enumerate() {
        put(point, POINT6_GPS_TIME_AT, &(i as f64 * 0.001).to_le_bytes());
    }
    let mut data = Cursor::new(Vec::new());
    let mut compressor = laz::LasZipCompressor::new(&mut data, vlr.clone()).expect("compressor");
    compressor.compress_many(&points).expect("compress");
    compressor.done().expect("done");
    drop(compressor);
    let data = data.into_inner();
    let chunk = data[8..u64_at(&data, 0) as usize].to_vec();
    (chunk, vlr)
}

#[test]
fn a_gps_time_layer_filled_with_ff_is_an_error() {
    let _measurement = measuring();
    let (mut chunk, vlr) = layered_chunk_with_changing_gps_time();
    let record_size = vlr.items_size() as usize;
    let gps_layer_size_at = record_size + 4 + 4 * (POINT6_LAYER_COUNT - 1);
    let gps_layer_start = chunk.len() - u32_at(&chunk, gps_layer_size_at) as usize;
    chunk[gps_layer_start..].fill(0xff);

    let error = assert_refused("layered gps time", || {
        let mut decompressor = LayeredPointRecordDecompressor::new(Cursor::new(chunk.clone()));
        decompressor.set_fields_from(vlr.items()).map_err(text)?;
        let mut points = vec![0u8; record_size * 500];
        decompressor.decompress_many(&mut points).map_err(text)
    });

    assert!(error.contains("ArithmeticDecoder"), "{error}");
}

#[test]
fn a_huge_point_count_is_an_error_for_the_simple_reader() {
    let _measurement = measuring();
    let mut bytes = laz_bytes(3, 100);
    put(&mut bytes, 107, &u32::MAX.to_le_bytes());
    put(&mut bytes, POINT_COUNT_AT, &u64::MAX.to_le_bytes());
    assert_refused("SimpleReader::read_to_end", || {
        let mut reader = SimpleReader::new(Cursor::new(bytes.clone())).map_err(text)?;
        reader.read_to_end(&mut Vec::new()).map_err(text)
    });
}

struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, limit: usize) -> usize {
        (self.next() % limit as u64) as usize
    }
}

fn mutate(bytes: &mut [u8], region: std::ops::Range<usize>, random: &mut Random) {
    for _ in 0..1 + random.below(4) {
        let at = region.start + random.below(region.len());
        let value = match random.below(5) {
            0 => [0x00; 8],
            1 => [0xff; 8],
            2 => u64::from(i32::MAX as u32).to_le_bytes(),
            3 => [random.next() as u8 & 0x0f; 8],
            _ => random.next().to_le_bytes(),
        };
        let width = [1, 2, 4, 8][random.below(4)].min(region.end - at);
        put(bytes, at, &value[..width]);
    }
}

fn las_would_read_an_evlr_longer_than_the_file(bytes: &[u8]) -> bool {
    let start = u64_at(bytes, FIRST_EVLR_AT);
    u32_at(bytes, EVLR_COUNT_AT) > 0
        && start
            .checked_add(28)
            .is_some_and(|end| end <= bytes.len() as u64)
        && u64_at(bytes, start as usize + 20) > bytes.len() as u64
}

#[derive(Debug, Default)]
struct Tally {
    ok: u32,
    error: u32,
    panic: u32,
    left_to_the_las_crate: u32,
}

fn mutated_reads(seed: u64, cases: u64, point_format: u8) -> Tally {
    let original = copc_bytes(point_format, 700);
    let start = point_data_start(&original);
    let table = chunk_table_start(&original);
    let evlr = u64_at(&original, FIRST_EVLR_AT) as usize;
    let regions = [
        0..start,
        start..start + 8,
        start + 8..table,
        table..evlr,
        evlr..original.len(),
    ];
    let mut tally = Tally::default();
    let mut random = Random(seed);
    for case in 0..cases {
        CASE.store(case, Ordering::SeqCst);
        let mut bytes = original.clone();
        let region = regions[case as usize % regions.len()].clone();
        mutate(&mut bytes, region, &mut random);
        let las_reads: &[(&str, ReadAll)] = if las_would_read_an_evlr_longer_than_the_file(&bytes) {
            tally.left_to_the_las_crate += 1;
            &[]
        } else {
            &LAS_READS
        };
        for (name, read) in COPC_READS.iter().chain(las_reads) {
            let (result, peak) = peak_growth_of(|| catch_unwind(AssertUnwindSafe(|| read(&bytes))));
            assert!(
                peak <= PEAK_LIMIT,
                "seed {seed:#x} case {case}: {name} took {peak} bytes of memory"
            );
            match result {
                Ok(Ok(_)) => tally.ok += 1,
                Ok(Err(_)) => tally.error += 1,
                Err(_) => tally.panic += 1,
            }
        }
    }
    tally
}

fn read_damaged_copc_files(cases_per_format: u64) {
    let _measurement = measuring();
    std::panic::set_hook(Box::new(|_| {}));
    let tallies = [
        mutated_reads(0x5eed_0001, cases_per_format, 6),
        mutated_reads(0x5eed_0002, cases_per_format, 7),
    ];
    let _ = std::panic::take_hook();
    for tally in tallies {
        println!("{tally:?}");
        assert!(tally.error > 0);
    }
}

#[test]
fn randomly_damaged_copc_files_stay_within_the_memory_limit() {
    read_damaged_copc_files(150);
}

#[test]
#[ignore = "takes many minutes; run with --release"]
fn many_randomly_damaged_copc_files_stay_within_the_memory_limit() {
    read_damaged_copc_files(10_000);
}

#[test]
fn laszip_items_that_decode_to_another_record_length_than_they_declare_are_refused() {
    let _measurement = measuring();
    let mut bytes = copc_bytes(7, 3_000);
    let color_item = laszip_vlr_data(&bytes).start + 34 + 6;
    put(&mut bytes, color_item + 2, &8u16.to_le_bytes());
    put(&mut bytes, POINT_RECORD_LENGTH_AT, &38u16.to_le_bytes());
    for (name, read) in COPC_READS {
        let error = assert_refused(name, || read(&bytes));
        assert!(error.contains("does not match its type"), "{name}: {error}");
    }
}

fn with_color_item_declaring_8_bytes(mut bytes: Vec<u8>) -> Vec<u8> {
    let color_item = laszip_vlr_data(&bytes)
        .skip(34)
        .step_by(6)
        .find(|item| matches!(u16_at(&bytes, *item), 8 | 11))
        .expect("color item");
    put(&mut bytes, color_item + 2, &8u16.to_le_bytes());
    let record_length = u16_at(&bytes, POINT_RECORD_LENGTH_AT);
    put(
        &mut bytes,
        POINT_RECORD_LENGTH_AT,
        &(record_length + 2).to_le_bytes(),
    );
    bytes
}

#[test]
fn las_readers_refuse_laszip_items_that_decode_to_another_length_than_they_declare() {
    let _measurement = measuring();
    for bytes in [laz_bytes(3, 3_000), copc_bytes(7, 3_000)] {
        let bytes = with_color_item_declaring_8_bytes(bytes);
        for (name, read) in LAS_READS {
            let error = assert_refused(name, || read(&bytes));
            assert!(error.contains("does not match its type"), "{name}: {error}");
        }
    }
}

#[test]
fn seeking_into_the_last_fixed_size_chunk_gives_the_remaining_points_and_no_more() {
    let _measurement = measuring();
    let vlr = laz::LazVlrBuilder::default()
        .with_point_format(0, 0)
        .expect("point format")
        .with_fixed_chunk_size(1_000)
        .build();
    let record_size = vlr.items_size() as usize;
    let mut random = Random(7);
    let points: Vec<u8> = (0..2_500 * record_size)
        .map(|_| random.next() as u8)
        .collect();
    let mut data = Cursor::new(Vec::new());
    let mut compressor = laz::LasZipCompressor::new(&mut data, vlr.clone()).expect("compressor");
    compressor.compress_many(&points).expect("compress");
    compressor.done().expect("done");
    drop(compressor);
    let data = data.into_inner();
    for seek_to in [2_000, 2_100, 2_499] {
        let mut decompressor =
            ParLasZipDecompressor::new(Cursor::new(data.clone()), vlr.clone()).expect("open");
        decompressor.seek(seek_to as u64).expect("seek");

        let mut remaining = vec![0u8; (2_500 - seek_to) * record_size];
        decompressor
            .decompress_many(&mut remaining)
            .expect("remaining points");
        let past_the_end = decompressor.decompress_many(&mut vec![0u8; record_size]);

        assert_eq!(remaining, points[seek_to * record_size..], "seek {seek_to}");
        assert!(past_the_end.is_err(), "seek {seek_to}");
    }
}

#[test]
fn one_decompressor_for_65000_extra_bytes_stays_under_700_mib() {
    let _measurement = measuring();
    let vlr = laz::LazVlrBuilder::default()
        .with_point_format(6, 65_000)
        .expect("point format")
        .build();
    let points = vec![0u8; 2 * vlr.items_size() as usize];
    let mut data = Cursor::new(Vec::new());
    let mut compressor = laz::LasZipCompressor::new(&mut data, vlr.clone()).expect("compressor");
    compressor.compress_many(&points).expect("compress");
    compressor.done().expect("done");
    drop(compressor);
    data.set_position(0);

    let (first_point, peak) = peak_growth_of(|| {
        let mut decompressor = laz::LasZipDecompressor::new(data, vlr.clone()).expect("open");
        let mut point = vec![0u8; vlr.items_size() as usize];
        decompressor.decompress_one(&mut point)
    });

    first_point.expect("first point");
    assert!(peak <= 700 * 1024 * 1024, "{peak} bytes");
}
