mod common;

use std::cell::RefCell;
use std::fs::File;
use std::io::{BufReader, Cursor, Read, Seek, SeekFrom};
use std::ops::{ControlFlow, Range};
use std::rc::Rc;

use common::{cloud_layer, manifest, measurement_layer, save, write_copc, zip_of};
use pcv_core::CopcFile;
use pcv_project::{
    read_project, write_project, Layer, MeasurementCrs, MeasurementKind, PointCloudSource,
    ProjectError, RangeReader, UnknownFields, COPY_BUFFER_BYTES, MAX_MANIFEST_BYTES,
    MAX_UNKNOWN_FIELD_NAMES, MAX_UNKNOWN_FIELD_NAME_BYTES,
};
use sha2::{Digest, Sha256};

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn read_range(project: &[u8], offset: u64, length: u64) -> Vec<u8> {
    let mut reader = RangeReader::new(Cursor::new(project), offset, length).unwrap();
    let mut bytes = Vec::new();
    reader.read_to_end(&mut bytes).unwrap();
    bytes
}

#[test]
fn two_point_clouds_and_three_measurements_come_back_unchanged() {
    let dir = tempfile::tempdir().unwrap();
    let first = std::fs::read(write_copc(dir.path(), "a.copc.laz", 40, 0.0)).unwrap();
    let second = std::fs::read(write_copc(dir.path(), "b.copc.laz", 25, 5000.0)).unwrap();
    let awkward = [-12000.500000000002, -37800.2, 0.1 + 0.2];
    let mut original = manifest(vec![
        cloud_layer("a"),
        measurement_layer(
            "d",
            MeasurementKind::Distance,
            vec![awkward, [1.0, 2.0, 3.0]],
        ),
        cloud_layer("b"),
        measurement_layer(
            "h",
            MeasurementKind::Height,
            vec![awkward, [1e-300, 2.5, 1e300]],
        ),
        measurement_layer(
            "s",
            MeasurementKind::Area,
            vec![awkward, [1.0, 0.0, 0.0], [0.0, 1.0 / 3.0, 0.0]],
        ),
    ]);

    let Some(Layer::Measurement(hidden)) = original.layers.get_mut(3) else {
        panic!("the fourth layer is a measurement");
    };
    hidden.display.visible = false;

    let (project, written) = save(&original, &[("b", &second), ("a", &first)]);
    let contents = read_project(Cursor::new(&project)).unwrap();

    let mut expected = original.clone();
    let hashes = [("a", sha256_hex(&first)), ("b", sha256_hex(&second))];
    for layer in &mut expected.layers {
        if let Layer::PointCloud(cloud) = layer {
            let (_, hash) = hashes.iter().find(|(id, _)| *id == cloud.id).unwrap();
            cloud.sha256 = Some(hash.clone());
        }
    }
    assert_eq!(written, expected);
    assert_eq!(contents.manifest, expected);
    assert!(contents.unknown_fields.is_empty());

    let ids: Vec<&str> = contents
        .point_clouds
        .iter()
        .map(|c| c.layer_id.as_str())
        .collect();
    assert_eq!(ids, ["a", "b"]);
    for (range, source) in contents.point_clouds.iter().zip([&first, &second]) {
        assert_eq!(&read_range(&project, range.offset, range.length), source);
    }
}

#[test]
fn a_point_cloud_inside_a_project_opens_like_the_standalone_copc() {
    let dir = tempfile::tempdir().unwrap();
    let first = write_copc(dir.path(), "a.copc.laz", 60, 0.0);
    let second = write_copc(dir.path(), "b.copc.laz", 50, 900.0);
    let (first_bytes, second_bytes) = (
        std::fs::read(&first).unwrap(),
        std::fs::read(&second).unwrap(),
    );
    let (project, _) = save(
        &manifest(vec![cloud_layer("a"), cloud_layer("b")]),
        &[("a", &first_bytes), ("b", &second_bytes)],
    );
    let project_path = dir.path().join("sample.pcvproj");
    std::fs::write(&project_path, &project).unwrap();
    let contents = read_project(File::open(&project_path).unwrap()).unwrap();

    for (range, standalone_path) in contents.point_clouds.iter().zip([&first, &second]) {
        let file = File::open(&project_path).unwrap();
        let reader = RangeReader::new(file, range.offset, range.length).unwrap();
        let mut inside = CopcFile::from_reader(BufReader::new(reader)).unwrap();
        let mut standalone = CopcFile::open(standalone_path).unwrap();

        assert_eq!(inside.info(), standalone.info());
        let nodes: Vec<_> = standalone.hierarchy().nodes().copied().collect();
        assert!(nodes.len() > 1);
        assert_eq!(
            inside.hierarchy().nodes().copied().collect::<Vec<_>>(),
            nodes
        );
        for node in nodes {
            assert_eq!(
                inside.read_node_points(node.key).unwrap(),
                standalone.read_node_points(node.key).unwrap()
            );
        }
    }
}

#[test]
fn range_reader_stays_inside_its_range() {
    let data: Vec<u8> = (0..100).collect();
    let mut reader = RangeReader::new(Cursor::new(data), 10, 20).unwrap();

    let mut all = Vec::new();
    reader.read_to_end(&mut all).unwrap();
    assert_eq!(all, (10..30).collect::<Vec<u8>>());

    assert!(reader.seek(SeekFrom::Start(0)).is_ok());
    assert!(reader.seek(SeekFrom::Current(-1)).is_err());
    assert!(reader.seek(SeekFrom::End(-21)).is_err());
    assert_eq!(reader.stream_position().unwrap(), 0);

    assert_eq!(reader.seek(SeekFrom::End(-2)).unwrap(), 18);
    let mut tail = [0; 8];
    assert_eq!(reader.read(&mut tail).unwrap(), 2);
    assert_eq!(&tail[..2], [28, 29]);
    assert_eq!(reader.read(&mut tail).unwrap(), 0);

    assert_eq!(reader.seek(SeekFrom::End(5)).unwrap(), 25);
    assert_eq!(reader.read(&mut tail).unwrap(), 0);
    assert_eq!(reader.seek(SeekFrom::Start(u64::MAX)).unwrap(), u64::MAX);
    assert_eq!(reader.read(&mut tail).unwrap(), 0);
    assert!(reader.seek(SeekFrom::Current(1)).is_err());

    assert!(RangeReader::new(Cursor::new(Vec::<u8>::new()), u64::MAX, 1).is_err());
}

struct LargestRead<R> {
    inner: R,
    largest: usize,
}

impl<R: Read> Read for LargestRead<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        self.largest = self.largest.max(buffer.len());
        self.inner.read(buffer)
    }
}

fn largest_read_while_saving(cloud_bytes: u64) -> usize {
    let mut source = LargestRead {
        inner: std::io::repeat(7).take(cloud_bytes),
        largest: 0,
    };
    let mut output = Cursor::new(Vec::new());
    write_project(
        &mut output,
        &manifest(vec![cloud_layer("a")]),
        vec![PointCloudSource {
            layer_id: "a".to_string(),
            reader: &mut source,
        }],
        &mut |_| ControlFlow::Continue(()),
    )
    .unwrap();
    source.largest
}

#[test]
fn the_largest_read_does_not_grow_with_a_ten_times_larger_point_cloud() {
    let small = largest_read_while_saving(3 * 1024 * 1024);
    let large = largest_read_while_saving(30 * 1024 * 1024);
    assert_eq!(small, large);
    assert_eq!(large, COPY_BUFFER_BYTES);
    assert!(large <= 1024 * 1024);
}

struct RecordingReader {
    inner: Cursor<Vec<u8>>,
    reads: Rc<RefCell<Vec<Range<u64>>>>,
}

impl Read for RecordingReader {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let start = self.inner.position();
        let read = self.inner.read(buffer)?;
        self.reads.borrow_mut().push(start..start + read as u64);
        Ok(read)
    }
}

impl Seek for RecordingReader {
    fn seek(&mut self, target: SeekFrom) -> std::io::Result<u64> {
        self.inner.seek(target)
    }
}

fn assert_reading_skips_point_cloud_bytes(ids: &[&str]) {
    let cloud = vec![7; 100_000];
    let clouds: Vec<(&str, &[u8])> = ids.iter().map(|id| (*id, cloud.as_slice())).collect();
    let layers = ids.iter().map(|id| cloud_layer(id)).collect();
    let (project, _) = save(&manifest(layers), &clouds);
    let reads = Rc::new(RefCell::new(Vec::new()));
    let contents = read_project(RecordingReader {
        inner: Cursor::new(project),
        reads: Rc::clone(&reads),
    })
    .unwrap();

    assert!(!reads.borrow().is_empty());
    assert_eq!(contents.point_clouds.len(), ids.len());
    for cloud in &contents.point_clouds {
        let data = cloud.offset..cloud.offset + cloud.length;
        for read in reads.borrow().iter() {
            assert!(
                read.end <= data.start || read.start >= data.end,
                "read {read:?} touches point cloud bytes {data:?}"
            );
        }
    }
}

#[test]
fn reading_a_project_does_not_read_point_cloud_bytes() {
    assert_reading_skips_point_cloud_bytes(&["a", "b"]);
}

#[test]
fn reading_a_project_with_a_short_manifest_does_not_read_point_cloud_bytes() {
    assert_reading_skips_point_cloud_bytes(&["a"]);
}

#[test]
fn a_hash_that_differs_from_the_copied_bytes_stops_the_save() {
    let mut layer = cloud_layer("a");
    if let Layer::PointCloud(cloud) = &mut layer {
        cloud.sha256 = Some(sha256_hex(b"what was saved last time"));
    }
    let mut source: &[u8] = b"damaged since then";
    let error = write_project(
        Cursor::new(Vec::new()),
        &manifest(vec![layer]),
        vec![PointCloudSource {
            layer_id: "a".to_string(),
            reader: &mut source,
        }],
        &mut |_| ControlFlow::Continue(()),
    )
    .unwrap_err();
    assert!(
        matches!(&error, ProjectError::HashMismatch { layer_id, actual, .. }
            if layer_id == "a" && *actual == sha256_hex(b"damaged since then")),
        "{error}"
    );
}

#[test]
fn a_matching_hash_is_kept() {
    let cloud = b"unchanged".to_vec();
    let (_, written) = save(&manifest(vec![cloud_layer("a")]), &[("a", &cloud)]);
    let (_, again) = save(&written, &[("a", &cloud)]);
    assert_eq!(again, written);
}

#[test]
fn progress_counts_bytes_across_point_clouds_and_cancel_stops_the_save() {
    let cloud = vec![1; COPY_BUFFER_BYTES + 10];
    let layers = manifest(vec![cloud_layer("a"), cloud_layer("b")]);
    let run = |stop_after: usize| {
        let (mut first, mut second): (&[u8], &[u8]) = (&cloud, &cloud);
        let mut reported = Vec::new();
        let result = write_project(
            Cursor::new(Vec::new()),
            &layers,
            vec![
                PointCloudSource {
                    layer_id: "a".to_string(),
                    reader: &mut first,
                },
                PointCloudSource {
                    layer_id: "b".to_string(),
                    reader: &mut second,
                },
            ],
            &mut |copied| {
                reported.push(copied);
                if reported.len() == stop_after {
                    ControlFlow::Break(())
                } else {
                    ControlFlow::Continue(())
                }
            },
        );
        (result, reported)
    };
    let buffer = COPY_BUFFER_BYTES as u64;

    let (finished, reported) = run(usize::MAX);
    assert!(finished.is_ok());
    assert_eq!(
        reported,
        [buffer, buffer + 10, 2 * buffer + 10, 2 * buffer + 20]
    );

    let (cancelled, reported) = run(2);
    assert!(matches!(cancelled, Err(ProjectError::Cancelled)));
    assert_eq!(reported.len(), 2);
}

#[test]
fn sources_must_match_the_point_cloud_layers() {
    let layers = manifest(vec![cloud_layer("a")]);
    let none = write_project(Cursor::new(Vec::new()), &layers, Vec::new(), &mut |_| {
        ControlFlow::Continue(())
    });
    assert!(matches!(none, Err(ProjectError::MissingSource(id)) if id == "a"));

    let (mut first, mut second): (&[u8], &[u8]) = (b"1", b"2");
    let extra = write_project(
        Cursor::new(Vec::new()),
        &layers,
        vec![
            PointCloudSource {
                layer_id: "a".to_string(),
                reader: &mut first,
            },
            PointCloudSource {
                layer_id: "a".to_string(),
                reader: &mut second,
            },
        ],
        &mut |_| ControlFlow::Continue(()),
    );
    assert!(matches!(extra, Err(ProjectError::UnusedSource(id)) if id == "a"));
}

#[test]
fn a_manifest_that_could_not_be_read_back_is_not_written() {
    let refuse = |layer: Layer| {
        let mut output = Cursor::new(Vec::new());
        let error = write_project(&mut output, &manifest(vec![layer]), Vec::new(), &mut |_| {
            ControlFlow::Continue(())
        })
        .unwrap_err();
        assert!(output.into_inner().is_empty());
        error
    };
    let not_finite = refuse(measurement_layer(
        "m",
        MeasurementKind::Distance,
        vec![[f64::NAN, 0.0, 0.0]],
    ));
    assert!(matches!(not_finite, ProjectError::InvalidManifest(_)));

    let mut outside = cloud_layer("a");
    if let Layer::PointCloud(cloud) = &mut outside {
        cloud.file = "../a.copc.laz".to_string();
    }
    assert!(matches!(refuse(outside), ProjectError::InvalidLayerPath(_)));
}

#[test]
fn measurements_keep_their_units_without_the_point_cloud_they_came_from() {
    let survey_foot = 1200.0 / 3937.0;
    let points = vec![[0.0, 0.0, 0.0], [1000.0, 0.0, 0.0]];
    let mut feet = measurement_layer("feet", MeasurementKind::Distance, points.clone());
    let mut unknown = measurement_layer("unknown", MeasurementKind::Distance, points);
    if let Layer::Measurement(layer) = &mut feet {
        layer.crs = Some(MeasurementCrs {
            epsg: None,
            name: "NAD83 / California zone 3 (ftUS)".to_string(),
            kind: "other".to_string(),
            horizontal_unit_to_meter: Some(survey_foot),
            vertical_unit_to_meter: None,
        });
    }
    if let Layer::Measurement(layer) = &mut unknown {
        layer.crs = None;
    }
    let original = manifest(vec![feet, unknown]);

    let (project, _) = save(&original, &[]);
    let contents = read_project(Cursor::new(&project)).unwrap();

    assert_eq!(contents.manifest, original);
    assert!(contents.unknown_fields.names.is_empty());
    let Some(Layer::Measurement(read)) = contents.manifest.layers.first() else {
        panic!("the first layer is a measurement");
    };
    let factor = read
        .crs
        .as_ref()
        .and_then(|crs| crs.horizontal_unit_to_meter);
    assert_eq!(factor.map(f64::to_bits), Some(survey_foot.to_bits()));
}

fn long_coordinate(i: usize) -> [f64; 3] {
    let step = i as f64 / 7.0;
    [
        -12000.123456789 - step,
        -37800.987654321 - step,
        35.000001 + step,
    ]
}

fn manifest_bytes(project: &[u8]) -> u64 {
    let mut archive = zip::ZipArchive::new(Cursor::new(project)).unwrap();
    let size = archive.by_name("project.json").unwrap().size();
    size
}

#[test]
fn a_project_with_100000_measurement_points_fits_under_the_manifest_limit() {
    let one_polygon = manifest(vec![measurement_layer(
        "3f2b8c1e-9d4a-4e7b-a1c2-000000000000",
        MeasurementKind::Area,
        (0..100_000).map(long_coordinate).collect(),
    )]);
    let many_distances = manifest(
        (0..50_000)
            .map(|i| {
                measurement_layer(
                    &format!("3f2b8c1e-9d4a-4e7b-a1c2-{i:012}"),
                    MeasurementKind::Distance,
                    vec![long_coordinate(2 * i), long_coordinate(2 * i + 1)],
                )
            })
            .collect(),
    );
    for (shape, project_manifest) in [
        ("one polygon", one_polygon),
        ("50000 distances", many_distances),
    ] {
        let (project, _) = save(&project_manifest, &[]);
        let bytes = manifest_bytes(&project);
        println!("{shape}: project.json is {bytes} bytes");
        assert!(bytes <= MAX_MANIFEST_BYTES);
        let contents = read_project(Cursor::new(&project)).unwrap();
        assert_eq!(contents.manifest, project_manifest);
    }
}

#[test]
fn unknown_fields_of_the_same_version_are_reported() {
    let json = r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","tags":[1],
        "layers":[{"id":"m","kind":"measurement","name":"n","color":"red",
        "display":{"visible":false,"pointSize":1},"measurement":{"kind":"distance","up":[0,0,1],"points":[],"label":null}}]}"#;
    let project = zip_of(&[("project.json", json.as_bytes())]);
    let contents = read_project(Cursor::new(project)).unwrap();
    assert_eq!(contents.unknown_fields.omitted, 0);
    let mut unknown = contents.unknown_fields.names;
    unknown.sort();
    assert_eq!(
        unknown,
        [
            "layers[0].color",
            "layers[0].display.pointSize",
            "layers[0].measurement.label",
            "tags"
        ]
    );
}

#[test]
fn unknown_fields_inside_point_cloud_objects_are_reported() {
    let hash = "0".repeat(64);
    let json = format!(
        r#"{{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","kind":"x",
        "layers":[{{"id":"a","kind":"pointCloud","name":"n","file":"layers/a","sha256":"{hash}",
        "pointCount":1,"crs":{{"epsg":1,"wkt":""}},"createdFrom":{{"operation":"o","layerIds":[],"at":1}},
        "display":{{"visible":true,"colorMode":"rgb","pointShape":"round","pointSize":4,"kind":1}}}}]}}"#
    );
    let project = zip_of(&[("layers/a", b"points"), ("project.json", json.as_bytes())]);
    let mut unknown = read_project(Cursor::new(project))
        .unwrap()
        .unknown_fields
        .names;
    unknown.sort();
    assert_eq!(
        unknown,
        [
            "kind",
            "layers[0].createdFrom.at",
            "layers[0].crs.wkt",
            "layers[0].display.kind",
        ]
    );
}

fn unknown_fields_of(keys: &[String]) -> UnknownFields {
    let extra: String = keys.iter().map(|key| format!(r#","{key}":0"#)).collect();
    let json = format!(
        r#"{{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[]{extra}}}"#
    );
    let project = zip_of(&[("project.json", json.as_bytes())]);
    read_project(Cursor::new(project)).unwrap().unknown_fields
}

#[test]
fn only_so_many_unknown_field_names_are_kept_and_the_rest_are_counted() {
    let keys: Vec<String> = (0..MAX_UNKNOWN_FIELD_NAMES + 7)
        .map(|i| format!("x{i}"))
        .collect();
    let unknown = unknown_fields_of(&keys);
    assert_eq!(unknown.names.len(), MAX_UNKNOWN_FIELD_NAMES);
    assert_eq!(unknown.omitted, 7);

    let long = "y".repeat(MAX_UNKNOWN_FIELD_NAME_BYTES);
    let unknown = unknown_fields_of(&[long.clone(), "z".to_string()]);
    assert_eq!(unknown.names, std::slice::from_ref(&long));
    assert_eq!(unknown.omitted, 1);

    let unknown = unknown_fields_of(&[format!("{long}y")]);
    assert!(unknown.names.is_empty());
    assert_eq!(unknown.omitted, 1);
    assert!(!unknown.is_empty());
}
