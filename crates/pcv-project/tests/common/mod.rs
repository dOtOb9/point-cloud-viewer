#![allow(dead_code)]

use std::io::{Cursor, Write};
use std::ops::ControlFlow;
use std::path::{Path, PathBuf};

use copc_writer::{
    write_source, CopcPointFields, CopcPointSource, CopcWriteMetadata, CopcWriterParams,
};
use pcv_project::{
    write_project, CreatedFrom, Display, Layer, LayerCrs, Measurement, MeasurementCrs,
    MeasurementDisplay, MeasurementKind, MeasurementLayer, PointCloudLayer, PointCloudSource,
    ProjectManifest,
};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

struct Source(Vec<CopcPointFields>);

impl CopcPointSource for Source {
    fn len(&self) -> usize {
        self.0.len()
    }
    fn xyz(&self, i: usize) -> copc_core::Result<(f64, f64, f64)> {
        Ok((self.0[i].x, self.0[i].y, self.0[i].z))
    }
    fn fields_into(&self, i: usize, out: &mut CopcPointFields) -> copc_core::Result<()> {
        out.clone_from(&self.0[i]);
        Ok(())
    }
}

fn field(x: f64, y: f64, z: f64, unique_id: f64) -> CopcPointFields {
    CopcPointFields {
        x,
        y,
        z,
        intensity: (unique_id as u32 % 1000) as u16,
        return_number: 1,
        number_of_returns: 1,
        synthetic: 0,
        key_point: 0,
        withheld: 0,
        overlap: 0,
        scan_channel: 0,
        scan_direction_flag: 0,
        edge_of_flight_line: 0,
        classification: 2,
        user_data: 0,
        scan_angle: 0.0,
        point_source_id: 1,
        gps_time: unique_id,
        red: 0,
        green: 0,
        blue: 0,
        extra_bytes: Vec::new(),
    }
}

pub fn write_copc(dir: &Path, file_name: &str, side: u32, origin: f64) -> PathBuf {
    let mut points = Vec::new();
    for i in 0..side {
        for j in 0..side {
            let height = f64::from((i * 7 + j * 3) % 11);
            points.push(field(
                origin + f64::from(i),
                origin + f64::from(j),
                height,
                f64::from(i * side + j),
            ));
        }
    }
    let bounds = points.iter().fold(
        copc_core::Bounds::point(points[0].x, points[0].y, points[0].z),
        |mut b, p| {
            b.extend(p.x, p.y, p.z);
            b
        },
    );
    let path = dir.join(file_name);
    write_source(
        &path,
        &Source(points),
        false,
        bounds,
        &CopcWriterParams::new(200),
        &CopcWriteMetadata::default(),
    )
    .expect("write copc");
    path
}

pub fn cloud_layer(id: &str) -> Layer {
    Layer::PointCloud(PointCloudLayer {
        id: id.to_string(),
        name: format!("点群 {id}"),
        file: format!("layers/{id}.copc.laz"),
        sha256: None,
        point_count: 123,
        crs: Some(LayerCrs {
            epsg: Some(6677),
            name: Some("JGD2011 / Japan Plane Rectangular CS IX".to_string()),
        }),
        assigned_crs: Some(6677),
        created_from: None,
        display: Display {
            visible: true,
            color_mode: "rgb".to_string(),
            point_shape: "round".to_string(),
            point_size: 4.0,
        },
    })
}

pub fn measurement_layer(id: &str, kind: MeasurementKind, points: Vec<[f64; 3]>) -> Layer {
    Layer::Measurement(MeasurementLayer {
        id: id.to_string(),
        name: format!("計測 {id}"),
        created_from: Some(CreatedFrom {
            operation: "measure".to_string(),
            layer_ids: vec!["a".to_string()],
        }),
        display: MeasurementDisplay { visible: true },
        crs: Some(plane_rectangular_crs()),
        measurement: Measurement {
            kind,
            up: [0.0, 0.0, 1.0],
            points,
        },
    })
}

pub fn plane_rectangular_crs() -> MeasurementCrs {
    MeasurementCrs {
        epsg: Some(6677),
        name: "JGD2011 / Japan Plane Rectangular CS IX".to_string(),
        kind: "plane-rectangular".to_string(),
        horizontal_unit_to_meter: Some(1.0),
        vertical_unit_to_meter: Some(1.0),
    }
}

pub fn manifest(layers: Vec<Layer>) -> ProjectManifest {
    ProjectManifest::new(
        "project-id".to_string(),
        "渋谷駅周辺".to_string(),
        "2026-12-28T10:00:00+09:00".to_string(),
        layers,
    )
}

pub fn save(manifest: &ProjectManifest, clouds: &[(&str, &[u8])]) -> (Vec<u8>, ProjectManifest) {
    let mut readers: Vec<(String, &[u8])> = clouds
        .iter()
        .map(|(id, bytes)| (id.to_string(), *bytes))
        .collect();
    let sources = readers
        .iter_mut()
        .map(|(id, reader)| PointCloudSource {
            layer_id: id.clone(),
            reader,
        })
        .collect();
    let mut output = Cursor::new(Vec::new());
    let written = write_project(&mut output, manifest, sources, &mut |_| {
        ControlFlow::Continue(())
    })
    .expect("write project");
    (output.into_inner(), written)
}

pub fn zip_of(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(*name, options).expect("start entry");
        zip.write_all(bytes).expect("write entry");
    }
    zip.finish().expect("finish zip").into_inner()
}

pub const GENERAL_PURPOSE_FLAGS: usize = 8;
pub const COMPRESSION_METHOD: usize = 10;
pub const COMPRESSED_SIZE: usize = 20;
pub const UNCOMPRESSED_SIZE: usize = 24;
pub const NAME: usize = 46;

pub fn end_record(zip: &[u8]) -> usize {
    zip.len() - 22
}

pub fn central_header(zip: &[u8], name: &str) -> usize {
    let end = end_record(zip);
    let mut position = u32::from_le_bytes(zip[end + 16..end + 20].try_into().unwrap()) as usize;
    while position < end {
        let length_at = |at: usize| {
            usize::from(u16::from_le_bytes(
                zip[position + at..position + at + 2].try_into().unwrap(),
            ))
        };
        let (name_length, extra_length, comment_length) =
            (length_at(28), length_at(30), length_at(32));
        if &zip[position + NAME..position + NAME + name_length] == name.as_bytes() {
            return position;
        }
        position += NAME + name_length + extra_length + comment_length;
    }
    panic!("no central header for {name}");
}

pub fn patch(zip: &mut [u8], at: usize, bytes: &[u8]) {
    zip[at..at + bytes.len()].copy_from_slice(bytes);
}
