use std::io::{Read, Seek, SeekFrom};

use crate::error::{ProjectError, Result, ShortText};

pub const MAX_ENTRIES: u64 = 10_000;
pub const MAX_CENTRAL_DIRECTORY_BYTES: u64 = 4 * 1024 * 1024;

const END_RECORD_BYTES: u64 = 22;
const ZIP64_LOCATOR_BYTES: u64 = 20;
const ZIP64_END_RECORD_BYTES: u64 = 56;
const ZIP64_END_RECORD_SIZE_FIELD: u64 = 44;
const CENTRAL_HEADER_BYTES: u64 = 46;
const CENTRAL_HEADER_LENGTH_FIELDS_AT: [usize; 3] = [28, 30, 32];

const END_SIGNATURE: u32 = 0x0605_4b50;
const ZIP64_LOCATOR_SIGNATURE: u32 = 0x0706_4b50;
const ZIP64_END_SIGNATURE: u32 = 0x0606_4b50;
const CENTRAL_HEADER_SIGNATURE: u32 = 0x0201_4b50;

struct Directory {
    entries: u64,
    entries_on_this_disk: u64,
    bytes: u64,
    offset: u64,
    end: u64,
}

pub(crate) fn check_end_records<R: Read + Seek>(reader: &mut R) -> Result<()> {
    let directory = find_directory(reader)?;
    if directory.entries > MAX_ENTRIES || directory.bytes > MAX_CENTRAL_DIRECTORY_BYTES {
        return Err(ProjectError::DirectoryTooLarge {
            entries: directory.entries,
            bytes: directory.bytes,
        });
    }
    if directory.entries == 0 {
        return Err(ProjectError::MissingManifest);
    }
    let consistent = directory.entries == directory.entries_on_this_disk
        && directory.offset.checked_add(directory.bytes) == Some(directory.end);
    if !consistent {
        return Err(broken("目次の位置・大きさ・件数が食い違っている"));
    }
    walk_directory(reader, &directory)
}

fn walk_directory<R: Read + Seek>(reader: &mut R, directory: &Directory) -> Result<()> {
    let mut position = directory.offset;
    for _ in 0..directory.entries {
        if position + CENTRAL_HEADER_BYTES > directory.end {
            return Err(broken("目次の件数が目次の大きさに合わない"));
        }
        let header = read_array::<R, 46>(reader, position)?;
        if u32_at(&header, 0) != CENTRAL_HEADER_SIGNATURE {
            return Err(broken("目次の位置に目次がない"));
        }
        let variable_bytes: u64 = CENTRAL_HEADER_LENGTH_FIELDS_AT
            .iter()
            .map(|&at| u64::from(u16_at(&header, at)))
            .sum();
        position += CENTRAL_HEADER_BYTES + variable_bytes;
    }
    if position != directory.end {
        return Err(broken("目次の件数と大きさが食い違っている"));
    }
    Ok(())
}

fn find_directory<R: Read + Seek>(reader: &mut R) -> Result<Directory> {
    let length = reader.seek(SeekFrom::End(0))?;
    let end_position = length
        .checked_sub(END_RECORD_BYTES)
        .ok_or(ProjectError::NoEndRecord)?;
    let record = read_array::<R, 22>(reader, end_position)?;
    if u32_at(&record, 0) != END_SIGNATURE || u16_at(&record, 20) != 0 {
        return Err(ProjectError::NoEndRecord);
    }
    let entries = u16_at(&record, 10);
    let bytes = u32_at(&record, 12);
    let offset = u32_at(&record, 16);
    let may_be_zip64 = entries == u16::MAX || bytes == u32::MAX || offset == u32::MAX;
    if may_be_zip64 {
        if let Some(directory) = find_zip64_directory(reader, end_position)? {
            return Ok(directory);
        }
    }
    if u16_at(&record, 4) != 0 || u16_at(&record, 6) != 0 {
        return Err(broken("分割された ZIP には対応していない"));
    }
    Ok(Directory {
        entries: u64::from(entries),
        entries_on_this_disk: u64::from(u16_at(&record, 8)),
        bytes: u64::from(bytes),
        offset: u64::from(offset),
        end: end_position,
    })
}

fn find_zip64_directory<R: Read + Seek>(
    reader: &mut R,
    end_position: u64,
) -> Result<Option<Directory>> {
    let Some(locator_position) = end_position.checked_sub(ZIP64_LOCATOR_BYTES) else {
        return Ok(None);
    };
    let locator = read_array::<R, 20>(reader, locator_position)?;
    if u32_at(&locator, 0) != ZIP64_LOCATOR_SIGNATURE {
        return Ok(None);
    }
    let record_position = locator_position
        .checked_sub(ZIP64_END_RECORD_BYTES)
        .ok_or_else(|| broken("ZIP64 の終わりの記録がない"))?;
    if u32_at(&locator, 4) != 0
        || u64_at(&locator, 8) != record_position
        || u32_at(&locator, 16) > 1
    {
        return Err(broken("ZIP64 の位置の記録が食い違っている"));
    }
    let record = read_array::<R, 56>(reader, record_position)?;
    if u32_at(&record, 0) != ZIP64_END_SIGNATURE
        || u64_at(&record, 4) != ZIP64_END_RECORD_SIZE_FIELD
        || u32_at(&record, 16) != 0
        || u32_at(&record, 20) != 0
    {
        return Err(broken("ZIP64 の終わりの記録が壊れている"));
    }
    Ok(Some(Directory {
        entries_on_this_disk: u64_at(&record, 24),
        entries: u64_at(&record, 32),
        bytes: u64_at(&record, 40),
        offset: u64_at(&record, 48),
        end: record_position,
    }))
}

fn read_array<R: Read + Seek, const N: usize>(reader: &mut R, position: u64) -> Result<[u8; N]> {
    reader.seek(SeekFrom::Start(position))?;
    let mut bytes = [0; N];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn u16_at<const N: usize>(bytes: &[u8; N], at: usize) -> u16 {
    u16::from_le_bytes(std::array::from_fn(|i| bytes[at + i]))
}

fn u32_at<const N: usize>(bytes: &[u8; N], at: usize) -> u32 {
    u32::from_le_bytes(std::array::from_fn(|i| bytes[at + i]))
}

fn u64_at<const N: usize>(bytes: &[u8; N], at: usize) -> u64 {
    u64::from_le_bytes(std::array::from_fn(|i| bytes[at + i]))
}

fn broken(message: &str) -> ProjectError {
    ProjectError::InvalidZip(ShortText::new(message))
}
