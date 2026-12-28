use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use copc_core::{Bounds, CopcInfo, Entry, Error, Result, StreamingLayout, VoxelKey};
use laz::LazVlr;

use crate::metadata::CopcWriteMetadata;
use crate::node_pipeline::{compress_standalone_chunk, ChunkWriter, CompressedNode};
use crate::record::LasTransform;
use crate::scratch::ScratchFs;
use crate::validate::{validate_streaming_layout_supported, validate_write_setup, PointStats};
use crate::writer::{output_laz_vlr, output_record_length, write_copc_file, PointDataWritten};

const RETURN_NUMBER_BYTE: usize = 14;
const RETURN_NUMBER_MASK: u8 = 0x0F;
const GPS_TIME_BYTE: usize = 22;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OctreeShape {
    pub center: (f64, f64, f64),
    pub halfsize: f64,
    pub spacing: f64,
}

impl From<&CopcInfo> for OctreeShape {
    fn from(info: &CopcInfo) -> Self {
        Self {
            center: info.center,
            halfsize: info.halfsize,
            spacing: info.spacing,
        }
    }
}

pub struct FinishedNode {
    node: CompressedNode,
    bounds: Bounds,
    stats: PointStats,
}

impl FinishedNode {
    pub fn point_count(&self) -> usize {
        self.node.point_count
    }
}

pub struct NodeEncoder {
    laz_vlr: LazVlr,
    record_length: usize,
    transform: LasTransform,
}

impl NodeEncoder {
    pub fn new(layout: &StreamingLayout, transform: LasTransform) -> Result<Self> {
        validate_streaming_layout_supported(layout)?;
        Ok(Self {
            laz_vlr: output_laz_vlr(layout)?,
            record_length: usize::from(output_record_length(layout)?),
            transform,
        })
    }

    pub fn record_length(&self) -> usize {
        self.record_length
    }

    pub fn accepts_chunks_compressed_with(&self, source: &LazVlr) -> bool {
        self.laz_vlr.items() == source.items()
    }

    pub fn copy_chunk(
        &self,
        key: VoxelKey,
        records: &[u8],
        chunk: Vec<u8>,
    ) -> Result<FinishedNode> {
        self.finish(key, records, chunk)
    }

    pub fn compress(&self, key: VoxelKey, records: &[u8]) -> Result<FinishedNode> {
        let chunk = compress_standalone_chunk(records, &self.laz_vlr)?;
        self.finish(key, records, chunk)
    }

    fn finish(&self, key: VoxelKey, records: &[u8], chunk: Vec<u8>) -> Result<FinishedNode> {
        let mut bounds: Option<Bounds> = None;
        let mut stats = PointStats::new();
        for (index, record) in records.chunks_exact(self.record_length).enumerate() {
            let (x, y, z) = self.transform.position(record);
            match bounds.as_mut() {
                Some(bounds) => bounds.extend(x, y, z),
                None => bounds = Some(Bounds::point(x, y, z)),
            }
            let gps_time = f64::from_le_bytes(bytes_at(record, GPS_TIME_BYTE));
            stats.record(
                index,
                gps_time,
                record[RETURN_NUMBER_BYTE] & RETURN_NUMBER_MASK,
            )?;
        }
        Ok(FinishedNode {
            node: CompressedNode {
                key,
                point_count: records.len() / self.record_length,
                bytes: chunk,
            },
            bounds: bounds
                .ok_or_else(|| Error::InvalidInput(format!("node {key:?} has no points")))?,
            stats,
        })
    }
}

impl LasTransform {
    pub fn position(&self, record: &[u8]) -> (f64, f64, f64) {
        let axis = |start: usize, scale: f64, offset: f64| {
            scale * f64::from(i32::from_le_bytes(bytes_at(record, start))) + offset
        };
        (
            axis(0, self.scale.0, self.offset.0),
            axis(4, self.scale.1, self.offset.1),
            axis(8, self.scale.2, self.offset.2),
        )
    }
}

fn bytes_at<const N: usize>(record: &[u8], start: usize) -> [u8; N] {
    let mut bytes = [0u8; N];
    bytes.copy_from_slice(&record[start..start + N]);
    bytes
}

pub fn write_copc_from_nodes(
    fs: &dyn ScratchFs,
    path: &Path,
    layout: &StreamingLayout,
    metadata: &CopcWriteMetadata,
    octree: OctreeShape,
    nodes: impl Iterator<Item = Result<FinishedNode>>,
) -> Result<()> {
    validate_streaming_layout_supported(layout)?;
    let transform = metadata
        .transform()
        .ok_or_else(|| Error::InvalidInput("copying nodes needs a LAS scale and offset".into()))?;
    write_copc_file(
        path,
        fs,
        layout,
        &metadata.to_output(),
        transform,
        octree,
        None,
        |writer, laz_vlr, _| {
            let mut chunks = ChunkWriter::begin(writer)?;
            let mut bounds: Option<Bounds> = None;
            let mut stats = PointStats::new();
            let mut total_points = 0u64;
            for node in nodes {
                let node = node?;
                total_points += node.point_count() as u64;
                stats.merge(&node.stats);
                match bounds.as_mut() {
                    Some(bounds) => {
                        let (min, max) = (node.bounds.min, node.bounds.max);
                        bounds.extend(min.0, min.1, min.2);
                        bounds.extend(max.0, max.1, max.2);
                    }
                    None => bounds = Some(node.bounds),
                }
                chunks.push(node.node)?;
            }
            let bounds = bounds
                .ok_or_else(|| Error::InvalidInput("cannot write empty cloud to COPC".into()))?;
            validate_write_setup(bounds, transform.scale, transform.offset)?;
            Ok(PointDataWritten {
                hierarchy: with_empty_ancestors(chunks.finish(laz_vlr)?),
                bounds,
                stats,
                total_points,
                disk_partition_time: Duration::ZERO,
            })
        },
    )
}

fn with_empty_ancestors(entries: Vec<Entry>) -> Vec<Entry> {
    let mut by_key: BTreeMap<VoxelKey, Entry> =
        entries.iter().map(|entry| (entry.key, *entry)).collect();
    for entry in &entries {
        let mut key = entry.key;
        while let Some(parent) = parent_of(key) {
            if by_key.contains_key(&parent) {
                break;
            }
            by_key.insert(
                parent,
                Entry {
                    key: parent,
                    offset: 0,
                    byte_size: 0,
                    point_count: 0,
                },
            );
            key = parent;
        }
    }
    by_key.into_values().collect()
}

fn parent_of(key: VoxelKey) -> Option<VoxelKey> {
    (key.level > 0).then(|| VoxelKey {
        level: key.level - 1,
        x: key.x >> 1,
        y: key.y >> 1,
        z: key.z >> 1,
    })
}
