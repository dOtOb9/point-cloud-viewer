use std::io::{Read, Seek};

use crate::selected_points::{FieldNotRead, PointFields};
use crate::{CopcError, CopcFile, NodeKey};

pub const DEFAULT_PROFILE_CAP: usize = 2_000_000;
pub const PROFILE_HEADER_BYTES: usize = 24;
pub const PROFILE_RECORD_BYTES: usize = 12;
pub const PROFILE_FLAG_THINNED: u32 = 1;
pub const PROFILE_FLAG_COLOR: u32 = 2;
const MIN_LENGTH: f64 = 1e-9;

#[derive(Debug, thiserror::Error)]
pub enum ProfileError {
    #[error("断面の向きを決められません: {0}")]
    InvalidSection(String),
    #[error("断面の点を読めませんでした: {0}")]
    Read(#[from] CopcError),
    #[error(transparent)]
    FieldNotRead(#[from] FieldNotRead),
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionLine {
    pub a: [f64; 3],
    pub b: [f64; 3],
    pub up: [f64; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SectionAxes {
    origin: [f64; 3],
    along: [f64; 3],
    up: [f64; 3],
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

impl SectionAxes {
    pub fn new(line: &SectionLine) -> Result<Self, ProfileError> {
        let mut all = line.a.iter().chain(&line.b).chain(&line.up);
        if all.any(|v| !v.is_finite()) {
            return Err(ProfileError::InvalidSection(
                "有限でない値があります".to_string(),
            ));
        }
        let up_len = dot(line.up, line.up).sqrt();
        if up_len <= 1e-12 {
            return Err(ProfileError::InvalidSection(
                "上方向の長さが0です".to_string(),
            ));
        }
        let up = [
            line.up[0] / up_len,
            line.up[1] / up_len,
            line.up[2] / up_len,
        ];
        let ab = [
            line.b[0] - line.a[0],
            line.b[1] - line.a[1],
            line.b[2] - line.a[2],
        ];
        let ab_up = dot(ab, up);
        let horizontal = [
            ab[0] - up[0] * ab_up,
            ab[1] - up[1] * ab_up,
            ab[2] - up[2] * ab_up,
        ];
        let length = dot(horizontal, horizontal).sqrt();
        if length <= MIN_LENGTH {
            return Err(ProfileError::InvalidSection(
                "2点が同じ鉛直線上にあります".to_string(),
            ));
        }
        let along = [
            horizontal[0] / length,
            horizontal[1] / length,
            horizontal[2] / length,
        ];
        Ok(Self {
            origin: line.a,
            along,
            up,
        })
    }

    pub(crate) fn along(&self) -> [f64; 3] {
        self.along
    }

    pub(crate) fn up(&self) -> [f64; 3] {
        self.up
    }

    pub fn project(&self, p: [f64; 3]) -> (f64, f64) {
        let d = [
            p[0] - self.origin[0],
            p[1] - self.origin[1],
            p[2] - self.origin[2],
        ];
        (dot(d, self.along), dot(p, self.up))
    }

    pub(crate) fn ranges_of_box(&self, min: [f64; 3], max: [f64; 3]) -> ((f64, f64), (f64, f64)) {
        let mut s_range = (f64::INFINITY, f64::NEG_INFINITY);
        let mut z_range = (f64::INFINITY, f64::NEG_INFINITY);
        for i in 0..8 {
            let corner = [
                if i & 1 == 0 { min[0] } else { max[0] },
                if i & 2 == 0 { min[1] } else { max[1] },
                if i & 4 == 0 { min[2] } else { max[2] },
            ];
            let (s, z) = self.project(corner);
            s_range = (s_range.0.min(s), s_range.1.max(s));
            z_range = (z_range.0.min(z), z_range.1.max(z));
        }
        (s_range, z_range)
    }
}

#[derive(Debug, Clone, Copy)]
struct ProfilePoint {
    s: f32,
    z: f32,
    rgbc: [u8; 4],
}

const EMPTY_CELL: ProfilePoint = ProfilePoint {
    s: f32::NAN,
    z: 0.0,
    rgbc: [0; 4],
};

fn grid_dims(s_span: f64, z_span: f64, cells: usize) -> (usize, usize) {
    let s_span = s_span.max(MIN_LENGTH);
    let z_span = z_span.max(MIN_LENGTH);
    let side = (s_span * z_span / cells as f64).sqrt();
    let clamp = |n: f64| (n.floor().max(1.0) as usize).min(cells);
    let height = clamp(z_span / side);
    let width = clamp(s_span / side).min((cells / height).max(1));
    (width, height)
}

enum Sink {
    All(Vec<ProfilePoint>),
    Grid {
        cells: Vec<ProfilePoint>,
        width: usize,
        height: usize,
        s_min: f64,
        z_min: f64,
        s_span: f64,
        z_span: f64,
    },
}

impl Sink {
    fn add(&mut self, s: f64, z: f64, rgbc: [u8; 4]) {
        let point = ProfilePoint {
            s: s as f32,
            z: z as f32,
            rgbc,
        };
        match self {
            Sink::All(points) => points.push(point),
            Sink::Grid {
                cells,
                width,
                height,
                s_min,
                z_min,
                s_span,
                z_span,
            } => {
                let fx = ((s - *s_min) / *s_span * *width as f64).floor();
                let fy = ((z - *z_min) / *z_span * *height as f64).floor();
                let ix = (fx.max(0.0) as usize).min(*width - 1);
                let iy = (fy.max(0.0) as usize).min(*height - 1);
                let cell = &mut cells[iy * *width + ix];
                if cell.s.is_nan() {
                    *cell = point;
                }
            }
        }
    }

    fn into_points(self) -> Vec<ProfilePoint> {
        match self {
            Sink::All(points) => points,
            Sink::Grid { cells, .. } => cells.into_iter().filter(|c| !c.s.is_nan()).collect(),
        }
    }
}

pub fn read_section_profile<R: Read + Seek + Send>(
    file: &mut CopcFile<R>,
    line: &SectionLine,
    cap: usize,
) -> Result<Vec<u8>, ProfileError> {
    let cap = if cap == 0 { DEFAULT_PROFILE_CAP } else { cap };
    let axes = SectionAxes::new(line)?;
    let info = file.info();
    let has_color = info.has_color;
    let (min, max) = (info.min, info.max);
    let keys: Vec<NodeKey> = file.hierarchy().nodes().map(|n| n.key).collect();
    let total: u64 = file
        .hierarchy()
        .nodes()
        .map(|n| u64::from(n.point_count))
        .sum();

    let thinned = total > cap as u64;
    let mut sink = if thinned {
        let ((s_lo, s_hi), (z_lo, z_hi)) = axes.ranges_of_box(min, max);
        let (s_span, z_span) = ((s_hi - s_lo).max(MIN_LENGTH), (z_hi - z_lo).max(MIN_LENGTH));
        let (width, height) = grid_dims(s_span, z_span, cap);
        Sink::Grid {
            cells: vec![EMPTY_CELL; width * height],
            width,
            height,
            s_min: s_lo,
            z_min: z_lo,
            s_span,
            z_span,
        }
    } else {
        Sink::All(Vec::with_capacity(total as usize))
    };

    let fields = PointFields {
        classification: true,
        intensity: false,
        rgb: has_color,
    };
    for key in keys {
        for p in file.read_selected_points(key, fields)? {
            let (s, z) = axes.project([p.x, p.y, p.z]);
            if !s.is_finite() || !z.is_finite() {
                continue;
            }
            let rgb = if has_color {
                file.displayed_color(p.rgb()?)
            } else {
                [0, 0, 0, 255]
            };
            sink.add(s, z, [rgb[0], rgb[1], rgb[2], p.classification()?]);
        }
    }
    Ok(encode(&sink.into_points(), thinned, has_color))
}

fn encode(points: &[ProfilePoint], thinned: bool, has_color: bool) -> Vec<u8> {
    let mut s_range = (f32::INFINITY, f32::NEG_INFINITY);
    let mut z_range = (f32::INFINITY, f32::NEG_INFINITY);
    for p in points {
        s_range = (s_range.0.min(p.s), s_range.1.max(p.s));
        z_range = (z_range.0.min(p.z), z_range.1.max(p.z));
    }
    if points.is_empty() {
        s_range = (0.0, 0.0);
        z_range = (0.0, 0.0);
    }
    let mut flags = 0u32;
    if thinned {
        flags |= PROFILE_FLAG_THINNED;
    }
    if has_color {
        flags |= PROFILE_FLAG_COLOR;
    }
    let mut out = Vec::with_capacity(PROFILE_HEADER_BYTES + points.len() * PROFILE_RECORD_BYTES);
    out.extend_from_slice(&(points.len() as u32).to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    for v in [s_range.0, s_range.1, z_range.0, z_range.1] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    for p in points {
        out.extend_from_slice(&p.s.to_le_bytes());
        out.extend_from_slice(&p.z.to_le_bytes());
        out.extend_from_slice(&p.rgbc);
    }
    out
}

#[cfg(test)]
mod tests;
