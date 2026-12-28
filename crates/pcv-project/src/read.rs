use std::collections::HashMap;
use std::io::{Read, Seek};

use zip::read::{ArchiveOffset, Config};
use zip::{CompressionMethod, ZipArchive};

use crate::error::{ProjectError, Result, ShortText};
use crate::manifest::{ProjectManifest, MAX_MANIFEST_BYTES};
use crate::parse::{parse_manifest, UnknownFields};
use crate::zip_end::check_end_records;
use crate::MANIFEST_ENTRY_NAME;

#[derive(Debug, Clone, PartialEq)]
pub struct PointCloudRange {
    pub layer_id: String,
    pub offset: u64,
    pub length: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ProjectContents {
    pub manifest: ProjectManifest,
    pub point_clouds: Vec<PointCloudRange>,
    pub unknown_fields: UnknownFields,
}

struct Entry {
    index: usize,
    name: Vec<u8>,
    header_start: u64,
    data_start: u64,
    length: u64,
}

pub fn read_project<R: Read + Seek>(mut reader: R) -> Result<ProjectContents> {
    check_end_records(&mut reader)?;
    let config = Config {
        archive_offset: ArchiveOffset::Known(0),
    };
    let mut archive = ZipArchive::with_config(config, reader)?;
    if archive.has_duplicate_names() {
        return Err(ProjectError::DuplicateEntry);
    }
    let entries = read_entries(&mut archive)?;
    reject_overlaps(&entries)?;
    let by_name: HashMap<&[u8], &Entry> = entries
        .iter()
        .map(|entry| (entry.name.as_slice(), entry))
        .collect();

    let manifest_entry = by_name
        .get(MANIFEST_ENTRY_NAME.as_bytes())
        .ok_or(ProjectError::MissingManifest)?;
    let bytes = read_manifest_bytes(&mut archive, manifest_entry)?;
    let (manifest, unknown_fields) = parse_manifest(&bytes)?;

    let point_clouds = manifest
        .point_clouds()
        .map(|cloud| {
            let entry = by_name
                .get(cloud.file.as_bytes())
                .ok_or_else(|| ProjectError::MissingEntry(ShortText::new(&cloud.file)))?;
            Ok(PointCloudRange {
                layer_id: cloud.id.clone(),
                offset: entry.data_start,
                length: entry.length,
            })
        })
        .collect::<Result<Vec<_>>>()?;

    Ok(ProjectContents {
        manifest,
        point_clouds,
        unknown_fields,
    })
}

fn read_entries<R: Read + Seek>(archive: &mut ZipArchive<R>) -> Result<Vec<Entry>> {
    let data_end_limit = archive.central_directory_start();
    let mut entries = Vec::new();
    for index in 0..archive.len() {
        let file = archive.by_index_raw(index)?;
        let name = file.name_raw().to_vec();
        let shown_name = ShortText::new(String::from_utf8_lossy(&name));
        if file.encrypted() {
            return Err(ProjectError::EncryptedEntry(shown_name));
        }
        if file.compression() != CompressionMethod::Stored {
            return Err(ProjectError::CompressedEntry(shown_name));
        }
        let length = file.compressed_size();
        if file.size() != length {
            return Err(ProjectError::InvalidZip(ShortText::new(format!(
                "無圧縮なのに2つの大きさが違う: {shown_name}"
            ))));
        }
        let data_start = file.data_start().ok_or_else(|| {
            ProjectError::InvalidZip(ShortText::new(format!(
                "項目の位置が分からない: {shown_name}"
            )))
        })?;
        let fits = data_start
            .checked_add(length)
            .is_some_and(|end| end <= data_end_limit);
        if !fits {
            return Err(ProjectError::EntryOutOfRange(shown_name));
        }
        entries.push(Entry {
            index,
            name,
            header_start: file.header_start(),
            data_start,
            length,
        });
    }
    Ok(entries)
}

fn reject_overlaps(entries: &[Entry]) -> Result<()> {
    let mut in_file_order: Vec<&Entry> = entries.iter().collect();
    in_file_order.sort_by_key(|entry| entry.header_start);
    for pair in in_file_order.windows(2) {
        let (first, second) = (pair[0], pair[1]);
        if first.data_start + first.length > second.header_start {
            return Err(ProjectError::OverlappingEntries {
                first: ShortText::new(String::from_utf8_lossy(&first.name)),
                second: ShortText::new(String::from_utf8_lossy(&second.name)),
            });
        }
    }
    Ok(())
}

fn read_manifest_bytes<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
    entry: &Entry,
) -> Result<Vec<u8>> {
    if entry.length > MAX_MANIFEST_BYTES {
        return Err(ProjectError::ManifestTooLarge {
            bytes: entry.length,
            limit: MAX_MANIFEST_BYTES,
        });
    }
    let file = archive.by_index(entry.index)?;
    let mut bytes = Vec::with_capacity(entry.length as usize);
    file.take(MAX_MANIFEST_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| {
            ProjectError::InvalidZip(ShortText::new(format!(
                "project.json の中身が壊れている: {e}"
            )))
        })?;
    Ok(bytes)
}
