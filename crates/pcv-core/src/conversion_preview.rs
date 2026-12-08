use copc_core::LasPointRecord;

use crate::{encode_node, NodePoint, HEADER_BYTES, POINT_STRIDE};

pub const PREVIEW_GRID_SIDE: usize = 16;
pub const MAX_TOTAL_POINTS_WITHOUT_PREVIEW: u64 = 1_000_000;
const NODE_POINT_COUNT_OFFSET: usize = 8;
const MAX_SAMPLE_LEVEL: u32 = 63;
const OPAQUE_ALPHA: u8 = 255;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PreviewSource {
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
    pub total_points: u64,
    pub has_color: bool,
}

pub fn preview_source_of_las_header(header: &las::Header) -> PreviewSource {
    let bounds = header.bounds();
    PreviewSource {
        bounds_min: [bounds.min.x, bounds.min.y, bounds.min.z],
        bounds_max: [bounds.max.x, bounds.max.y, bounds.max.z],
        total_points: header.number_of_points(),
        has_color: header.point_format().has_color,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PreviewPoint {
    pub index: u64,
    pub position: [f64; 3],
    pub rgb: [u16; 3],
    pub intensity: u16,
    pub classification: u8,
}

impl PreviewPoint {
    pub fn of_record(index: u64, record: &LasPointRecord) -> PreviewPoint {
        PreviewPoint {
            index,
            position: [record.x, record.y, record.z],
            rgb: [record.red, record.green, record.blue],
            intensity: record.intensity,
            classification: record.classification,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct PreviewNode {
    pub key: String,
    pub position_key: String,
    pub point_count: u32,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreviewReplacement {
    pub old_key: String,
    pub new_key: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PreviewUpdate {
    pub source: PreviewSource,
    pub nodes: Vec<PreviewNode>,
    pub replacements: Vec<PreviewReplacement>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreviewReadError {
    InvalidKey(String),
    Gone,
    Internal(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ColorDepth {
    Eight,
    Sixteen,
}

impl ColorDepth {
    fn of_points(points: &[PreviewPoint]) -> Option<ColorDepth> {
        if points.is_empty() {
            return None;
        }
        let above_eight_bits = points
            .iter()
            .any(|p| p.rgb.iter().any(|&channel| channel > u16::from(u8::MAX)));
        Some(if above_eight_bits {
            ColorDepth::Sixteen
        } else {
            ColorDepth::Eight
        })
    }

    fn to_u8(self, value: u16) -> u8 {
        match self {
            ColorDepth::Eight => value as u8,
            ColorDepth::Sixteen => (value >> 8) as u8,
        }
    }
}

pub fn sample_level(index: u64) -> u32 {
    splitmix64(index).trailing_zeros().min(MAX_SAMPLE_LEVEL)
}

fn splitmix64(value: u64) -> u64 {
    let mut z = value.wrapping_add(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

pub fn initial_coarseness(total_points: u64, cap: u64) -> u32 {
    let ratio = total_points.div_ceil(cap.max(1));
    if ratio <= 1 {
        0
    } else {
        u64::BITS - (ratio - 1).leading_zeros()
    }
}

pub fn position_key(ix: usize, iy: usize) -> String {
    format!("cell-{ix}-{iy}")
}

pub fn generation_key(ix: usize, iy: usize, generation: u32) -> String {
    format!("{}@g{generation}", position_key(ix, iy))
}

pub fn parse_generation_key(key: &str) -> Result<(usize, usize, u32), PreviewReadError> {
    let invalid = || PreviewReadError::InvalidKey(key.to_string());
    let rest = key.strip_prefix("cell-").ok_or_else(invalid)?;
    let (cell, generation) = rest.split_once("@g").ok_or_else(invalid)?;
    let (ix, iy) = cell.split_once('-').ok_or_else(invalid)?;
    let ix = parse_decimal::<usize>(ix).ok_or_else(invalid)?;
    let iy = parse_decimal::<usize>(iy).ok_or_else(invalid)?;
    let generation = parse_decimal::<u32>(generation).ok_or_else(invalid)?;
    if ix >= PREVIEW_GRID_SIDE || iy >= PREVIEW_GRID_SIDE || generation == 0 {
        return Err(invalid());
    }
    Ok((ix, iy, generation))
}

fn parse_decimal<T: std::str::FromStr>(text: &str) -> Option<T> {
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

#[derive(Debug, Clone, Copy)]
struct PublishedCell {
    generation: u32,
    point_count: usize,
}

#[derive(Debug)]
struct RetiredContent {
    generation: u32,
    node_bytes: Vec<u8>,
}

#[derive(Debug)]
struct PreviewCell {
    origin: [f64; 3],
    bounds_min: [f64; 3],
    bounds_max: [f64; 3],
    records: Vec<u8>,
    levels: Vec<u8>,
    generation: u32,
    published: Option<PublishedCell>,
    retired: Option<RetiredContent>,
    changed: bool,
}

impl PreviewCell {
    fn node_bytes(&self, point_count: usize, has_color: bool) -> Result<Vec<u8>, PreviewReadError> {
        let count = u32::try_from(point_count)
            .map_err(|_| PreviewReadError::Internal(format!("too many points: {point_count}")))?;
        let mut bytes = encode_node(&[], self.origin, has_color).bytes;
        bytes[NODE_POINT_COUNT_OFFSET..NODE_POINT_COUNT_OFFSET + 4]
            .copy_from_slice(&count.to_le_bytes());
        bytes.extend_from_slice(&self.records[..point_count * POINT_STRIDE]);
        Ok(bytes)
    }

    fn published_content(
        &self,
        generation: u32,
        has_color: bool,
    ) -> Result<Vec<u8>, PreviewReadError> {
        if let Some(retired) = self.retired.as_ref().filter(|r| r.generation == generation) {
            return Ok(retired.node_bytes.clone());
        }
        match self.published {
            Some(p) if p.generation == generation && self.retired.is_none() => {
                self.node_bytes(p.point_count, has_color)
            }
            _ => Err(PreviewReadError::Gone),
        }
    }

    fn retire_published_content(&mut self, has_color: bool) {
        let Some(published) = self.published else {
            return;
        };
        if self.retired.is_some() {
            return;
        }
        if let Ok(node_bytes) = self.node_bytes(published.point_count, has_color) {
            self.retired = Some(RetiredContent {
                generation: published.generation,
                node_bytes,
            });
        }
    }

    fn retained_bytes(&self) -> usize {
        self.records.capacity()
            + self.levels.capacity()
            + self.retired.as_ref().map_or(0, |r| r.node_bytes.capacity())
    }

    fn point_count(&self) -> usize {
        self.levels.len()
    }

    fn append(&mut self, points: &[(NodePoint, u8)], has_color: bool) {
        let node_points: Vec<NodePoint> = points.iter().map(|(p, _)| *p).collect();
        let encoded = encode_node(&node_points, self.origin, has_color);
        self.records
            .extend_from_slice(&encoded.bytes[HEADER_BYTES..]);
        self.levels.extend(points.iter().map(|(_, level)| *level));
        for (p, _) in points {
            for (axis, value) in [p.x, p.y, p.z].into_iter().enumerate() {
                self.bounds_min[axis] = self.bounds_min[axis].min(value);
                self.bounds_max[axis] = self.bounds_max[axis].max(value);
            }
        }
        self.changed = true;
    }

    fn keep_levels_at_least(&mut self, coarseness: u32, has_color: bool) -> usize {
        let before = self.point_count();
        let removes_any = self.levels.iter().any(|&l| u32::from(l) < coarseness);
        if !removes_any {
            return 0;
        }
        self.retire_published_content(has_color);
        let mut kept = 0;
        for i in 0..before {
            if u32::from(self.levels[i]) < coarseness {
                continue;
            }
            if kept != i {
                self.levels[kept] = self.levels[i];
                self.records.copy_within(
                    i * POINT_STRIDE..(i + 1) * POINT_STRIDE,
                    kept * POINT_STRIDE,
                );
            }
            kept += 1;
        }
        self.levels.truncate(kept);
        self.records.truncate(kept * POINT_STRIDE);
        self.levels.shrink_to_fit();
        self.records.shrink_to_fit();
        self.changed = true;
        before - kept
    }
}

#[derive(Debug)]
pub struct PreviewStore {
    source: PreviewSource,
    cap: u64,
    coarseness: u32,
    color_depth: Option<ColorDepth>,
    cells: Vec<PreviewCell>,
    stored_points: u64,
}

impl PreviewStore {
    pub fn new(source: PreviewSource, cap: u64) -> Option<PreviewStore> {
        if source.total_points <= MAX_TOTAL_POINTS_WITHOUT_PREVIEW || cap == 0 {
            return None;
        }
        let cells = (0..PREVIEW_GRID_SIDE * PREVIEW_GRID_SIDE)
            .map(|i| new_cell(&source, i % PREVIEW_GRID_SIDE, i / PREVIEW_GRID_SIDE))
            .collect();
        Some(PreviewStore {
            source,
            cap,
            coarseness: initial_coarseness(source.total_points, cap),
            color_depth: None,
            cells,
            stored_points: 0,
        })
    }

    pub fn source(&self) -> &PreviewSource {
        &self.source
    }

    pub fn cap(&self) -> u64 {
        self.cap
    }

    pub fn coarseness(&self) -> u32 {
        self.coarseness
    }

    pub fn stored_points(&self) -> u64 {
        self.stored_points
    }

    pub fn retained_bytes(&self) -> usize {
        self.cells.iter().map(PreviewCell::retained_bytes).sum()
    }

    pub fn has_changes(&self) -> bool {
        self.cells.iter().any(|cell| cell.changed)
    }

    pub fn add(&mut self, points: &[PreviewPoint]) {
        if self.source.has_color && self.color_depth.is_none() {
            self.color_depth = ColorDepth::of_points(points);
        }
        let mut by_cell: Vec<Vec<(NodePoint, u8)>> =
            (0..self.cells.len()).map(|_| Vec::new()).collect();
        for point in points {
            if !point.position.iter().all(|v| v.is_finite()) {
                continue;
            }
            let level = sample_level(point.index);
            if level < self.coarseness {
                continue;
            }
            let cell = self.cell_index_of(point.position);
            by_cell[cell].push((self.node_point_of(point), level as u8));
        }
        let has_color = self.source.has_color;
        for (cell, points) in self.cells.iter_mut().zip(by_cell) {
            if points.is_empty() {
                continue;
            }
            self.stored_points += points.len() as u64;
            cell.append(&points, has_color);
        }
        while self.stored_points > self.cap {
            self.coarsen();
        }
    }

    fn coarsen(&mut self) {
        self.coarseness += 1;
        let coarseness = self.coarseness;
        let has_color = self.source.has_color;
        let removed: usize = self
            .cells
            .iter_mut()
            .map(|cell| cell.keep_levels_at_least(coarseness, has_color))
            .sum();
        self.stored_points -= removed as u64;
    }

    pub fn publish(&mut self) -> Option<PreviewUpdate> {
        if !self.has_changes() {
            return None;
        }
        let mut replacements = Vec::new();
        for (i, cell) in self.cells.iter_mut().enumerate() {
            if !cell.changed {
                continue;
            }
            cell.changed = false;
            let (ix, iy) = (i % PREVIEW_GRID_SIDE, i / PREVIEW_GRID_SIDE);
            let previous = cell.published.take();
            cell.retired = None;
            if cell.point_count() == 0 {
                continue;
            }
            cell.generation += 1;
            let new_key = generation_key(ix, iy, cell.generation);
            if let Some(previous) = previous {
                replacements.push(PreviewReplacement {
                    old_key: generation_key(ix, iy, previous.generation),
                    new_key,
                });
            }
            cell.published = Some(PublishedCell {
                generation: cell.generation,
                point_count: cell.point_count(),
            });
        }
        Some(PreviewUpdate {
            source: self.source,
            nodes: self.published_nodes(),
            replacements,
        })
    }

    pub fn published_nodes(&self) -> Vec<PreviewNode> {
        self.cells
            .iter()
            .enumerate()
            .filter_map(|(i, cell)| {
                let published = cell.published?;
                let (ix, iy) = (i % PREVIEW_GRID_SIDE, i / PREVIEW_GRID_SIDE);
                Some(PreviewNode {
                    key: generation_key(ix, iy, published.generation),
                    position_key: position_key(ix, iy),
                    point_count: u32::try_from(published.point_count).unwrap_or(u32::MAX),
                    bounds_min: cell.bounds_min,
                    bounds_max: cell.bounds_max,
                })
            })
            .collect()
    }

    pub fn read_node(&self, key: &str) -> Result<Vec<u8>, PreviewReadError> {
        let (ix, iy, generation) = parse_generation_key(key)?;
        let cell = &self.cells[iy * PREVIEW_GRID_SIDE + ix];
        cell.published_content(generation, self.source.has_color)
    }

    fn cell_index_of(&self, position: [f64; 3]) -> usize {
        let ix = grid_index(
            position[0],
            self.source.bounds_min[0],
            self.source.bounds_max[0],
        );
        let iy = grid_index(
            position[1],
            self.source.bounds_min[1],
            self.source.bounds_max[1],
        );
        iy * PREVIEW_GRID_SIDE + ix
    }

    fn node_point_of(&self, point: &PreviewPoint) -> NodePoint {
        let color = match (self.source.has_color, self.color_depth) {
            (true, Some(depth)) => Some([
                depth.to_u8(point.rgb[0]),
                depth.to_u8(point.rgb[1]),
                depth.to_u8(point.rgb[2]),
                OPAQUE_ALPHA,
            ]),
            _ => None,
        };
        NodePoint {
            x: point.position[0],
            y: point.position[1],
            z: point.position[2],
            color,
            intensity: point.intensity,
            classification: point.classification,
        }
    }
}

fn usable_extent(min: f64, max: f64) -> Option<f64> {
    let extent = max - min;
    (extent.is_finite() && extent > 0.0).then_some(extent)
}

fn grid_index(value: f64, min: f64, max: f64) -> usize {
    let Some(extent) = usable_extent(min, max) else {
        return 0;
    };
    let scaled = ((value - min) / extent * PREVIEW_GRID_SIDE as f64).floor();
    scaled.clamp(0.0, (PREVIEW_GRID_SIDE - 1) as f64) as usize
}

fn grid_edge(min: f64, max: f64, index: usize) -> f64 {
    let Some(extent) = usable_extent(min, max) else {
        return min;
    };
    min + extent * index as f64 / PREVIEW_GRID_SIDE as f64
}

fn new_cell(source: &PreviewSource, ix: usize, iy: usize) -> PreviewCell {
    let (min, max) = (source.bounds_min, source.bounds_max);
    let bounds_min = [
        grid_edge(min[0], max[0], ix),
        grid_edge(min[1], max[1], iy),
        min[2],
    ];
    let bounds_max = [
        grid_edge(min[0], max[0], ix + 1),
        grid_edge(min[1], max[1], iy + 1),
        max[2],
    ];
    PreviewCell {
        origin: bounds_min,
        bounds_min,
        bounds_max,
        records: Vec::new(),
        levels: Vec::new(),
        generation: 0,
        published: None,
        retired: None,
        changed: false,
    }
}
