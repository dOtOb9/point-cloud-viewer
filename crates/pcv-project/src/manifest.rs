use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::error::{ProjectError, Result, ShortText};

pub const FORMAT_NAME: &str = "pcv-project";
pub const FORMAT_VERSION: u32 = 1;
pub const MAX_MANIFEST_BYTES: u64 = 32 * 1024 * 1024;
pub const MAX_LAYER_FILE_BYTES: usize = 255;

const LAYER_DIRECTORY: &str = "layers/";
const SHA256_HEX_CHARS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectManifest {
    pub format: String,
    pub version: u32,
    pub id: String,
    pub name: String,
    pub saved_at: String,
    pub layers: Vec<Layer>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Layer {
    PointCloud(PointCloudLayer),
    Measurement(MeasurementLayer),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointCloudLayer {
    pub id: String,
    pub name: String,
    pub file: String,
    pub sha256: Option<String>,
    pub point_count: u64,
    pub crs: Option<LayerCrs>,
    pub assigned_crs: Option<u32>,
    pub created_from: Option<CreatedFrom>,
    pub display: Display,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementLayer {
    pub id: String,
    pub name: String,
    pub created_from: Option<CreatedFrom>,
    pub display: MeasurementDisplay,
    pub crs: Option<MeasurementCrs>,
    pub measurement: Measurement,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasurementCrs {
    pub epsg: Option<u32>,
    pub name: String,
    pub kind: String,
    pub horizontal_unit_to_meter: Option<f64>,
    pub vertical_unit_to_meter: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MeasurementDisplay {
    pub visible: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LayerCrs {
    pub epsg: Option<u32>,
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedFrom {
    pub operation: String,
    pub layer_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Display {
    pub visible: bool,
    pub color_mode: String,
    pub point_shape: String,
    pub point_size: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MeasurementKind {
    Distance,
    Height,
    Area,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Measurement {
    pub kind: MeasurementKind,
    pub up: [f64; 3],
    pub points: Vec<[f64; 3]>,
}

impl ProjectManifest {
    pub fn new(id: String, name: String, saved_at: String, layers: Vec<Layer>) -> Self {
        Self {
            format: FORMAT_NAME.to_string(),
            version: FORMAT_VERSION,
            id,
            name,
            saved_at,
            layers,
        }
    }

    pub fn point_clouds(&self) -> impl Iterator<Item = &PointCloudLayer> {
        self.layers.iter().filter_map(|layer| match layer {
            Layer::PointCloud(cloud) => Some(cloud),
            Layer::Measurement(_) => None,
        })
    }
}

impl Layer {
    pub fn id(&self) -> &str {
        match self {
            Layer::PointCloud(cloud) => &cloud.id,
            Layer::Measurement(measurement) => &measurement.id,
        }
    }
}

pub(crate) fn check_manifest(manifest: &ProjectManifest) -> Result<()> {
    if manifest.format != FORMAT_NAME {
        return Err(invalid(format!("format が {FORMAT_NAME} ではない")));
    }
    if manifest.version != FORMAT_VERSION {
        return Err(ProjectError::UnsupportedVersion(u64::from(
            manifest.version,
        )));
    }
    let mut ids = HashSet::new();
    let mut files = HashSet::new();
    for layer in &manifest.layers {
        if !ids.insert(layer.id()) {
            return Err(invalid(format!(
                "同じ ID のレイヤーが2つある: {}",
                layer.id()
            )));
        }
        match layer {
            Layer::PointCloud(cloud) => {
                check_layer_file(&cloud.file)?;
                if !files.insert(cloud.file.as_str()) {
                    return Err(invalid(format!(
                        "2つのレイヤーが同じ点群を指している: {}",
                        cloud.file
                    )));
                }
                check_sha256(cloud)?;
                check_finite(&[cloud.display.point_size], layer.id())?;
            }
            Layer::Measurement(measurement) => {
                check_unit_factors(measurement)?;
                check_finite(&measurement.measurement.up, layer.id())?;
                for point in &measurement.measurement.points {
                    check_finite(point, layer.id())?;
                }
            }
        }
    }
    Ok(())
}

fn check_layer_file(file: &str) -> Result<()> {
    let is_direct_child = file.strip_prefix(LAYER_DIRECTORY).is_some_and(|name| {
        !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', '\0'])
    });
    if is_direct_child && file.len() <= MAX_LAYER_FILE_BYTES {
        Ok(())
    } else {
        Err(ProjectError::InvalidLayerPath(ShortText::new(file)))
    }
}

fn check_sha256(cloud: &PointCloudLayer) -> Result<()> {
    let Some(sha256) = &cloud.sha256 else {
        return Ok(());
    };
    let is_lower_hex = sha256.len() == SHA256_HEX_CHARS
        && sha256
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if is_lower_hex {
        Ok(())
    } else {
        Err(invalid(format!(
            "sha256 が 64 桁の小文字の 16 進数ではない（レイヤー {}）",
            cloud.id
        )))
    }
}

fn check_unit_factors(layer: &MeasurementLayer) -> Result<()> {
    let Some(crs) = &layer.crs else {
        return Ok(());
    };
    let mut factors = [crs.horizontal_unit_to_meter, crs.vertical_unit_to_meter]
        .into_iter()
        .flatten();
    if factors.all(|factor| factor.is_finite() && factor > 0.0) {
        Ok(())
    } else {
        Err(invalid(format!(
            "座標系の単位の倍率が、0 より大きい有限の値でない（レイヤー {}）",
            layer.id
        )))
    }
}

fn check_finite(values: &[f64], layer_id: &str) -> Result<()> {
    if values.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(invalid(format!(
            "有限でない数値がある（レイヤー {layer_id}）"
        )))
    }
}

pub(crate) fn manifest_to_json(manifest: &ProjectManifest) -> Result<Vec<u8>> {
    serde_json::to_vec(manifest).map_err(|e| invalid(e.to_string()))
}

pub(crate) fn invalid(message: String) -> ProjectError {
    ProjectError::InvalidManifest(ShortText::new(message))
}
