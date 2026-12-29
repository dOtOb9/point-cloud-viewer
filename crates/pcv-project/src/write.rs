use std::io::{self, Read, Seek, Write};
use std::ops::ControlFlow;

use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::error::{ProjectError, Result, ShortText};
use crate::manifest::{
    check_manifest, manifest_to_json, Layer, PointCloudLayer, ProjectManifest, MAX_MANIFEST_BYTES,
};
use crate::zip_end::MAX_ENTRIES;
use crate::MANIFEST_ENTRY_NAME;

pub const COPY_BUFFER_BYTES: usize = 1024 * 1024;

const ZIP_TAIL_SCAN_BYTES: usize = 1024;

pub struct PointCloudSource<'a> {
    pub layer_id: String,
    pub reader: &'a mut dyn Read,
}

pub fn write_project<W: Write + Seek>(
    output: W,
    manifest: &ProjectManifest,
    mut sources: Vec<PointCloudSource<'_>>,
    on_progress: &mut dyn FnMut(u64) -> ControlFlow<()>,
) -> Result<ProjectManifest> {
    check_manifest(manifest)?;
    check_sources(manifest, &sources)?;
    check_size_before_copying(manifest)?;

    let mut written = manifest.clone();
    let mut zip = ZipWriter::new(output);
    let mut buffer = vec![0; COPY_BUFFER_BYTES];
    let mut copied_bytes = 0;

    for layer in &mut written.layers {
        let Layer::PointCloud(cloud) = layer else {
            continue;
        };
        let position = sources
            .iter()
            .position(|source| source.layer_id == cloud.id)
            .ok_or_else(|| ProjectError::MissingSource(ShortText::new(&cloud.id)))?;
        let source = sources.swap_remove(position);
        zip.start_file(cloud.file.as_str(), stored_options().large_file(true))?;
        let actual = copy_and_hash(
            source.reader,
            &mut zip,
            &mut buffer,
            &mut copied_bytes,
            on_progress,
        )?;
        record_hash(cloud, actual)?;
    }

    let mut json = manifest_to_json(&written)?;
    pad_to_zip_tail_scan(&mut json);
    zip.start_file(MANIFEST_ENTRY_NAME, stored_options())?;
    zip.write_all(&json)?;
    zip.finish()?.flush()?;
    Ok(written)
}

fn stored_options() -> SimpleFileOptions {
    SimpleFileOptions::default().compression_method(CompressionMethod::Stored)
}

fn check_sources(manifest: &ProjectManifest, sources: &[PointCloudSource<'_>]) -> Result<()> {
    let entries = manifest.point_clouds().count() as u64 + 1;
    if entries > MAX_ENTRIES {
        return Err(ProjectError::DirectoryTooLarge { entries, bytes: 0 });
    }
    for cloud in manifest.point_clouds() {
        if !sources.iter().any(|source| source.layer_id == cloud.id) {
            return Err(ProjectError::MissingSource(ShortText::new(&cloud.id)));
        }
    }
    let mut unmatched: Vec<&str> = manifest.point_clouds().map(|c| c.id.as_str()).collect();
    for source in sources {
        let position = unmatched
            .iter()
            .position(|id| *id == source.layer_id)
            .ok_or_else(|| ProjectError::UnusedSource(ShortText::new(&source.layer_id)))?;
        unmatched.swap_remove(position);
    }
    Ok(())
}

fn check_size_before_copying(manifest: &ProjectManifest) -> Result<()> {
    let mut with_every_hash = manifest.clone();
    for layer in &mut with_every_hash.layers {
        if let Layer::PointCloud(cloud) = layer {
            cloud.sha256 = Some("0".repeat(64));
        }
    }
    let bytes = manifest_to_json(&with_every_hash)?.len() as u64;
    if bytes > MAX_MANIFEST_BYTES {
        return Err(ProjectError::ManifestTooLarge {
            bytes,
            limit: MAX_MANIFEST_BYTES,
        });
    }
    Ok(())
}

fn copy_and_hash(
    source: &mut dyn Read,
    destination: &mut dyn Write,
    buffer: &mut [u8],
    copied_bytes: &mut u64,
    on_progress: &mut dyn FnMut(u64) -> ControlFlow<()>,
) -> Result<String> {
    let mut hasher = Sha256::new();
    loop {
        let read = match source.read(buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.into()),
        };
        hasher.update(&buffer[..read]);
        destination.write_all(&buffer[..read])?;
        *copied_bytes += read as u64;
        if on_progress(*copied_bytes).is_break() {
            return Err(ProjectError::Cancelled);
        }
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn record_hash(cloud: &mut PointCloudLayer, actual: String) -> Result<()> {
    match &cloud.sha256 {
        Some(expected) if *expected != actual => Err(ProjectError::HashMismatch {
            layer_id: ShortText::new(&cloud.id),
            expected: ShortText::new(expected),
            actual: ShortText::new(actual),
        }),
        _ => {
            cloud.sha256 = Some(actual);
            Ok(())
        }
    }
}

fn pad_to_zip_tail_scan(json: &mut Vec<u8>) {
    if json.len() < ZIP_TAIL_SCAN_BYTES {
        json.resize(ZIP_TAIL_SCAN_BYTES, b' ');
    }
}
