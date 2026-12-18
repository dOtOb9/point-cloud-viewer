use std::io::{BufRead, Seek, SeekFrom};

use byteorder::{LittleEndian, ReadBytesExt};
use pcd_rs::{DynReader, Field};

use crate::RawPoint;

#[derive(Debug, thiserror::Error)]
pub enum PcdError {
    #[error("入出力エラー: {0}")]
    Io(#[from] std::io::Error),
    #[error("PCDの読み込みに失敗した: {0}")]
    PcdRs(#[from] pcd_rs::Error),
    #[error("PCDに x/y/z フィールドが無い")]
    MissingXyz,
    #[error(
        "binary_compressedの展開後サイズ({uncompressed_bytes}バイト)が上限\
         ({limit_bytes}バイト)を超える。この形式は展開にブロック全体をメモリに\
         載せる必要があり(モジュールのドキュメント参照)、点数に比例してメモリを\
         消費する。デスクトップ版で、より小さく分割するか、ASCII/binary(非圧縮)\
         形式に変換してから開いてください"
    )]
    BinaryCompressedTooLarge {
        uncompressed_bytes: u64,
        limit_bytes: u64,
    },
}

const MAX_BINARY_COMPRESSED_UNCOMPRESSED_BYTES: u64 = 512 * 1024 * 1024;

fn peek_binary_compressed_uncompressed_size<R: BufRead>(
    reader: &mut R,
) -> Result<Option<u64>, PcdError> {
    const MAX_HEADER_LINES: usize = 64;

    let mut line = String::new();
    for _ in 0..MAX_HEADER_LINES {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Ok(None);
        }
        let mut tokens = line.split_whitespace();
        if tokens.next() == Some("DATA") {
            let kind = tokens.next();
            if kind != Some("binary_compressed") {
                return Ok(None);
            }
            let _compressed_size = reader.read_u32::<LittleEndian>()?;
            let uncompressed_size = reader.read_u32::<LittleEndian>()?;
            return Ok(Some(u64::from(uncompressed_size)));
        }
    }
    Ok(None)
}

fn field_to_f64(field: &Field) -> f64 {
    match field {
        Field::I8(v) => v.first().copied().unwrap_or(0) as f64,
        Field::I16(v) => v.first().copied().unwrap_or(0) as f64,
        Field::I32(v) => v.first().copied().unwrap_or(0) as f64,
        Field::I64(v) => v.first().copied().unwrap_or(0) as f64,
        Field::U8(v) => v.first().copied().unwrap_or(0) as f64,
        Field::U16(v) => v.first().copied().unwrap_or(0) as f64,
        Field::U32(v) => v.first().copied().unwrap_or(0) as f64,
        Field::U64(v) => v.first().copied().unwrap_or(0) as f64,
        Field::F32(v) => v.first().copied().unwrap_or(0.0) as f64,
        Field::F64(v) => v.first().copied().unwrap_or(0.0),
    }
}

fn field_to_u16_clamped(field: &Field) -> u16 {
    field_to_f64(field).round().clamp(0.0, u16::MAX as f64) as u16
}

fn decode_packed_rgb(field: &Field) -> [u16; 3] {
    let (r, g, b) = match field {
        Field::F32(v) => pcd_rs::float_to_rgb(v.first().copied().unwrap_or(0.0)),
        Field::U32(v) => {
            let packed = v.first().copied().unwrap_or(0);
            (
                ((packed >> 16) & 0xFF) as u8,
                ((packed >> 8) & 0xFF) as u8,
                (packed & 0xFF) as u8,
            )
        }
        _ => (0, 0, 0),
    };
    [
        scale_8bit_to_16bit(r),
        scale_8bit_to_16bit(g),
        scale_8bit_to_16bit(b),
    ]
}

fn scale_8bit_to_16bit(v: u8) -> u16 {
    u16::from(v) * 257
}

pub struct PcdReader<R: BufRead> {
    reader: DynReader<R>,
    ix: usize,
    iy: usize,
    iz: usize,
    i_rgb: Option<usize>,
    i_intensity: Option<usize>,
    total_points: u64,
}

impl<R: BufRead + Seek> PcdReader<R> {
    pub fn open(mut buffered: R) -> Result<Self, PcdError> {
        if let Some(uncompressed_bytes) = peek_binary_compressed_uncompressed_size(&mut buffered)? {
            if uncompressed_bytes > MAX_BINARY_COMPRESSED_UNCOMPRESSED_BYTES {
                return Err(PcdError::BinaryCompressedTooLarge {
                    uncompressed_bytes,
                    limit_bytes: MAX_BINARY_COMPRESSED_UNCOMPRESSED_BYTES,
                });
            }
        }
        buffered.seek(SeekFrom::Start(0))?;

        let reader = DynReader::from_reader(buffered)?;
        let meta = reader.meta().clone();
        let field_index = |name: &str| meta.field_defs.iter().position(|f| f.name == name);
        let ix = field_index("x").ok_or(PcdError::MissingXyz)?;
        let iy = field_index("y").ok_or(PcdError::MissingXyz)?;
        let iz = field_index("z").ok_or(PcdError::MissingXyz)?;
        Ok(Self {
            reader,
            ix,
            iy,
            iz,
            i_rgb: field_index("rgb"),
            i_intensity: field_index("intensity"),
            total_points: meta.num_points,
        })
    }
}

impl<R: BufRead> PcdReader<R> {
    pub fn has_color(&self) -> bool {
        self.i_rgb.is_some()
    }

    pub fn declared_point_count(&self) -> u64 {
        self.total_points
    }

    pub fn next_point(&mut self) -> Result<Option<RawPoint>, PcdError> {
        match self.reader.next() {
            Some(Ok(record)) => {
                let color = self
                    .i_rgb
                    .map(|i| decode_packed_rgb(&record.0[i]))
                    .unwrap_or([0, 0, 0]);
                let intensity = self
                    .i_intensity
                    .map(|i| field_to_u16_clamped(&record.0[i]))
                    .unwrap_or(0);
                Ok(Some(RawPoint {
                    x: field_to_f64(&record.0[self.ix]),
                    y: field_to_f64(&record.0[self.iy]),
                    z: field_to_f64(&record.0[self.iz]),
                    color,
                    intensity,
                }))
            }
            Some(Err(e)) => Err(PcdError::PcdRs(e)),
            None => Ok(None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_packed_rgb_u32_matches_byte_order() {
        let packed = Field::U32(vec![0x00_11_22_33]);
        assert_eq!(
            decode_packed_rgb(&packed),
            [0x11 * 257, 0x22 * 257, 0x33 * 257]
        );
    }

    #[test]
    fn peek_binary_compressed_size_reads_header_declared_uncompressed_size() {
        let mut header = Vec::new();
        header.extend_from_slice(b"# comment\n");
        header.extend_from_slice(b"VERSION 0.7\n");
        header.extend_from_slice(b"DATA binary_compressed\n");
        let compressed_size = 100u32;
        let uncompressed_size = 999u32;
        header.extend_from_slice(&compressed_size.to_le_bytes());
        header.extend_from_slice(&uncompressed_size.to_le_bytes());
        let mut reader = std::io::BufReader::new(std::io::Cursor::new(header));
        let size = peek_binary_compressed_uncompressed_size(&mut reader)
            .expect("peekが失敗した")
            .expect("binary_compressedとして検出されるはず");
        assert_eq!(size, 999);
    }

    #[test]
    fn peek_binary_compressed_size_returns_none_for_other_data_kinds() {
        let mut header = Vec::new();
        header.extend_from_slice(b"VERSION 0.7\n");
        header.extend_from_slice(b"DATA binary\n");
        let mut reader = std::io::BufReader::new(std::io::Cursor::new(header));
        let size = peek_binary_compressed_uncompressed_size(&mut reader).expect("peekが失敗した");
        assert_eq!(size, None);
    }
}
