use std::io::{self, BufReader, Read, Seek};
use std::path::Path;

use crate::copc_detect;
use crate::import::{self, SourceFormat};

const HEAD_BYTES: u64 = 1024;
const LAS_SIGNATURE: &[u8] = b"LASF";
const E57_SIGNATURE: &[u8] = b"ASTM-E57";
const PLY_FIRST_LINE: &[u8] = b"ply";
const PCD_FIRST_KEYWORD: &[u8] = b"VERSION";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceKind {
    Copc,
    LasOrLaz,
    Import(SourceFormat),
}

pub fn identify<R>(name: &Path, mut reader: R) -> io::Result<SourceKind>
where
    R: Read + Seek + Send + Sync + 'static,
{
    let head = read_head(&mut reader)?;
    if let Some(format) = import_format_from_head(&head) {
        return Ok(SourceKind::Import(format));
    }
    match copc_detect::is_copc_reader(BufReader::new(reader)) {
        Ok(true) => Ok(SourceKind::Copc),
        Ok(false) => Ok(SourceKind::LasOrLaz),
        Err(broken_las) if head.starts_with(LAS_SIGNATURE) => Err(broken_las),
        Err(not_las) => import::detect_format(name)
            .map(SourceKind::Import)
            .ok_or(not_las),
    }
}

fn read_head(reader: &mut (impl Read + Seek)) -> io::Result<Vec<u8>> {
    let mut head = Vec::new();
    reader.by_ref().take(HEAD_BYTES).read_to_end(&mut head)?;
    reader.rewind()?;
    Ok(head)
}

fn import_format_from_head(head: &[u8]) -> Option<SourceFormat> {
    if head.starts_with(E57_SIGNATURE) {
        return Some(SourceFormat::E57);
    }
    let mut lines = head.split(|&b| b == b'\n').map(<[u8]>::trim_ascii);
    if lines.clone().next() == Some(PLY_FIRST_LINE) {
        return Some(SourceFormat::Ply);
    }
    lines
        .find(|line| !line.is_empty() && !line.starts_with(b"#"))
        .and_then(|line| line.get(..PCD_FIRST_KEYWORD.len()))
        .filter(|keyword| keyword.eq_ignore_ascii_case(PCD_FIRST_KEYWORD))
        .map(|_| SourceFormat::Pcd)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn identify_bytes(name: &str, bytes: &[u8]) -> io::Result<SourceKind> {
        identify(Path::new(name), Cursor::new(bytes.to_vec()))
    }

    fn las_bytes() -> Vec<u8> {
        let mut writer = las::Writer::new(Cursor::new(Vec::new()), las::Header::default()).unwrap();
        writer.write_point(las::Point::default()).unwrap();
        writer.close().unwrap();
        writer.into_inner().unwrap().into_inner()
    }

    const PLY: &[u8] = b"ply\nformat ascii 1.0\nelement vertex 0\nend_header\n";
    const PCD: &[u8] = b"# .PCD v0.7 - Point Cloud Data file format\nVERSION 0.7\nFIELDS x y z\n";
    const E57: &[u8] = b"ASTM-E57\x01\x00\x00\x00";

    #[test]
    fn import_formats_are_identified_without_an_extension() {
        for (bytes, format) in [
            (PLY, SourceFormat::Ply),
            (PCD, SourceFormat::Pcd),
            (E57, SourceFormat::E57),
        ] {
            let kind = identify_bytes("msf%3A1000000303", bytes).unwrap();
            assert_eq!(kind, SourceKind::Import(format));
        }
    }

    #[test]
    fn ply_with_windows_line_ends_is_identified() {
        let kind = identify_bytes("cloud", b"ply\r\nformat ascii 1.0\r\n").unwrap();
        assert_eq!(kind, SourceKind::Import(SourceFormat::Ply));
    }

    #[test]
    fn pcd_without_a_leading_comment_is_identified() {
        let kind = identify_bytes("cloud", b"VERSION 0.7\nFIELDS x y z\n").unwrap();
        assert_eq!(kind, SourceKind::Import(SourceFormat::Pcd));
    }

    #[test]
    fn pcd_with_a_lowercase_version_is_identified() {
        let kind = identify_bytes("cloud", b"version 0.7\nfields x y z\n").unwrap();
        assert_eq!(kind, SourceKind::Import(SourceFormat::Pcd));
    }

    #[test]
    fn copc_is_told_apart_from_plain_las() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("synthetic.copc.laz");
        crate::copc_detect::tests::write_synthetic_copc(&path);
        let copc = std::fs::read(&path).unwrap();
        assert_eq!(identify_bytes("cloud", &copc).unwrap(), SourceKind::Copc);
        assert_eq!(
            identify_bytes("cloud", &las_bytes()).unwrap(),
            SourceKind::LasOrLaz
        );
    }

    #[test]
    fn a_truncated_las_named_ply_reports_the_las_error() {
        assert!(identify_bytes("renamed.ply", &las_bytes()[..100]).is_err());
    }

    #[test]
    fn las_content_wins_over_a_ply_extension() {
        let kind = identify_bytes("renamed.ply", &las_bytes()).unwrap();
        assert_eq!(kind, SourceKind::LasOrLaz);
    }

    #[test]
    fn the_extension_decides_when_the_head_says_nothing() {
        let long_comment = [b"#".as_slice(), &[b'a'; 2 * HEAD_BYTES as usize]].concat();
        let kind = identify_bytes("cloud.pcd", &long_comment).unwrap();
        assert_eq!(kind, SourceKind::Import(SourceFormat::Pcd));
    }

    #[test]
    fn unknown_and_empty_files_are_errors() {
        assert!(identify_bytes("garbage.laz", b"this is not a point cloud").is_err());
        assert!(identify_bytes("empty.las", b"").is_err());
        assert!(identify_bytes("prefix", b"plywood\n").is_err());
    }

    #[test]
    fn reading_the_head_is_bounded_and_rewinds() {
        let mut reader = Cursor::new(vec![7u8; 10 * HEAD_BYTES as usize]);
        assert_eq!(read_head(&mut reader).unwrap().len() as u64, HEAD_BYTES);
        assert_eq!(reader.position(), 0);
    }
}
