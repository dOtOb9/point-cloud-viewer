use std::fs::File;
use std::io::BufReader;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::Mutex;

use copc_core::{CancelCheck, StreamingLayout, VoxelKey};
use copc_reader::{CopcFile, CopcReader, NodeChunk};
use copc_writer::{
    write_copc_from_nodes, CopcWriteMetadata, FinishedNode, LasTransform, NativeScratchFs,
    NodeEncoder, OctreeShape,
};
use laz::las::selective::DecompressionSelection;
use pcv_core::extract::ExtractFilter;
use pcv_core::voxel_bounds;

use crate::byte_budget::{ByteBudget, HeldBytes};
use crate::streaming::ReadProgress;
use crate::thread_priority::let_other_threads_run_first;
use crate::write_metadata::copc_write_metadata_from_source_header;

const MAX_WORKERS_ON_ANDROID: usize = 8;
const DESKTOP_CORE_SHARE_PERCENT: usize = 90;
const FINISHED_NODES_WAITING_PER_WORKER: usize = 2;
const COPIES_OF_A_NODE_HELD_AT_ONCE: u64 = 2;

#[derive(Debug, thiserror::Error)]
pub enum ExtractError {
    #[error("選んだ範囲に点がありません")]
    EmptySelection,
    #[error("抽出の条件が正しくありません: {0}")]
    Filter(String),
    #[error("{path}: 点群(COPC)として開けませんでした: {source}")]
    Open {
        path: PathBuf,
        #[source]
        source: copc_core::Error,
    },
    #[error("{path}: ヘッダーを読めませんでした: {source}")]
    OpenHeader {
        path: PathBuf,
        #[source]
        source: las::Error,
    },
    #[error("点を読めませんでした: {0}")]
    Read(#[source] copc_core::Error),
    #[error("COPCの書き出しに失敗しました: {0}")]
    Write(#[source] copc_core::Error),
}

impl ExtractError {
    pub fn is_cancelled(&self) -> bool {
        matches!(
            self,
            ExtractError::Read(copc_core::Error::Cancelled)
                | ExtractError::Write(copc_core::Error::Cancelled)
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ExtractLimits {
    pub workers: usize,
    pub memory_budget_bytes: u64,
}

impl Default for ExtractLimits {
    fn default() -> Self {
        let memory_budget_mib: u64 = if cfg!(target_os = "android") { 64 } else { 256 };
        Self {
            workers: default_workers(
                std::thread::available_parallelism().map_or(1, |cores| cores.get()),
            ),
            memory_budget_bytes: memory_budget_mib * 1024 * 1024,
        }
    }
}

fn default_workers(logical_cores: usize) -> usize {
    if cfg!(target_os = "android") {
        logical_cores.min(MAX_WORKERS_ON_ANDROID)
    } else {
        desktop_workers(logical_cores)
    }
}

fn desktop_workers(logical_cores: usize) -> usize {
    (logical_cores * DESKTOP_CORE_SHARE_PERCENT / 100).max(1)
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExtractSummary {
    pub point_count: u64,
    pub nodes_total: usize,
    pub nodes_read: usize,
    pub nodes_copied: usize,
    pub nodes_recompressed: usize,
    pub points_scanned: u64,
    pub peak_held_bytes: u64,
}

struct SelectedNodes {
    keys: Vec<VoxelKey>,
    nodes_total: usize,
    candidate_points: u64,
}

struct NodeCutter<'a> {
    file: CopcFile,
    filter: &'a ExtractFilter,
    encoder: NodeEncoder,
    transform: LasTransform,
    chunks_can_be_copied: bool,
}

struct NodeSource {
    reader: CopcReader<BufReader<File>>,
    remaining: std::vec::IntoIter<VoxelKey>,
}

enum CutNode {
    Copied(FinishedNode),
    Recompressed(FinishedNode),
    Empty,
}

struct CutResult<'a> {
    points_scanned: u64,
    node: CutNode,
    held: HeldBytes<'a>,
}

pub fn extract_path<F>(
    source: &Path,
    filter: &ExtractFilter,
    output: &Path,
    limits: ExtractLimits,
    cancel: &(dyn CancelCheck + Sync),
    mut on_progress: F,
) -> Result<ExtractSummary, ExtractError>
where
    F: FnMut(ReadProgress),
{
    filter.validate().map_err(ExtractError::Filter)?;
    let (layout, metadata) = read_output_description(source)?;
    let reader = CopcReader::from_path(source).map_err(|e| ExtractError::Open {
        path: source.to_path_buf(),
        source: e,
    })?;
    let octree = OctreeShape::from(reader.copc_info());
    let cutter = NodeCutter::new(reader.file().clone(), filter, &layout, &metadata)
        .map_err(ExtractError::Read)?;
    let selected = select_nodes(reader.file(), filter);
    let total_points = selected.candidate_points;
    let node_source = Mutex::new(NodeSource {
        reader,
        remaining: selected.keys.into_iter(),
    });

    let budget = ByteBudget::new(limits.memory_budget_bytes);
    let stopped = AtomicBool::new(false);
    let workers = limits.workers.max(1);
    let (sender, receiver) = sync_channel(workers * FINISHED_NODES_WAITING_PER_WORKER);
    let mut summary = ExtractSummary {
        nodes_total: selected.nodes_total,
        ..ExtractSummary::default()
    };

    let mut reading_failed = false;
    std::thread::scope(|scope| {
        for _ in 0..workers {
            let sender = sender.clone();
            let (cutter, node_source, budget, stopped) = (&cutter, &node_source, &budget, &stopped);
            scope.spawn(move || {
                let_other_threads_run_first();
                cut_nodes_until_done(cutter, node_source, budget, cancel, stopped, &sender)
            });
        }
        drop(sender);

        let mut finished = receiver
            .into_iter()
            .filter_map(|result| match result {
                Err(e) => {
                    reading_failed = true;
                    Some(Err(e))
                }
                Ok(cut) => {
                    let node = count_cut_node(cut, &mut summary);
                    on_progress(ReadProgress {
                        points_read: summary.points_scanned,
                        total_points,
                    });
                    node.map(Ok)
                }
            })
            .peekable();

        match finished.next_if(|first| first.is_err()) {
            Some(Err(e)) => return Err(ExtractError::Read(e)),
            _ if finished.peek().is_none() => return Err(ExtractError::EmptySelection),
            _ => {}
        }
        let output_dir = output.parent().unwrap_or(Path::new("."));
        let written = write_copc_from_nodes(
            &NativeScratchFs::new(output_dir),
            output,
            &layout,
            &metadata,
            octree,
            finished,
        );
        written.map_err(|e| {
            if reading_failed {
                ExtractError::Read(e)
            } else {
                ExtractError::Write(e)
            }
        })
    })?;

    summary.peak_held_bytes = budget.peak();
    Ok(summary)
}

fn read_output_description(
    source: &Path,
) -> Result<(StreamingLayout, CopcWriteMetadata), ExtractError> {
    let reader = las::Reader::from_path(source).map_err(|e| ExtractError::OpenHeader {
        path: source.to_path_buf(),
        source: e,
    })?;
    Ok((
        StreamingLayout::from_las_header(reader.header()),
        copc_write_metadata_from_source_header(reader.header()),
    ))
}

fn select_nodes(file: &CopcFile, filter: &ExtractFilter) -> SelectedNodes {
    let mut selected = SelectedNodes {
        keys: Vec::new(),
        nodes_total: 0,
        candidate_points: 0,
    };
    for entry in file.hierarchy_entries() {
        if !entry.has_point_data() {
            continue;
        }
        selected.nodes_total += 1;
        let (min, max) = voxel_bounds(entry.key, file.copc_info());
        if filter.may_intersect(min, max) {
            selected.candidate_points += u64::try_from(entry.point_count).unwrap_or(0);
            selected.keys.push(entry.key);
        }
    }
    selected
}

fn count_cut_node(cut: CutResult<'_>, summary: &mut ExtractSummary) -> Option<FinishedNode> {
    drop(cut.held);
    summary.nodes_read += 1;
    summary.points_scanned += cut.points_scanned;
    let node = match cut.node {
        CutNode::Copied(node) => {
            summary.nodes_copied += 1;
            node
        }
        CutNode::Recompressed(node) => {
            summary.nodes_recompressed += 1;
            node
        }
        CutNode::Empty => return None,
    };
    summary.point_count += node.point_count() as u64;
    Some(node)
}

fn cut_nodes_until_done<'a>(
    cutter: &NodeCutter<'_>,
    node_source: &Mutex<NodeSource>,
    budget: &'a ByteBudget,
    cancel: &(dyn CancelCheck + Sync),
    stopped: &AtomicBool,
    results: &SyncSender<copc_core::Result<CutResult<'a>>>,
) {
    while !stopped.load(Ordering::Relaxed) {
        let result = cancel
            .check()
            .and_then(|()| cut_next_node_catching_panic(cutter, node_source, budget));
        let Some(result) = result.transpose() else {
            return;
        };
        let failed = result.is_err();
        if results.send(result).is_err() || failed {
            stopped.store(true, Ordering::Relaxed);
        }
    }
}

fn cut_next_node_catching_panic<'a>(
    cutter: &NodeCutter<'_>,
    node_source: &Mutex<NodeSource>,
    budget: &'a ByteBudget,
) -> copc_core::Result<Option<CutResult<'a>>> {
    catch_unwind(AssertUnwindSafe(|| {
        cut_next_node(cutter, node_source, budget)
    }))
    .unwrap_or_else(|panic| {
        let message = panic
            .downcast_ref::<&str>()
            .map(|text| (*text).to_string())
            .or_else(|| panic.downcast_ref::<String>().cloned())
            .unwrap_or_default();
        Err(copc_core::Error::InvalidData(format!(
            "内部エラー(panic): {message}"
        )))
    })
}

fn cut_next_node<'a>(
    cutter: &NodeCutter<'_>,
    node_source: &Mutex<NodeSource>,
    budget: &'a ByteBudget,
) -> copc_core::Result<Option<CutResult<'a>>> {
    let (chunk, held) = {
        let mut source = node_source.lock().map_err(|_| {
            copc_core::Error::InvalidData("another extraction thread panicked".into())
        })?;
        let Some(key) = source.remaining.next() else {
            return Ok(None);
        };
        let held = budget.hold(cutter.bytes_needed_for(key));
        (source.reader.read_node_chunk(key)?, held)
    };
    Ok(Some(CutResult {
        points_scanned: chunk.point_count as u64,
        node: cutter.cut(chunk)?,
        held,
    }))
}

impl<'a> NodeCutter<'a> {
    fn new(
        file: CopcFile,
        filter: &'a ExtractFilter,
        layout: &StreamingLayout,
        metadata: &CopcWriteMetadata,
    ) -> copc_core::Result<Self> {
        let transform = metadata.transform().ok_or_else(|| {
            copc_core::Error::InvalidData("the source has no LAS scale and offset".into())
        })?;
        let encoder = NodeEncoder::new(layout, transform)?;
        let source_record_length = usize::from(file.header().point_data_record_length);
        if source_record_length != encoder.record_length() {
            return Err(copc_core::Error::Unsupported(format!(
                "point record is {source_record_length} bytes, expected {}",
                encoder.record_length()
            )));
        }
        let chunks_can_be_copied = encoder.accepts_chunks_compressed_with(file.laszip_vlr());
        Ok(Self {
            file,
            filter,
            encoder,
            transform,
            chunks_can_be_copied,
        })
    }

    fn bytes_needed_for(&self, key: VoxelKey) -> u64 {
        let Some(entry) = self.file.hierarchy().get(&key) else {
            return 0;
        };
        let compressed = u64::try_from(entry.byte_size).unwrap_or(0);
        let records = u64::try_from(entry.point_count)
            .unwrap_or(0)
            .saturating_mul(self.encoder.record_length() as u64);
        compressed
            .saturating_add(records)
            .saturating_mul(COPIES_OF_A_NODE_HELD_AT_ONCE)
    }

    fn cut(&self, chunk: NodeChunk) -> copc_core::Result<CutNode> {
        let header_fields = DecompressionSelection::base()
            .decompress_z()
            .decompress_gps_time();
        let positions = self.file.decompress_chunk(&chunk, header_fields)?;
        let kept = positions
            .chunks_exact(self.encoder.record_length())
            .filter(|record| self.keeps(record))
            .count();
        if kept == 0 {
            return Ok(CutNode::Empty);
        }
        if kept == chunk.point_count && self.chunks_can_be_copied {
            return self
                .encoder
                .copy_chunk(chunk.key, &positions, chunk.bytes)
                .map(CutNode::Copied);
        }
        drop(positions);

        let mut records = self
            .file
            .decompress_chunk(&chunk, DecompressionSelection::all())?;
        self.keep_only_matching_records(&mut records);
        self.encoder
            .compress(chunk.key, &records)
            .map(CutNode::Recompressed)
    }

    fn keeps(&self, record: &[u8]) -> bool {
        let (x, y, z) = self.transform.position(record);
        self.filter.contains([x, y, z])
    }

    fn keep_only_matching_records(&self, records: &mut Vec<u8>) {
        let length = self.encoder.record_length();
        let mut kept_bytes = 0;
        for start in (0..records.len()).step_by(length) {
            if self.keeps(&records[start..start + length]) {
                records.copy_within(start..start + length, kept_bytes);
                kept_bytes += length;
            }
        }
        records.truncate(kept_bytes);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::sync::Arc;

    use copc_core::NeverCancel;
    use copc_writer::CopcWriterParams;
    use pcv_core::extract::OrientedBox;
    use pcv_core::CopcFile;

    fn write_grid_las(path: &Path, side: u32) {
        let mut builder = las::Builder::from((1, 4));
        builder.point_format = las::point::Format::new(7).expect("PDRF7");
        builder.transforms = las::Vector {
            x: las::Transform {
                scale: 0.001,
                offset: 0.0,
            },
            y: las::Transform {
                scale: 0.001,
                offset: 0.0,
            },
            z: las::Transform {
                scale: 0.001,
                offset: 0.0,
            },
        };
        let header = builder.into_header().expect("header");
        let file = std::fs::File::create(path).expect("create las");
        let mut writer = las::Writer::new(std::io::BufWriter::new(file), header).expect("writer");
        let mut n: u32 = 0;
        for ix in 0..side {
            for iy in 0..side {
                for iz in 0..side {
                    let point = las::Point {
                        x: 1000.0 + f64::from(ix),
                        y: 2000.0 + f64::from(iy),
                        z: 30.0 + f64::from(iz),
                        intensity: (n & 0xFFFF) as u16,
                        return_number: 1,
                        number_of_returns: 1,
                        classification: las::point::Classification::new((n % 5) as u8)
                            .expect("classification"),
                        gps_time: Some(f64::from(n)),
                        color: Some(las::Color {
                            red: (ix * 100) as u16,
                            green: (iy * 100) as u16,
                            blue: (iz * 100) as u16,
                        }),
                        ..Default::default()
                    };
                    writer.write_point(point).expect("write point");
                    n += 1;
                }
            }
        }
        writer.close().expect("close");
    }

    fn make_copc(dir: &Path, side: u32, max_points_per_node: u32) -> PathBuf {
        let las_path = dir.join("grid.las");
        write_grid_las(&las_path, side);
        let copc_path = dir.join("grid.copc.laz");
        let spill = tempfile::tempdir().expect("spill");
        crate::streaming::convert_path(
            &las_path,
            &copc_path,
            spill.path(),
            &CopcWriterParams::new(max_points_per_node),
            &NeverCancel,
            |_| {},
        )
        .expect("convert");
        copc_path
    }

    fn box_filter(min: [f64; 3], max: [f64; 3]) -> ExtractFilter {
        ExtractFilter::OrientedBox(OrientedBox {
            center: [
                (min[0] + max[0]) / 2.0,
                (min[1] + max[1]) / 2.0,
                (min[2] + max[2]) / 2.0,
            ],
            axes: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
            half_extents: [
                (max[0] - min[0]) / 2.0,
                (max[1] - min[1]) / 2.0,
                (max[2] - min[2]) / 2.0,
            ],
        })
    }

    fn run(
        source: &Path,
        filter: ExtractFilter,
        output: &Path,
    ) -> Result<ExtractSummary, ExtractError> {
        extract_path(
            source,
            &filter,
            output,
            ExtractLimits::default(),
            &NeverCancel,
            |_| {},
        )
    }

    #[test]
    fn extracts_points_in_box_and_keeps_attributes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let filter = box_filter([1004.5, 2001.5, 29.5], [1009.5, 2004.5, 39.5]);
        let output = dir.path().join("out.copc.laz");
        let summary = run(&source, filter, &output).expect("extract");
        assert_eq!(summary.point_count, 150);

        let mut reader = CopcReader::from_path(&output).expect("open output");
        assert_eq!(reader.header().number_of_points(), 150);
        let keys: Vec<_> = reader
            .file()
            .hierarchy_entries()
            .filter(|e| e.has_point_data())
            .map(|e| e.key)
            .collect();
        let mut seen = 0usize;
        for key in keys {
            for p in reader.read_node(key).expect("read node") {
                let (ix, iy, iz) = (p.x - 1000.0, p.y - 2000.0, p.z - 30.0);
                assert!((5.0..=9.0).contains(&ix) && (2.0..=4.0).contains(&iy));
                assert!((0.0..=9.0).contains(&iz));
                let color = p.color.expect("color is carried over");
                assert_eq!(f64::from(color.red), ix * 100.0);
                assert_eq!(f64::from(color.green), iy * 100.0);
                assert_eq!(f64::from(color.blue), iz * 100.0);
                let n = (ix as u32) * 400 + (iy as u32) * 20 + iz as u32;
                assert_eq!(u32::from(p.intensity), n & 0xFFFF);
                assert_eq!(u8::from(p.classification), (n % 5) as u8);
                seen += 1;
            }
        }
        assert_eq!(seen, 150);

        let file = CopcFile::open(&output).expect("pcv-core open");
        assert_eq!(file.info().min[0], 1005.0);
        assert_eq!(file.info().max[0], 1009.0);
    }

    #[test]
    fn extracts_points_inside_screen_polygon_for_all_depths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let mut m = [0.0; 16];
        m[0] = 0.1;
        m[12] = -100.0;
        m[5] = 0.1;
        m[13] = -200.0;
        m[10] = 1.0;
        m[15] = 1.0;
        let filter = ExtractFilter::ScreenPolygon(pcv_core::extract::ScreenPolygon {
            view_proj: m,
            polygon_ndc: vec![[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]],
        });
        let output = dir.path().join("out.copc.laz");
        let summary = run(&source, filter, &output).expect("extract");
        assert_eq!(summary.point_count, 5 * 5 * 20);
        assert!(summary.nodes_read < summary.nodes_total);
    }

    #[test]
    fn skips_nodes_that_do_not_intersect() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let filter = box_filter([1000.0, 2000.0, 30.0], [1002.0, 2002.0, 32.0]);
        let output = dir.path().join("out.copc.laz");
        let summary = run(&source, filter, &output).expect("extract");
        assert_eq!(summary.point_count, 27);
        let s = summary;
        assert!(s.nodes_total > 4, "expects several nodes: {s:?}");
        assert!(s.nodes_read < s.nodes_total, "read every node: {s:?}");
        assert!(s.points_scanned < 8000);
    }

    #[test]
    fn empty_selection_is_an_error_and_writes_nothing() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 500);
        let filter = box_filter([5000.0, 5000.0, 5000.0], [5001.0, 5001.0, 5001.0]);
        let output = dir.path().join("out.copc.laz");
        let err = run(&source, filter, &output).expect_err("zero points is an error");
        assert!(matches!(err, ExtractError::EmptySelection));
        assert_eq!(err.to_string(), "選んだ範囲に点がありません");
        assert!(!output.exists());
    }

    #[test]
    fn empty_selection_inside_a_node_is_also_an_error() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 500);
        let filter = box_filter([1000.2, 2000.2, 30.2], [1000.4, 2000.4, 30.4]);
        let output = dir.path().join("out.copc.laz");
        let err = run(&source, filter, &output).expect_err("zero points is an error");
        assert!(matches!(err, ExtractError::EmptySelection));
    }

    fn everything() -> ExtractFilter {
        box_filter([0.0, 0.0, 0.0], [10_000.0, 10_000.0, 10_000.0])
    }

    fn records_by_node(path: &Path) -> std::collections::BTreeMap<VoxelKey, Vec<Vec<u8>>> {
        let mut reader = CopcReader::from_path(path).expect("open");
        let file = reader.file().clone();
        let length = usize::from(file.header().point_data_record_length);
        file.hierarchy_entries()
            .filter(|entry| entry.has_point_data())
            .map(|entry| {
                let chunk = reader.read_node_chunk(entry.key).expect("chunk");
                let records = file
                    .decompress_chunk(&chunk, DecompressionSelection::all())
                    .expect("decompress");
                let records = records.chunks_exact(length).map(<[u8]>::to_vec).collect();
                (entry.key, records)
            })
            .collect()
    }

    #[test]
    fn output_holds_exactly_the_matching_records_in_their_source_nodes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let output = dir.path().join("out.copc.laz");
        let filter = box_filter([1000.0, 2000.0, 30.0], [1012.0, 2012.0, 45.0]);
        let summary = run(&source, filter.clone(), &output).expect("extract");
        assert!(summary.nodes_copied > 0, "{summary:?}");
        assert!(summary.nodes_recompressed > 0, "{summary:?}");

        let header = *CopcReader::from_path(&source).expect("open").header();
        let transform = LasTransform {
            scale: (
                header.x_scale_factor,
                header.y_scale_factor,
                header.z_scale_factor,
            ),
            offset: (header.x_offset, header.y_offset, header.z_offset),
        };
        let mut expected = records_by_node(&source);
        for records in expected.values_mut() {
            records.retain(|record| {
                let (x, y, z) = transform.position(record);
                filter.contains([x, y, z])
            });
        }
        expected.retain(|_, records| !records.is_empty());
        assert_eq!(records_by_node(&output), expected);
    }

    #[test]
    fn nodes_in_another_compression_format_are_recompressed_with_the_same_points() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 200);
        let (layout, metadata) = read_output_description(&source).expect("header");
        let mut reader = CopcReader::from_path(&source).expect("open");
        let filter = everything();
        let mut cutter =
            NodeCutter::new(reader.file().clone(), &filter, &layout, &metadata).expect("cutter");
        cutter.chunks_can_be_copied = false;
        let chunk = reader.read_node_chunk(VoxelKey::root()).expect("chunk");
        let point_count = chunk.point_count;
        let CutNode::Recompressed(node) = cutter.cut(chunk).expect("cut") else {
            panic!("the node was not recompressed");
        };
        assert_eq!(node.point_count(), point_count);
    }

    #[test]
    fn a_node_that_cannot_be_read_is_reported_as_a_read_error_and_leaves_no_output() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let last_node = *CopcReader::from_path(&source)
            .expect("open")
            .file()
            .hierarchy_entries()
            .filter(|entry| entry.has_point_data())
            .last()
            .expect("nodes");
        let mut bytes = std::fs::read(&source).expect("read");
        let start = usize::try_from(last_node.offset).expect("offset");
        let length = usize::try_from(last_node.byte_size).expect("size");
        bytes[start + 30..start + length].fill(0xFF);
        std::fs::write(&source, bytes).expect("write");

        let output = dir.path().join("out.copc.laz");
        let limits = ExtractLimits {
            workers: 1,
            ..ExtractLimits::default()
        };
        let err = extract_path(
            &source,
            &everything(),
            &output,
            limits,
            &NeverCancel,
            |_| {},
        )
        .expect_err("broken node");
        assert!(matches!(err, ExtractError::Read(_)), "{err}");
        assert!(!output.exists());
    }

    #[test]
    fn header_counts_returns_of_the_kept_points() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 500);
        let output = dir.path().join("out.copc.laz");
        let filter = box_filter([1000.0, 2000.0, 30.0], [1012.0, 2012.0, 45.0]);
        let summary = run(&source, filter, &output).expect("extract");
        let reader = las::Reader::from_path(&output).expect("las header");
        let header = reader.header();
        assert_eq!(header.number_of_points(), summary.point_count);
        assert_eq!(
            header.number_of_points_by_return(1),
            Some(summary.point_count)
        );
    }

    #[test]
    fn ancestors_without_points_are_kept_as_empty_hierarchy_entries() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 20, 50);
        let output = dir.path().join("out.copc.laz");
        let corner = box_filter([1018.5, 2018.5, 48.5], [1019.5, 2019.5, 49.5]);
        assert_eq!(
            run(&source, corner, &output).expect("extract").point_count,
            1
        );
        let reader = CopcReader::from_path(&output).expect("open");
        for entry in reader.file().hierarchy_entries() {
            if entry.key.level == 0 {
                continue;
            }
            let parent = VoxelKey {
                level: entry.key.level - 1,
                x: entry.key.x >> 1,
                y: entry.key.y >> 1,
                z: entry.key.z >> 1,
            };
            assert!(reader.file().hierarchy().contains_key(&parent));
        }
        CopcFile::open(&output).expect("pcv-core open");
    }

    #[test]
    fn held_bytes_do_not_grow_with_the_point_count() {
        let dir = tempfile::tempdir().expect("tempdir");
        let limits = ExtractLimits {
            workers: 4,
            memory_budget_bytes: 100_000,
        };
        for side in [10, 30] {
            let case = dir.path().join(side.to_string());
            std::fs::create_dir_all(&case).expect("mkdir");
            let source = make_copc(&case, side, 200);
            let summary = extract_path(
                &source,
                &everything(),
                &case.join("out.copc.laz"),
                limits,
                &NeverCancel,
                |_| {},
            )
            .expect("extract");
            assert_eq!(summary.point_count, u64::from(side).pow(3));
            assert!(
                summary.peak_held_bytes <= limits.memory_budget_bytes,
                "{summary:?}"
            );
        }
    }

    #[test]
    fn desktop_leaves_a_tenth_of_the_cores_to_the_screen() {
        assert_eq!(desktop_workers(20), 18);
        assert_eq!(desktop_workers(8), 7);
        assert_eq!(desktop_workers(1), 1);
    }

    #[test]
    fn a_budget_smaller_than_one_node_still_finishes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 200);
        let limits = ExtractLimits {
            workers: 4,
            memory_budget_bytes: 1,
        };
        let summary = extract_path(
            &source,
            &everything(),
            &dir.path().join("out.copc.laz"),
            limits,
            &NeverCancel,
            |_| {},
        )
        .expect("extract");
        assert_eq!(summary.point_count, 1000);
    }

    #[test]
    fn reports_progress_per_node() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 200);
        let output = dir.path().join("out.copc.laz");
        let calls = Arc::new(Mutex::new(Vec::<ReadProgress>::new()));
        let calls_in = Arc::clone(&calls);
        extract_path(
            &source,
            &everything(),
            &output,
            ExtractLimits::default(),
            &NeverCancel,
            move |p| calls_in.lock().expect("lock").push(p),
        )
        .expect("extract");
        let calls = calls.lock().expect("lock");
        assert!(calls.len() > 1);
        let last = calls.last().expect("last");
        assert_eq!(last.points_read, 1000);
        assert_eq!(last.total_points, 1000);
    }

    #[test]
    fn cancel_stops_during_scan() {
        struct CancelNow;
        impl CancelCheck for CancelNow {
            fn check(&self) -> copc_core::Result<()> {
                Err(copc_core::Error::Cancelled)
            }
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let source = make_copc(dir.path(), 10, 200);
        let output = dir.path().join("out.copc.laz");
        let err = extract_path(
            &source,
            &everything(),
            &output,
            ExtractLimits::default(),
            &CancelNow,
            |_| {},
        )
        .expect_err("cancelled");
        assert!(err.is_cancelled(), "{err}");
        assert!(!output.exists());
    }

    #[test]
    fn non_copc_input_fails_with_clear_message() {
        let dir = tempfile::tempdir().expect("tempdir");
        let las_path = dir.path().join("plain.las");
        write_grid_las(&las_path, 3);
        let filter = box_filter([0.0, 0.0, 0.0], [1.0, 1.0, 1.0]);
        let output = dir.path().join("out.copc.laz");
        let err = run(&las_path, filter, &output).expect_err("not a COPC");
        assert!(matches!(err, ExtractError::Open { .. }), "{err}");
    }

    #[test]
    fn merge_accepts_copc_inputs() {
        let dir = tempfile::tempdir().expect("tempdir");
        let a_dir = dir.path().join("a");
        let b_dir = dir.path().join("b");
        std::fs::create_dir_all(&a_dir).expect("mkdir");
        std::fs::create_dir_all(&b_dir).expect("mkdir");
        let a = make_copc(&a_dir, 6, 100);
        let b = make_copc(&b_dir, 5, 100);
        let output = dir.path().join("merged.copc.laz");
        let spill = tempfile::tempdir().expect("spill");
        let mut timings = crate::stage_timings::ConversionStageTimings::default();
        let summary = crate::merge::merge_paths_and_timings(
            vec![a, b],
            &output,
            spill.path(),
            &CopcWriterParams::new(100),
            &NeverCancel,
            |_| {},
            &mut timings,
        )
        .expect("merging COPC inputs");
        assert_eq!(summary.declared_points_total, 216 + 125);
        let file = CopcFile::open(&output).expect("open merged");
        assert_eq!(file.info().point_count, 216 + 125);
    }
}
