use serde::Deserialize;
use serde_ignored::Path;
use serde_json::value::RawValue;

use crate::error::{ProjectError, Result};
use crate::manifest::{
    check_manifest, invalid, Layer, ProjectManifest, FORMAT_NAME, FORMAT_VERSION,
};

pub const MAX_UNKNOWN_FIELD_NAMES: usize = 100;
pub const MAX_UNKNOWN_FIELD_NAME_BYTES: usize = 16 * 1024;

const LAYER_KIND_KEY: &str = "kind";

#[derive(Debug, Clone, Default, PartialEq)]
pub struct UnknownFields {
    pub names: Vec<String>,
    pub omitted: u64,
}

impl UnknownFields {
    pub fn is_empty(&self) -> bool {
        self.names.is_empty() && self.omitted == 0
    }

    fn record(&mut self, name: String) {
        let fits = self.omitted == 0
            && self.names.len() < MAX_UNKNOWN_FIELD_NAMES
            && self.names.iter().map(String::len).sum::<usize>() + name.len()
                <= MAX_UNKNOWN_FIELD_NAME_BYTES;
        if fits {
            self.names.push(name);
        } else {
            self.omitted += 1;
        }
    }
}

#[derive(Deserialize)]
struct Header<'a> {
    #[serde(borrow)]
    format: Option<&'a RawValue>,
    #[serde(borrow)]
    version: Option<&'a RawValue>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Document<'a> {
    format: String,
    version: u32,
    id: String,
    name: String,
    saved_at: String,
    #[serde(borrow)]
    layers: Vec<&'a RawValue>,
}

#[derive(Deserialize)]
struct Tag {
    kind: String,
}

pub(crate) fn parse_manifest(bytes: &[u8]) -> Result<(ProjectManifest, UnknownFields)> {
    let json = std::str::from_utf8(bytes).map_err(|e| invalid(e.to_string()))?;
    check_is_object(json)?;
    check_format_and_version(json)?;

    let mut unknown = UnknownFields::default();
    let document: Document = read_object(json, "", None, &mut unknown)?;
    let mut layers = Vec::new();
    for (index, layer) in document.layers.iter().enumerate() {
        let location = format!("layers[{index}]");
        layers.push(read_layer(layer.get(), &location, &mut unknown)?);
    }
    let manifest = ProjectManifest {
        format: document.format,
        version: document.version,
        id: document.id,
        name: document.name,
        saved_at: document.saved_at,
        layers,
    };

    check_manifest(&manifest)?;
    if let Some(cloud) = manifest.point_clouds().find(|c| c.sha256.is_none()) {
        return Err(invalid(format!("sha256 がない（レイヤー {}）", cloud.id)));
    }
    Ok((manifest, unknown))
}

fn check_is_object(json: &str) -> Result<()> {
    if json.trim_start().starts_with('{') {
        Ok(())
    } else {
        Err(invalid("オブジェクトでない値がある".to_string()))
    }
}

fn check_format_and_version(json: &str) -> Result<()> {
    let header: Header = serde_json::from_str(json).map_err(|e| invalid(e.to_string()))?;
    let format = header
        .format
        .and_then(|raw| serde_json::from_str::<String>(raw.get()).ok());
    if format.as_deref() != Some(FORMAT_NAME) {
        return Err(invalid(format!("format が {FORMAT_NAME} ではない")));
    }
    let version = header
        .version
        .and_then(|raw| serde_json::from_str::<u64>(raw.get()).ok());
    match version {
        Some(version) if version == u64::from(FORMAT_VERSION) => Ok(()),
        Some(version) => Err(ProjectError::UnsupportedVersion(version)),
        None => Err(invalid("version が整数ではない".to_string())),
    }
}

fn read_layer(json: &str, location: &str, unknown: &mut UnknownFields) -> Result<Layer> {
    check_is_object(json)?;
    let tag: Tag = serde_json::from_str(json).map_err(|e| invalid(e.to_string()))?;
    let consumed = Some(LAYER_KIND_KEY);
    match tag.kind.as_str() {
        "pointCloud" => read_object(json, location, consumed, unknown).map(Layer::PointCloud),
        "measurement" => read_object(json, location, consumed, unknown).map(Layer::Measurement),
        _ => Err(invalid(format!(
            "知らない種類のレイヤーがある（{location}）"
        ))),
    }
}

fn read_object<'a, T: Deserialize<'a>>(
    json: &'a str,
    location: &str,
    consumed_key: Option<&str>,
    unknown: &mut UnknownFields,
) -> Result<T> {
    let mut deserializer = serde_json::Deserializer::from_str(json);
    let value = serde_ignored::deserialize(&mut deserializer, |path| {
        let name = dotted_name(&path);
        if consumed_key != Some(name.as_str()) {
            unknown.record(join(location, &name));
        }
    })
    .map_err(|e| invalid(e.to_string()))?;
    deserializer.end().map_err(|e| invalid(e.to_string()))?;
    Ok(value)
}

fn dotted_name(path: &Path) -> String {
    match path {
        Path::Root => String::new(),
        Path::Seq { parent, index } => format!("{}[{index}]", dotted_name(parent)),
        Path::Map { parent, key } => join(&dotted_name(parent), key),
        Path::Some { parent }
        | Path::NewtypeStruct { parent }
        | Path::NewtypeVariant { parent } => dotted_name(parent),
    }
}

fn join(parent: &str, child: &str) -> String {
    if parent.is_empty() {
        child.to_string()
    } else {
        format!("{parent}.{child}")
    }
}
