pub mod e57;
pub mod pcd;
pub mod ply;
pub mod scale;
pub mod write_metadata;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RawPoint {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub color: [u16; 3],
    pub intensity: u16,
}
