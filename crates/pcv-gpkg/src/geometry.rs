const WKB_LITTLE_ENDIAN: u8 = 1;
const WKB_LINESTRING_Z: u32 = 1002;
const WKB_POLYGON_Z: u32 = 1003;
const HEADER_VERSION_1: u8 = 0;
const LITTLE_ENDIAN_FLAG: u8 = 0b0000_0001;
const XYZ_ENVELOPE_FLAG: u8 = 0b0000_0100;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Envelope {
    pub(crate) min: [f64; 3],
    pub(crate) max: [f64; 3],
}

impl Envelope {
    pub(crate) const EMPTY: Self = Self {
        min: [f64::INFINITY; 3],
        max: [f64::NEG_INFINITY; 3],
    };

    pub(crate) fn of(points: &[[f64; 3]]) -> Self {
        points.iter().fold(Self::EMPTY, |envelope, point| {
            envelope.including(&Self {
                min: *point,
                max: *point,
            })
        })
    }

    pub(crate) fn including(self, other: &Self) -> Self {
        Self {
            min: std::array::from_fn(|axis| self.min[axis].min(other.min[axis])),
            max: std::array::from_fn(|axis| self.max[axis].max(other.max[axis])),
        }
    }
}

pub(crate) fn closed_counterclockwise_ring(points: &[[f64; 3]]) -> Vec<[f64; 3]> {
    let mut ring = points.to_vec();
    if ring.len() > 1 && ring.first() == ring.last() {
        ring.pop();
    }
    if twice_signed_horizontal_area(&ring) < 0.0 {
        ring[1..].reverse();
    }
    if let Some(first) = ring.first().copied() {
        ring.push(first);
    }
    ring
}

fn twice_signed_horizontal_area(ring: &[[f64; 3]]) -> f64 {
    let Some(origin) = ring.first() else {
        return 0.0;
    };
    ring.iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(p, q)| {
            (p[0] - origin[0]) * (q[1] - origin[1]) - (q[0] - origin[0]) * (p[1] - origin[1])
        })
        .sum()
}

pub(crate) fn linestring_blob(points: &[[f64; 3]], srs_id: i32) -> Vec<u8> {
    let mut blob = header(Envelope::of(points), srs_id);
    push_wkb_type(&mut blob, WKB_LINESTRING_Z);
    push_points(&mut blob, points);
    blob
}

pub(crate) fn polygon_blob(exterior: &[[f64; 3]], srs_id: i32) -> Vec<u8> {
    let mut blob = header(Envelope::of(exterior), srs_id);
    push_wkb_type(&mut blob, WKB_POLYGON_Z);
    let ring_count: u32 = 1;
    blob.extend(ring_count.to_le_bytes());
    push_points(&mut blob, exterior);
    blob
}

fn header(envelope: Envelope, srs_id: i32) -> Vec<u8> {
    let mut blob = vec![
        b'G',
        b'P',
        HEADER_VERSION_1,
        LITTLE_ENDIAN_FLAG | XYZ_ENVELOPE_FLAG,
    ];
    blob.extend(srs_id.to_le_bytes());
    for axis in 0..3 {
        blob.extend(envelope.min[axis].to_le_bytes());
        blob.extend(envelope.max[axis].to_le_bytes());
    }
    blob
}

fn push_wkb_type(blob: &mut Vec<u8>, wkb_type: u32) {
    blob.push(WKB_LITTLE_ENDIAN);
    blob.extend(wkb_type.to_le_bytes());
}

fn push_points(blob: &mut Vec<u8>, points: &[[f64; 3]]) {
    blob.extend((points.len() as u32).to_le_bytes());
    for coordinate in points.iter().flatten() {
        blob.extend(coordinate.to_le_bytes());
    }
}
