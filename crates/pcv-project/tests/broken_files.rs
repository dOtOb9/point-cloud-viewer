mod common;

use std::io::Cursor;

use common::{
    central_header, cloud_layer, end_record, manifest, measurement_layer, patch, save, zip_of,
    COMPRESSED_SIZE, COMPRESSION_METHOD, GENERAL_PURPOSE_FLAGS, NAME, UNCOMPRESSED_SIZE,
};
use pcv_project::{read_project, MeasurementKind, ProjectError, MAX_ENTRIES, MAX_MANIFEST_BYTES};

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
