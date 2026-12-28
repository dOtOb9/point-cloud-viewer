mod error;
mod manifest;
mod parse;
mod range_reader;
mod read;
mod write;
mod zip_end;

pub use error::{ProjectError, Result, ShortText};
pub use manifest::{
    CreatedFrom, Display, Layer, LayerCrs, Measurement, MeasurementCrs, MeasurementDisplay,
    MeasurementKind, MeasurementLayer, PointCloudLayer, ProjectManifest, FORMAT_NAME,
    FORMAT_VERSION, MAX_LAYER_FILE_BYTES, MAX_MANIFEST_BYTES,
};
pub use parse::{UnknownFields, MAX_UNKNOWN_FIELD_NAMES, MAX_UNKNOWN_FIELD_NAME_BYTES};
pub use range_reader::RangeReader;
pub use read::{read_project, PointCloudRange, ProjectContents};
pub use write::{write_project, PointCloudSource, COPY_BUFFER_BYTES};
pub use zip_end::{MAX_CENTRAL_DIRECTORY_BYTES, MAX_ENTRIES};

const MANIFEST_ENTRY_NAME: &str = "project.json";
