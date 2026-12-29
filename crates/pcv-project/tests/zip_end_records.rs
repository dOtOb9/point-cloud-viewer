mod common;

use std::io::Cursor;

use common::{central_header, end_record, patch, zip_of};
use pcv_project::{read_project, ProjectError, MAX_ENTRIES};

const FIRST: &str = "layers/a.copc.laz";
const EMPTY_PROJECT: &str =
    r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[]}"#;

const COMMENT_LENGTH: usize = 20;
const DISK: usize = 4;
const DIRECTORY_DISK: usize = 6;
const ENTRIES_ON_DISK: usize = 8;
const ENTRIES: usize = 10;
const DIRECTORY_BYTES: usize = 12;
const DIRECTORY_OFFSET: usize = 16;

const ZIP64_RECORD_BYTES: usize = 56;
const ZIP64_LOCATOR_BYTES: usize = 20;

const SPLIT: &str = "分割された ZIP";
const LOCATOR: &str = "ZIP64 の位置の記録";
const RECORD: &str = "ZIP64 の終わりの記録が壊れている";
const INCONSISTENT: &str = "目次の位置・大きさ・件数が食い違っている";

fn small_project() -> Vec<u8> {
    zip_of(&[
        ("project.json", EMPTY_PROJECT.as_bytes()),
        (FIRST, b"points"),
    ])
}

struct Saturated {
    entries: bool,
    bytes: bool,
    offset: bool,
}

const ALL_SATURATED: Saturated = Saturated {
    entries: true,
    bytes: true,
    offset: true,
};

struct Zip64 {
    bytes: Vec<u8>,
    record: usize,
    locator: usize,
}

fn as_zip64(project: &[u8], saturated: Saturated) -> Zip64 {
    let end = end_record(project);
    let u16_at = |at: usize| u16::from_le_bytes(project[at..at + 2].try_into().unwrap());
    let u32_at = |at: usize| u32::from_le_bytes(project[at..at + 4].try_into().unwrap());
    let entries = u64::from(u16_at(end + ENTRIES));
    let directory_bytes = u64::from(u32_at(end + DIRECTORY_BYTES));
    let directory_offset = u64::from(u32_at(end + DIRECTORY_OFFSET));

    let mut bytes = project[..end].to_vec();
    let record = bytes.len();
    bytes.extend(0x0606_4b50u32.to_le_bytes());
    bytes.extend(44u64.to_le_bytes());
    bytes.extend(45u16.to_le_bytes());
    bytes.extend(45u16.to_le_bytes());
    bytes.extend(0u32.to_le_bytes());
    bytes.extend(0u32.to_le_bytes());
    for value in [entries, entries, directory_bytes, directory_offset] {
        bytes.extend(value.to_le_bytes());
    }
    let locator = bytes.len();
    bytes.extend(0x0706_4b50u32.to_le_bytes());
    bytes.extend(0u32.to_le_bytes());
    bytes.extend((record as u64).to_le_bytes());
    bytes.extend(1u32.to_le_bytes());

    let mut last = project[end..].to_vec();
    if saturated.entries {
        patch(&mut last, ENTRIES_ON_DISK, &u16::MAX.to_le_bytes());
        patch(&mut last, ENTRIES, &u16::MAX.to_le_bytes());
    }
    if saturated.bytes {
        patch(&mut last, DIRECTORY_BYTES, &u32::MAX.to_le_bytes());
    }
    if saturated.offset {
        patch(&mut last, DIRECTORY_OFFSET, &u32::MAX.to_le_bytes());
    }
    bytes.extend(last);
    assert_eq!(locator - record, ZIP64_RECORD_BYTES);
    assert_eq!(bytes.len() - locator, ZIP64_LOCATOR_BYTES + 22);
    Zip64 {
        bytes,
        record,
        locator,
    }
}

fn error_of(project: &[u8]) -> ProjectError {
    read_project(Cursor::new(project)).expect_err("the file should be refused")
}

fn assert_broken(project: &[u8], reason: &str, case: &str) {
    let error = error_of(project);
    assert!(
        matches!(error, ProjectError::InvalidZip(_)),
        "{case}: {error}"
    );
    assert!(error.to_string().contains(reason), "{case}: {error}");
}

#[test]
fn a_zip64_end_of_the_file_is_accepted_whichever_field_is_saturated() {
    for (entries, bytes, offset) in [
        (true, true, true),
        (true, false, false),
        (false, true, false),
        (false, false, true),
    ] {
        let saturated = Saturated {
            entries,
            bytes,
            offset,
        };
        let project = as_zip64(&small_project(), saturated).bytes;
        let contents = read_project(Cursor::new(project));
        assert!(contents.is_ok(), "{entries} {bytes} {offset}: {contents:?}");
    }
}

#[test]
fn a_comment_length_without_a_comment_is_refused() {
    let mut project = small_project();
    let at = end_record(&project) + COMMENT_LENGTH;
    patch(&mut project, at, &1u16.to_le_bytes());
    let error = error_of(&project);
    assert!(matches!(error, ProjectError::NoEndRecord), "{error}");
}

#[test]
fn a_split_zip_is_refused() {
    for (disk, directory_disk) in [(1u16, 0u16), (0, 1), (1, 1)] {
        let mut project = small_project();
        let end = end_record(&project);
        patch(&mut project, end + DISK, &disk.to_le_bytes());
        patch(
            &mut project,
            end + DIRECTORY_DISK,
            &directory_disk.to_le_bytes(),
        );
        assert_broken(&project, SPLIT, &format!("{disk} {directory_disk}"));
    }
}

#[test]
fn fewer_entries_on_this_disk_than_in_the_archive_are_refused() {
    let mut project = small_project();
    let at = end_record(&project) + ENTRIES_ON_DISK;
    patch(&mut project, at, &1u16.to_le_bytes());
    assert_broken(&project, INCONSISTENT, "end record");

    let zip64 = as_zip64(&small_project(), ALL_SATURATED);
    let mut project = zip64.bytes;
    patch(&mut project, zip64.record + 24, &1u64.to_le_bytes());
    assert_broken(&project, INCONSISTENT, "ZIP64 record");
}

#[test]
fn a_broken_central_header_signature_is_refused() {
    let plain = small_project();
    for (case, project) in [
        ("end record", plain.clone()),
        ("ZIP64 record", as_zip64(&plain, ALL_SATURATED).bytes),
    ] {
        for name in ["project.json", FIRST] {
            let mut changed = project.clone();
            let at = central_header(&plain, name);
            patch(&mut changed, at, b"XXXX");
            let error = error_of(&changed);
            assert!(
                matches!(error, ProjectError::InvalidZip(_)),
                "{case} {name}: {error}"
            );
        }
    }
}

#[test]
fn a_broken_zip64_locator_or_record_is_refused() {
    let zip64 = as_zip64(&small_project(), ALL_SATURATED);
    let (record, locator) = (zip64.record, zip64.locator);
    let directory_bytes = u64::from_le_bytes(
        zip64.bytes[record + 40..record + 48]
            .try_into()
            .expect("8 bytes"),
    );
    let directory_offset = u64::from_le_bytes(
        zip64.bytes[record + 48..record + 56]
            .try_into()
            .expect("8 bytes"),
    );
    let cases: [(&str, usize, Vec<u8>, &str); 12] = [
        (
            "locator disk",
            locator + 4,
            1u32.to_le_bytes().into(),
            LOCATOR,
        ),
        (
            "record position",
            locator + 8,
            (record as u64 + 1).to_le_bytes().into(),
            LOCATOR,
        ),
        (
            "disk count",
            locator + 16,
            2u32.to_le_bytes().into(),
            LOCATOR,
        ),
        ("record signature", record, b"XXXX".into(), RECORD),
        (
            "record size",
            record + 4,
            45u64.to_le_bytes().into(),
            RECORD,
        ),
        (
            "record disk",
            record + 16,
            1u32.to_le_bytes().into(),
            RECORD,
        ),
        (
            "record directory disk",
            record + 20,
            1u32.to_le_bytes().into(),
            RECORD,
        ),
        (
            "entries on this disk",
            record + 24,
            3u64.to_le_bytes().into(),
            INCONSISTENT,
        ),
        (
            "entries",
            record + 32,
            3u64.to_le_bytes().into(),
            INCONSISTENT,
        ),
        (
            "both entry counts",
            record + 24,
            [3u64.to_le_bytes(), 3u64.to_le_bytes()].concat(),
            "目次の件数",
        ),
        (
            "directory bytes",
            record + 40,
            (directory_bytes + 1).to_le_bytes().into(),
            INCONSISTENT,
        ),
        (
            "directory offset",
            record + 48,
            (directory_offset + 1).to_le_bytes().into(),
            INCONSISTENT,
        ),
    ];
    for (case, at, value, reason) in cases {
        let mut project = zip64.bytes.clone();
        patch(&mut project, at, &value);
        assert_broken(&project, reason, case);
    }
}

#[test]
fn a_zip64_record_claiming_too_many_entries_is_refused() {
    let zip64 = as_zip64(&small_project(), ALL_SATURATED);
    let mut project = zip64.bytes;
    let count = (MAX_ENTRIES + 1).to_le_bytes();
    patch(&mut project, zip64.record + 24, &count);
    patch(&mut project, zip64.record + 32, &count);
    let error = error_of(&project);
    assert!(
        matches!(error, ProjectError::DirectoryTooLarge { entries, .. } if entries == MAX_ENTRIES + 1),
        "{error}"
    );
}

#[test]
fn a_zip64_locator_with_no_room_for_its_record_is_refused() {
    let zip64 = as_zip64(&small_project(), ALL_SATURATED);
    let project = &zip64.bytes[zip64.locator..];
    assert_broken(project, "ZIP64 の終わりの記録がない", "no room");
}

fn behind_a_directory_without_a_signature(mut earlier_zip: Vec<u8>) -> Vec<u8> {
    let directory = [0u8; 46];
    let directory_offset = earlier_zip.len() as u32;
    let mut end = small_project().split_off(end_record(&small_project()));
    patch(&mut end, ENTRIES_ON_DISK, &1u16.to_le_bytes());
    patch(&mut end, ENTRIES, &1u16.to_le_bytes());
    patch(
        &mut end,
        DIRECTORY_BYTES,
        &(directory.len() as u32).to_le_bytes(),
    );
    patch(&mut end, DIRECTORY_OFFSET, &directory_offset.to_le_bytes());
    earlier_zip.extend(directory);
    earlier_zip.extend(end);
    earlier_zip
}

#[test]
fn an_earlier_end_record_is_not_used_when_the_last_directory_has_no_signature() {
    let error = error_of(&behind_a_directory_without_a_signature(small_project()));
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn an_earlier_directory_over_the_entry_limit_is_not_read() {
    let names: Vec<String> = (0..=MAX_ENTRIES).map(|i| i.to_string()).collect();
    let mut entries: Vec<(&str, &[u8])> = vec![("project.json", EMPTY_PROJECT.as_bytes())];
    entries.extend(names.iter().map(|name| (name.as_str(), &b""[..])));
    let error = error_of(&behind_a_directory_without_a_signature(zip_of(&entries)));
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}

#[test]
fn an_appended_empty_end_record_does_not_open_the_earlier_directory() {
    let earlier = small_project();
    let mut end = earlier[end_record(&earlier)..].to_vec();
    patch(&mut end, ENTRIES_ON_DISK, &0u16.to_le_bytes());
    patch(&mut end, ENTRIES, &0u16.to_le_bytes());
    patch(&mut end, DIRECTORY_BYTES, &0u32.to_le_bytes());

    let mut pointing_at_itself = end.clone();
    patch(
        &mut pointing_at_itself,
        DIRECTORY_OFFSET,
        &(earlier.len() as u32).to_le_bytes(),
    );
    let error = error_of(&[earlier.as_slice(), &pointing_at_itself].concat());
    assert!(matches!(error, ProjectError::MissingManifest), "{error}");

    patch(&mut end, DIRECTORY_OFFSET, &0u32.to_le_bytes());
    let error = error_of(&[earlier, end].concat());
    assert!(matches!(error, ProjectError::InvalidZip(_)), "{error}");
}
