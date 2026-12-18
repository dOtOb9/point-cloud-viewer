use std::io::{BufRead, Seek};

use pcv_import::pcd::{PcdError, PcdReader};
use pcv_import::RawPoint;

fn web_message(err: PcdError) -> String {
    match err {
        PcdError::Io(e) => e.to_string(),
        PcdError::PcdRs(e) => e.to_string(),
        PcdError::MissingXyz => "PCDにx/y/zフィールドが無い".to_string(),
        PcdError::BinaryCompressedTooLarge {
            uncompressed_bytes,
            limit_bytes,
        } => format!(
            "binary_compressedの展開後サイズ({uncompressed_bytes}バイト)が上限\
             ({limit_bytes}バイト)を超える。この形式は\
             展開にブロック全体をメモリに載せる必要があり、点数に比例してメモリを\
             消費する。デスクトップ版で、より小さく分割するか、ASCII/binary(非圧縮)\
             形式に変換してから開いてください"
        ),
    }
}

pub(crate) struct PcdStream<R: BufRead>(PcdReader<R>);

impl<R: BufRead + Seek> PcdStream<R> {
    pub(crate) fn open(reader: R) -> Result<Self, String> {
        PcdReader::open(reader).map(Self).map_err(web_message)
    }
}

impl<R: BufRead> PcdStream<R> {
    pub(crate) fn has_color(&self) -> bool {
        self.0.has_color()
    }

    pub(crate) fn declared_point_count(&self) -> u64 {
        self.0.declared_point_count()
    }

    pub(crate) fn next_point(&mut self) -> Result<Option<RawPoint>, String> {
        self.0.next_point().map_err(web_message)
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::PcdStream;

    fn open_error(bytes: Vec<u8>) -> String {
        match PcdStream::open(Cursor::new(bytes)) {
            Ok(_) => panic!("expected an error"),
            Err(e) => e,
        }
    }

    #[test]
    fn missing_xyz_keeps_the_web_wording() {
        let pcd = "VERSION 0.7\nFIELDS x y\nSIZE 4 4\nTYPE F F\nCOUNT 1 1\nWIDTH 1\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS 1\nDATA ascii\n1 2\n";
        assert_eq!(
            open_error(pcd.as_bytes().to_vec()),
            "PCDにx/y/zフィールドが無い"
        );
    }

    #[test]
    fn too_large_binary_compressed_keeps_the_web_wording() {
        let mut pcd = b"VERSION 0.7\nFIELDS x y z\nDATA binary_compressed\n".to_vec();
        pcd.extend_from_slice(&100u32.to_le_bytes());
        pcd.extend_from_slice(&u32::MAX.to_le_bytes());
        assert_eq!(
            open_error(pcd),
            format!(
                "binary_compressedの展開後サイズ({}バイト)が上限({}バイト)を超える。この形式は展開にブロック全体をメモリに載せる必要があり、点数に比例してメモリを消費する。デスクトップ版で、より小さく分割するか、ASCII/binary(非圧縮)形式に変換してから開いてください",
                u32::MAX,
                512 * 1024 * 1024
            )
        );
    }
}
