mod common;

use std::io::Cursor;

use std::ops::ControlFlow;

use common::{
    central_header, cloud_layer, end_record, manifest, measurement_layer, patch, save, zip_of,
    COMPRESSED_SIZE, COMPRESSION_METHOD, GENERAL_PURPOSE_FLAGS, NAME, UNCOMPRESSED_SIZE,
};
use pcv_project::{
    read_project, write_project, Layer, MeasurementKind, PointCloudSource, ProjectError,
    MAX_CENTRAL_DIRECTORY_BYTES, MAX_ENTRIES, MAX_LAYER_FILE_BYTES, MAX_MANIFEST_BYTES,
};

const FIRST: &str = "layers/a.copc.laz";
const SECOND: &str = "layers/b.copc.laz";
const EMPTY_PROJECT: &str =
    r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[]}"#;

fn two_clouds() -> Vec<u8> {
    let (project, _) = save(
        &manifest(vec![
            cloud_layer("a"),
            cloud_layer("b"),
            measurement_layer("m", MeasurementKind::Distance, vec![[1.0, 2.0, 3.0]; 2]),
        ]),
        &[("a", &[1; 500]), ("b", &[2; 500])],
    );
    project
}

fn error_of(project: &[u8]) -> ProjectError {
    read_project(Cursor::new(project)).expect_err("the file should be refused")
}

fn error_of_manifest(json: &str) -> ProjectError {
    error_of(&zip_of(&[("project.json", json.as_bytes())]))
}

fn manifest_json_with_file(file: &str) -> String {
    let hash = "0".repeat(64);
    let file = file.replace('\\', "\\\\");
    format!(
        r#"{{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[
        {{"id":"a","kind":"pointCloud","name":"n","file":"{file}","sha256":"{hash}","pointCount":1,
        "display":{{"visible":true,"colorMode":"rgb","pointShape":"round","pointSize":4}}}}]}}"#
    )
}

#[test]
fn the_untouched_sample_is_accepted() {
    assert!(read_project(Cursor::new(two_clouds())).is_ok());
}

#[test]
fn an_unknown_version_is_refused() {
    let error = error_of_manifest(r#"{"format":"pcv-project","version":2,"shape":"new"}"#);
    assert!(
        matches!(error, ProjectError::UnsupportedVersion(2)),
        "{error}"
    );
}

#[test]
fn an_array_where_an_object_belongs_is_refused() {
    let document = r#"["pcv-project",1]"#;
    let layer = r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s",
        "layers":[["measurement"]]}"#;
    for json in [document, layer] {
        let error = error_of_manifest(json);
        assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    }
}

#[test]
fn a_zip_without_project_json_is_refused() {
    let error = error_of(&zip_of(&[(FIRST, b"points")]));
    assert!(matches!(error, ProjectError::MissingManifest), "{error}");
    let error = error_of(&zip_of(&[]));
    assert!(matches!(error, ProjectError::MissingManifest), "{error}");
}

#[test]
fn a_project_json_that_is_not_json_is_refused() {
    for json in ["not json", r#"{"format":"other","version":1}"#, "[]"] {
        let error = error_of_manifest(json);
        assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    }
}

#[test]
fn a_project_json_over_the_limit_is_refused() {
    let json = vec![b' '; MAX_MANIFEST_BYTES as usize + 1];
    let error = error_of(&zip_of(&[("project.json", &json)]));
    assert!(
        matches!(error, ProjectError::ManifestTooLarge { bytes, .. } if bytes == MAX_MANIFEST_BYTES + 1),
        "{error}"
    );
}

#[test]
fn a_file_outside_layers_is_refused() {
    for file in [
        "../a.copc.laz",
        "layers/../a.copc.laz",
        "layers/..",
        "layers/sub/a.copc.laz",
        "/layers/a.copc.laz",
        "C:/a.copc.laz",
        "layers\\a.copc.laz",
        "layers/..\\a.copc.laz",
        "layers/",
        "layers/.",
        "project.json",
    ] {
        let error = error_of_manifest(&manifest_json_with_file(file));
        assert!(
            matches!(error, ProjectError::InvalidLayerPath(_)),
            "{file}: {error}"
        );
    }
}

#[test]
fn a_name_that_only_the_writer_could_pass_is_refused_before_writing() {
    for file in ["a.copc.laz", "layers/.", "layers/a\0"] {
        let mut layer = cloud_layer("a");
        if let Layer::PointCloud(cloud) = &mut layer {
            cloud.file = file.to_string();
        }
        let error = refused_before_writing(vec![layer]);
        assert!(
            matches!(error, ProjectError::InvalidLayerPath(_)),
            "{file:?}: {error}"
        );
    }
}

#[test]
fn a_number_that_is_not_finite_is_refused_before_writing() {
    for wrong in [f64::NAN, f64::INFINITY] {
        let mut cloud = cloud_layer("a");
        if let Layer::PointCloud(cloud) = &mut cloud {
            cloud.display.point_size = wrong;
        }
        let mut up = measurement_layer("m", MeasurementKind::Distance, Vec::new());
        let point = measurement_layer("m", MeasurementKind::Distance, vec![[0.0, wrong, 0.0]]);
        if let Layer::Measurement(layer) = &mut up {
            layer.measurement.up[2] = wrong;
        }
        for (case, layer) in [("point size", cloud), ("up", up), ("point", point)] {
            let error = refused_before_writing(vec![layer]);
            assert!(
                matches!(error, ProjectError::InvalidManifest(_)),
                "{case} {wrong}: {error}"
            );
            assert!(error.to_string().contains("有限"), "{case}: {error}");
        }
    }
}

#[test]
fn another_format_or_version_is_refused_before_writing() {
    let save = |project: &pcv_project::ProjectManifest| {
        let mut output = Cursor::new(Vec::new());
        let error = write_project(&mut output, project, Vec::new(), &mut |_| {
            ControlFlow::Continue(())
        })
        .expect_err("the save should be refused");
        assert!(output.into_inner().is_empty());
        error
    };
    let mut other_format = manifest(Vec::new());
    other_format.format = "other".to_string();
    let error = save(&other_format);
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");

    let mut newer = manifest(Vec::new());
    newer.version = 2;
    let error = save(&newer);
    assert!(
        matches!(error, ProjectError::UnsupportedVersion(2)),
        "{error}"
    );
}

#[test]
fn a_missing_source_is_refused_before_any_point_cloud_is_copied() {
    let mut first: &[u8] = b"points";
    let sources = vec![PointCloudSource {
        layer_id: "a".to_string(),
        reader: &mut first,
    }];
    let mut output = Cursor::new(Vec::new());
    let layers = manifest(vec![cloud_layer("a"), cloud_layer("b")]);
    let error = write_project(&mut output, &layers, sources, &mut |_| {
        ControlFlow::Continue(())
    })
    .expect_err("the save should be refused");
    assert!(matches!(error, ProjectError::MissingSource(_)), "{error}");
    assert!(output.into_inner().is_empty());
}

#[test]
fn a_project_of_another_format_is_not_reported_as_a_newer_version() {
    let error = error_of_manifest(r#"{"format":"other","version":2}"#);
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

#[test]
fn a_version_that_is_not_an_integer_is_named_in_the_error() {
    let json = EMPTY_PROJECT.replacen(r#""version":1"#, r#""version":"1""#, 1);
    let error = error_of_manifest(&json);
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    assert!(
        error.to_string().contains("version が整数ではない"),
        "{error}"
    );
}

#[test]
fn bytes_that_are_not_utf8_are_refused() {
    let mut json = EMPTY_PROJECT.as_bytes().to_vec();
    let at = EMPTY_PROJECT.find(r#""n""#).expect("the name") + 1;
    json[at] = 0xff;
    let error = error_of(&zip_of(&[("project.json", &json)]));
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

#[test]
fn anything_after_the_document_is_refused() {
    let error = error_of_manifest(&format!("{EMPTY_PROJECT} {{}}"));
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

#[test]
fn a_file_that_is_not_in_the_zip_is_refused() {
    let error = error_of_manifest(&manifest_json_with_file(FIRST));
    assert!(
        matches!(&error, ProjectError::MissingEntry(file) if file == FIRST),
        "{error}"
    );
}

#[test]
fn a_compressed_entry_is_refused() {
    let mut project = two_clouds();
    let header = central_header(&project, FIRST);
    patch(
        &mut project,
        header + COMPRESSION_METHOD,
        &8u16.to_le_bytes(),
    );
    let error = error_of(&project);
    assert!(
        matches!(&error, ProjectError::CompressedEntry(name) if name == FIRST),
        "{error}"
    );
}

#[test]
fn an_encrypted_entry_is_refused() {
    let mut project = two_clouds();
    let header = central_header(&project, FIRST);
    patch(
        &mut project,
        header + GENERAL_PURPOSE_FLAGS,
        &1u16.to_le_bytes(),
    );
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::EncryptedEntry(_)), "{error}");
}

fn set_size(project: &mut [u8], name: &str, size: u32) {
    let header = central_header(project, name);
    patch(project, header + COMPRESSED_SIZE, &size.to_le_bytes());
    patch(project, header + UNCOMPRESSED_SIZE, &size.to_le_bytes());
}

#[test]
fn an_entry_reaching_past_the_end_of_the_file_is_refused() {
    let mut project = two_clouds();
    set_size(&mut project, SECOND, 0x7fff_ffff);
    let error = error_of(&project);
    assert!(
        matches!(&error, ProjectError::EntryOutOfRange(name) if name == SECOND),
        "{error}"
    );
}

#[test]
fn an_entry_overlapping_another_is_refused() {
    let mut project = two_clouds();
    set_size(&mut project, FIRST, 600);
    let error = error_of(&project);
    assert!(
        matches!(&error, ProjectError::OverlappingEntries { first, second }
            if first == FIRST && second == SECOND),
        "{error}"
    );
}

#[test]
fn two_entries_with_one_name_are_refused() {
    let mut project = two_clouds();
    let header = central_header(&project, SECOND);
    patch(&mut project, header + NAME, FIRST.as_bytes());
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::DuplicateEntry), "{error}");
}

#[test]
fn a_cut_off_file_is_refused() {
    let project = two_clouds();
    for length in 0..project.len() {
        let error = error_of(&project[..length]);
        assert!(
            matches!(error, ProjectError::NoEndRecord),
            "cut to {length}: {error}"
        );
    }
}

#[test]
fn a_directory_claiming_too_many_entries_is_refused_before_it_is_read() {
    let mut project = two_clouds();
    let end = end_record(&project);
    let count = (MAX_ENTRIES as u16 + 1).to_le_bytes();
    patch(&mut project, end + 8, &count);
    patch(&mut project, end + 10, &count);
    let error = error_of(&project);
    assert!(
        matches!(error, ProjectError::DirectoryTooLarge { entries, .. } if entries == MAX_ENTRIES + 1),
        "{error}"
    );
}

#[test]
fn a_directory_that_does_not_end_at_the_end_record_is_refused() {
    let mut project = two_clouds();
    let end = end_record(&project);
    patch(&mut project, end + 16, &1u32.to_le_bytes());
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn a_directory_count_that_differs_from_the_directory_is_refused() {
    let project = zip_of(&[
        ("project.json", EMPTY_PROJECT.as_bytes()),
        (FIRST, b"points"),
    ]);
    assert!(read_project(Cursor::new(&project)).is_ok());
    for count in [1u16, 3] {
        let mut changed = project.clone();
        let end = end_record(&changed);
        patch(&mut changed, end + 8, &count.to_le_bytes());
        patch(&mut changed, end + 10, &count.to_le_bytes());
        let error = error_of(&changed);
        assert!(
            matches!(error, ProjectError::InvalidZip(_)),
            "{count}: {error}"
        );
    }
}

#[test]
fn a_changed_project_json_byte_is_refused() {
    let mut project = two_clouds();
    let name = "渋谷駅周辺".as_bytes();
    let at = project.windows(name.len()).position(|w| w == name).unwrap();
    project[at] ^= 1;
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn a_changed_byte_is_refused_in_a_project_json_of_exactly_the_limit() {
    let mut json = EMPTY_PROJECT
        .replacen(r#""name":"n""#, r#""name":"nnnn""#, 1)
        .into_bytes();
    json.resize(MAX_MANIFEST_BYTES as usize, b' ');
    let project = zip_of(&[("project.json", &json)]);
    assert!(read_project(Cursor::new(&project)).is_ok());

    let mut changed = project;
    let at = changed.windows(4).position(|w| w == b"nnnn").unwrap();
    changed[at] = b'X';
    let error = error_of(&changed);
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn a_directory_over_the_byte_limit_is_refused() {
    let long_names: Vec<String> = (0..100).map(|i| format!("{i:050000}")).collect();
    let mut entries: Vec<(&str, &[u8])> = vec![("project.json", EMPTY_PROJECT.as_bytes())];
    entries.extend(long_names.iter().map(|name| (name.as_str(), &b""[..])));
    let error = error_of(&zip_of(&entries));
    assert!(
        matches!(error, ProjectError::DirectoryTooLarge { bytes, .. } if bytes > MAX_CENTRAL_DIRECTORY_BYTES),
        "{error}"
    );
}

fn cloud_json(id: &str, file: &str, sha256_field: &str) -> String {
    format!(
        r#"{{"id":"{id}","kind":"pointCloud","name":"n","file":"{file}",{sha256_field}"pointCount":1,
        "display":{{"visible":true,"colorMode":"rgb","pointShape":"round","pointSize":4}}}}"#
    )
}

fn open_with_layers(
    layers: &[String],
    file: &str,
) -> Result<pcv_project::ProjectContents, ProjectError> {
    let json = format!(
        r#"{{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[{}]}}"#,
        layers.join(",")
    );
    let project = zip_of(&[(file, b"points"), ("project.json", json.as_bytes())]);
    read_project(Cursor::new(project))
}

fn hash_field(sha256: &str) -> String {
    format!(r#""sha256":"{sha256}","#)
}

#[test]
fn a_point_cloud_without_a_sha256_is_refused() {
    for field in ["", r#""sha256":null,"#] {
        let error = open_with_layers(&[cloud_json("a", FIRST, field)], FIRST).unwrap_err();
        assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    }
}

#[test]
fn a_sha256_that_is_not_64_lower_hex_digits_is_refused() {
    let good = hash_field(&"0a".repeat(32));
    assert!(open_with_layers(&[cloud_json("a", FIRST, &good)], FIRST).is_ok());
    for sha256 in [
        "0".repeat(63),
        "0".repeat(65),
        "0A".repeat(32),
        "0g".repeat(32),
    ] {
        let layer = cloud_json("a", FIRST, &hash_field(&sha256));
        let error = open_with_layers(&[layer], FIRST).unwrap_err();
        assert!(
            matches!(error, ProjectError::InvalidManifest(_)),
            "{sha256}: {error}"
        );
    }
}

#[test]
fn two_layers_with_one_id_are_refused() {
    let measurement = r#"{"id":"m","kind":"measurement","name":"n","display":{"visible":true},
        "measurement":{"kind":"distance","up":[0,0,1],"points":[]}}"#
        .to_string();
    assert!(open_with_layers(std::slice::from_ref(&measurement), FIRST).is_ok());
    let error = open_with_layers(&[measurement.clone(), measurement], FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

#[test]
fn two_layers_pointing_at_one_file_are_refused() {
    let field = hash_field(&"0".repeat(64));
    let layers = [
        cloud_json("a", FIRST, &field),
        cloud_json("b", FIRST, &field),
    ];
    let error = open_with_layers(&layers, FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

#[test]
fn a_file_name_over_255_bytes_is_refused() {
    let longest = format!(
        "layers/{}",
        "a".repeat(MAX_LAYER_FILE_BYTES - "layers/".len())
    );
    let field = hash_field(&"0".repeat(64));
    assert_eq!(longest.len(), 255);
    assert!(open_with_layers(&[cloud_json("a", &longest, &field)], &longest).is_ok());

    let too_long = format!("{longest}a");
    let error = open_with_layers(&[cloud_json("a", &too_long, &field)], &too_long).unwrap_err();
    assert!(
        matches!(error, ProjectError::InvalidLayerPath(_)),
        "{error}"
    );
}

#[test]
fn a_stored_entry_with_two_different_sizes_is_refused() {
    let mut project = two_clouds();
    let header = central_header(&project, FIRST);
    patch(
        &mut project,
        header + UNCOMPRESSED_SIZE,
        &499u32.to_le_bytes(),
    );
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn a_measurement_without_its_visibility_is_refused() {
    for display in ["", r#""display":{},"#] {
        let layer = format!(
            r#"{{"id":"m","kind":"measurement","name":"n",{display}
            "measurement":{{"kind":"distance","up":[0,0,1],"points":[]}}}}"#
        );
        let error = open_with_layers(&[layer], FIRST).unwrap_err();
        assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    }
}

#[test]
fn an_unknown_layer_kind_is_refused() {
    let measurement = measurement_json("s", "true");
    assert!(open_with_layers(std::slice::from_ref(&measurement), FIRST).is_ok());
    let layer = measurement.replacen(r#""kind":"measurement""#, r#""kind":"section""#, 1);
    assert_ne!(layer, measurement);
    let error = open_with_layers(&[layer], FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
}

fn measurement_json_with_factor(field: &str, factor: &str) -> String {
    let layer = measurement_json("m", "true");
    let crs = format!(
        r#""crs":{{"epsg":null,"name":"n","kind":"other","{field}":{factor}}},"measurement":{{"#
    );
    let with_crs = layer.replacen(r#""measurement":{"#, &crs, 1);
    assert_ne!(with_crs, layer);
    with_crs
}

#[test]
fn a_unit_factor_that_is_not_positive_is_refused_when_reading() {
    for field in ["horizontalUnitToMeter", "verticalUnitToMeter"] {
        let positive = measurement_json_with_factor(field, "0.3048");
        assert!(open_with_layers(&[positive], FIRST).is_ok());
        for factor in ["0", "-0.3048"] {
            let layer = measurement_json_with_factor(field, factor);
            let error = open_with_layers(&[layer], FIRST).unwrap_err();
            assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
            assert!(error.to_string().contains("倍率"), "{error}");
        }
    }
}

#[test]
fn a_unit_factor_that_is_not_positive_and_finite_is_refused_before_writing() {
    let wrong_factors = [0.0, -0.3048, f64::NAN, f64::INFINITY];
    for factor in wrong_factors {
        for vertical in [false, true] {
            let mut layer = measurement_layer("m", MeasurementKind::Distance, Vec::new());
            if let Layer::Measurement(measurement) = &mut layer {
                let crs = measurement.crs.as_mut().expect("a coordinate system");
                if vertical {
                    crs.vertical_unit_to_meter = Some(factor);
                } else {
                    crs.horizontal_unit_to_meter = Some(factor);
                }
            }
            let error = refused_before_writing(vec![layer]);
            assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
            assert!(error.to_string().contains("倍率"), "{error}");
        }
    }
}

fn refused_before_writing(layers: Vec<Layer>) -> ProjectError {
    let ids: Vec<String> = layers.iter().map(|layer| layer.id().to_string()).collect();
    let mut readers: Vec<&[u8]> = vec![b"points"; ids.len()];
    let sources = ids
        .into_iter()
        .zip(&mut readers)
        .map(|(layer_id, reader)| PointCloudSource { layer_id, reader })
        .collect();
    let mut output = Cursor::new(Vec::new());
    let error = write_project(&mut output, &manifest(layers), sources, &mut |_| {
        ControlFlow::Continue(())
    })
    .expect_err("the save should be refused");
    assert!(output.into_inner().is_empty());
    error
}

#[test]
fn a_manifest_over_the_limit_is_refused_before_point_clouds_are_copied() {
    let mut layer = cloud_layer("a");
    if let Layer::PointCloud(cloud) = &mut layer {
        cloud.name = "n".repeat(MAX_MANIFEST_BYTES as usize);
    }
    let error = refused_before_writing(vec![layer]);
    assert!(
        matches!(error, ProjectError::ManifestTooLarge { .. }),
        "{error}"
    );
}

#[test]
fn more_point_clouds_than_the_entry_limit_are_refused_before_writing() {
    let layers = (0..MAX_ENTRIES)
        .map(|i| cloud_layer(&i.to_string()))
        .collect();
    let error = refused_before_writing(layers);
    assert!(
        matches!(error, ProjectError::DirectoryTooLarge { entries, .. } if entries == MAX_ENTRIES + 1),
        "{error}"
    );
}

const MAX_ERROR_TEXT_BYTES: usize = 2048;

fn assert_short(error: &ProjectError) {
    let length = error.to_string().len();
    assert!(
        length <= MAX_ERROR_TEXT_BYTES,
        "the error text is {length} bytes"
    );
}

fn measurement_json(id: &str, visible: &str) -> String {
    format!(
        r#"{{"id":"{id}","kind":"measurement","name":"n","display":{{"visible":{visible}}},
        "measurement":{{"kind":"distance","up":[0,0,1],"points":[]}}}}"#
    )
}

const ALMOST_THE_MANIFEST_LIMIT: usize = MAX_MANIFEST_BYTES as usize - 1024;

#[test]
fn a_huge_wrong_value_gives_a_short_error_that_still_says_what_was_expected() {
    let value = format!(r#""{}""#, "\u{7f}".repeat(ALMOST_THE_MANIFEST_LIMIT));
    let error = open_with_layers(&[measurement_json("m", &value)], FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidManifest(_)));
    assert_short(&error);
    assert!(error.to_string().contains("expected a boolean"), "{error}");
}

#[test]
fn a_huge_file_gives_a_short_error() {
    let file = "a".repeat(ALMOST_THE_MANIFEST_LIMIT);
    let layer = cloud_json("a", &file, &hash_field(&"0".repeat(64)));
    let error = open_with_layers(&[layer], FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidLayerPath(_)));
    assert_short(&error);
}

#[test]
fn a_huge_layer_id_gives_short_errors() {
    let id = "長".repeat(100_000);
    let twice = [measurement_json(&id, "true"), measurement_json(&id, "true")];
    assert_short(&open_with_layers(&twice, FIRST).unwrap_err());

    let layers = manifest(vec![cloud_layer(&id)]);
    let mut without_hash = layers.clone();
    let mut with_wrong_hash = layers;
    for (project, sha256) in [
        (&mut without_hash, None),
        (&mut with_wrong_hash, Some("0".repeat(64))),
    ] {
        let Some(Layer::PointCloud(cloud)) = project.layers.first_mut() else {
            panic!("a point cloud layer");
        };
        cloud.file = FIRST.to_string();
        cloud.sha256 = sha256;
    }
    let save = |project: &pcv_project::ProjectManifest, source_ids: &[&str]| {
        let mut readers: Vec<&[u8]> = vec![b"points"; source_ids.len()];
        let sources = source_ids
            .iter()
            .zip(&mut readers)
            .map(|(layer_id, reader)| PointCloudSource {
                layer_id: layer_id.to_string(),
                reader,
            })
            .collect();
        write_project(Cursor::new(Vec::new()), project, sources, &mut |_| {
            ControlFlow::Continue(())
        })
        .expect_err("the save should be refused")
    };
    let missing = save(&without_hash, &[]);
    assert!(matches!(missing, ProjectError::MissingSource(_)));
    assert_short(&missing);
    let unused = save(&without_hash, &[&id, &id]);
    assert!(matches!(unused, ProjectError::UnusedSource(_)));
    assert_short(&unused);
    let mismatch = save(&with_wrong_hash, &[&id]);
    assert!(matches!(mismatch, ProjectError::HashMismatch { .. }));
    assert_short(&mismatch);
}

fn project_with_long_entry_names() -> (Vec<u8>, String, String) {
    let first = "名".repeat(20_000);
    let second = "前".repeat(20_000);
    let entries: [(&str, &[u8]); 3] = [
        (&first, &[1; 500]),
        (&second, &[2; 500]),
        ("project.json", EMPTY_PROJECT.as_bytes()),
    ];
    let project = zip_of(&entries);
    (project, first, second)
}

#[test]
fn overlapping_entries_with_huge_names_give_a_short_error() {
    let (mut project, first, second) = project_with_long_entry_names();
    set_size(&mut project, &first, 1_000);
    set_size(&mut project, &second, 500);
    let error = error_of(&project);
    assert!(
        matches!(error, ProjectError::OverlappingEntries { .. }),
        "{error}"
    );
    assert_short(&error);
}

#[test]
fn an_entry_with_a_huge_name_outside_the_file_gives_a_short_error() {
    let (mut project, first, _) = project_with_long_entry_names();
    set_size(&mut project, &first, 100_000);
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::EntryOutOfRange(_)), "{error}");
    assert_short(&error);
}

#[test]
fn a_compressed_entry_with_a_huge_name_gives_a_short_error() {
    let (mut project, first, _) = project_with_long_entry_names();
    let header = central_header(&project, &first);
    patch(
        &mut project,
        header + COMPRESSION_METHOD,
        &8u16.to_le_bytes(),
    );
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::CompressedEntry(_)));
    assert_short(&error);
}

#[test]
fn a_known_field_given_twice_is_refused() {
    let layer = measurement_json("m", "true");
    let layer_id_twice = layer.replacen(r#""id":"m""#, r#""id":"m","id":"m""#, 1);
    let error = open_with_layers(&[layer_id_twice], FIRST).unwrap_err();
    assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    for extra in [r#""id":"q","#, r#""layers":[],"#] {
        let json = EMPTY_PROJECT.replacen('{', &format!("{{{extra}"), 1);
        let error = error_of_manifest(&json);
        assert!(matches!(error, ProjectError::InvalidManifest(_)), "{error}");
    }
}

#[test]
fn no_single_damaged_byte_causes_a_panic() {
    let project = two_clouds();
    for at in 0..project.len() {
        for value in [0x00, 0x01, 0x7f, 0x80, 0xff] {
            let mut damaged = project.clone();
            damaged[at] = value;
            let _ = read_project(Cursor::new(damaged));
        }
    }
}
