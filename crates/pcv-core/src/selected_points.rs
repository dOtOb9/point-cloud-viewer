use std::io::{Read, Seek};

use copc_core::VoxelKey;
use copc_reader::{CopcReader, LasHeader};
use laz::las::selective::DecompressionSelection;

const Z_OFFSET: usize = 8;
const Y_OFFSET: usize = 4;
const INTENSITY_OFFSET: usize = 12;
const CLASSIFICATION_OFFSET: usize = 16;
const RGB_OFFSET: usize = 30;
const FORMATS_WITH_RGB: [u8; 2] = [7, 8];

const CLASS_UNCLASSIFIED: u8 = 1;
const CLASS_RETIRED_OVERLAP: u8 = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PointFields {
    pub classification: bool,
    pub intensity: bool,
    pub rgb: bool,
}

impl PointFields {
    pub const POSITION: Self = Self {
        classification: false,
        intensity: false,
        rgb: false,
    };

    fn selection(self) -> DecompressionSelection {
        let mut selection = DecompressionSelection::base().decompress_z();
        if self.classification {
            selection = selection.decompress_classification();
        }
        if self.intensity {
            selection = selection.decompress_intensity();
        }
        if self.rgb {
            selection = selection.decompress_rgb();
        }
        selection
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the point field `{0}` is used but was not read")]
pub struct FieldNotRead(&'static str);

impl From<FieldNotRead> for copc_core::Error {
    fn from(error: FieldNotRead) -> Self {
        copc_core::Error::InvalidInput(error.to_string())
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SelectedPoint {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    classification: Option<u8>,
    intensity: Option<u16>,
    rgb: Option<[u16; 3]>,
}

impl SelectedPoint {
    pub fn at(x: f64, y: f64, z: f64) -> Self {
        Self {
            x,
            y,
            z,
            classification: None,
            intensity: None,
            rgb: None,
        }
    }

    pub fn with_classification(self, classification: u8) -> Self {
        Self {
            classification: Some(classification),
            ..self
        }
    }

    pub fn with_intensity(self, intensity: u16) -> Self {
        Self {
            intensity: Some(intensity),
            ..self
        }
    }

    pub fn with_rgb(self, rgb: [u16; 3]) -> Self {
        Self {
            rgb: Some(rgb),
            ..self
        }
    }

    pub fn classification(&self) -> Result<u8, FieldNotRead> {
        self.classification.ok_or(FieldNotRead("classification"))
    }

    pub fn intensity(&self) -> Result<u16, FieldNotRead> {
        self.intensity.ok_or(FieldNotRead("intensity"))
    }

    pub fn rgb(&self) -> Result<[u16; 3], FieldNotRead> {
        self.rgb.ok_or(FieldNotRead("rgb"))
    }
}

pub fn has_rgb(header: &LasHeader) -> bool {
    FORMATS_WITH_RGB.contains(&(header.point_data_record_format & 0x3F))
}

pub fn read_selected_points<R: Read + Seek + Send>(
    reader: &mut CopcReader<R>,
    key: VoxelKey,
    fields: PointFields,
) -> copc_core::Result<Vec<SelectedPoint>> {
    refuse_records_shorter_than_their_format(reader.header())?;
    let chunk = reader.read_node_chunk(key)?;
    let records = reader.file().decompress_chunk(&chunk, fields.selection())?;
    drop(chunk);
    let header = reader.header();
    let fields = PointFields {
        rgb: fields.rgb && has_rgb(header),
        ..fields
    };
    Ok(records
        .chunks_exact(usize::from(header.point_data_record_length))
        .map(|record| point_of_record(record, header, fields))
        .collect())
}

fn refuse_records_shorter_than_their_format(header: &LasHeader) -> copc_core::Result<()> {
    let format_id = header.point_data_record_format & 0x3F;
    let format = las::point::Format::new(format_id)
        .map_err(|error| copc_core::Error::Las(error.to_string()))?;
    if header.point_data_record_length < format.len() {
        return Err(copc_core::Error::InvalidData(format!(
            "point record length {} is smaller than point format {format_id} base length {}",
            header.point_data_record_length,
            format.len()
        )));
    }
    Ok(())
}

fn point_of_record(record: &[u8], header: &LasHeader, fields: PointFields) -> SelectedPoint {
    let mut point = SelectedPoint::at(
        f64::from(i32_at(record, 0)) * header.x_scale_factor + header.x_offset,
        f64::from(i32_at(record, Y_OFFSET)) * header.y_scale_factor + header.y_offset,
        f64::from(i32_at(record, Z_OFFSET)) * header.z_scale_factor + header.z_offset,
    );
    if fields.classification {
        point = point.with_classification(classification_without_overlap(
            record[CLASSIFICATION_OFFSET],
        ));
    }
    if fields.intensity {
        point = point.with_intensity(u16_at(record, INTENSITY_OFFSET));
    }
    if fields.rgb {
        point = point.with_rgb([
            u16_at(record, RGB_OFFSET),
            u16_at(record, RGB_OFFSET + 2),
            u16_at(record, RGB_OFFSET + 4),
        ]);
    }
    point
}

fn classification_without_overlap(code: u8) -> u8 {
    if code == CLASS_RETIRED_OVERLAP {
        CLASS_UNCLASSIFIED
    } else {
        code
    }
}

fn i32_at(record: &[u8], offset: usize) -> i32 {
    i32::from_le_bytes([
        record[offset],
        record[offset + 1],
        record[offset + 2],
        record[offset + 3],
    ])
}

fn u16_at(record: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes([record[offset], record[offset + 1]])
}

#[cfg(test)]
mod format_tests;
#[cfg(test)]
pub(crate) mod tests;
