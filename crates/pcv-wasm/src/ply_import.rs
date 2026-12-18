use std::io::BufRead;

use pcv_import::ply::{PlyError, PlyReader};
use pcv_import::RawPoint;

fn web_message(err: PlyError) -> String {
    match err {
        PlyError::Io(e) => format!("入出力エラー: {e}"),
        PlyError::InvalidHeader(what) => format!("PLYヘッダの形式が不正: {what}"),
        PlyError::MissingEndHeader => "PLYのヘッダに'end_header'が無い".to_string(),
        PlyError::MissingVertexElement => "PLYに'vertex'要素が無い".to_string(),
        PlyError::MissingXyz => "'vertex'要素に x/y/z プロパティが無い".to_string(),
        PlyError::InvalidData(what) => format!("PLYのデータが不正: {what}"),
        PlyError::UnexpectedEof => "PLYのデータがファイル末尾より前に終わっている".to_string(),
    }
}

pub(crate) struct PlyStream<R: BufRead>(PlyReader<R>);

impl<R: BufRead> PlyStream<R> {
    pub(crate) fn open(reader: R) -> Result<Self, String> {
        PlyReader::open(reader).map(Self).map_err(web_message)
    }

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

    use super::PlyStream;

    fn open_error(text: &str) -> String {
        match PlyStream::open(Cursor::new(text.as_bytes().to_vec())) {
            Ok(_) => panic!("expected an error"),
            Err(e) => e,
        }
    }

    #[test]
    fn errors_keep_the_web_wording() {
        assert_eq!(
            open_error("ply\nformat ascii 1.0\n"),
            "PLYのヘッダに'end_header'が無い"
        );
        assert_eq!(
            open_error("ply\nformat ascii 1.0\nend_header\n"),
            "PLYに'vertex'要素が無い"
        );
        assert_eq!(
            open_error("ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nend_header\n"),
            "'vertex'要素に x/y/z プロパティが無い"
        );
        assert_eq!(
            open_error("ply\nformat ascii 1.0\nelement vertex 1\nproperty half x\nend_header\n"),
            "PLYヘッダの形式が不正: 未知の型: half"
        );
    }

    #[test]
    fn data_errors_keep_the_web_wording() {
        let header = "ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n";
        let mut bad =
            PlyStream::open(Cursor::new(format!("{header}1 2 x\n").into_bytes())).unwrap();
        assert_eq!(
            bad.next_point().unwrap_err(),
            "PLYのデータが不正: 数値として読めない: x"
        );
        let mut short =
            PlyStream::open(Cursor::new(format!("{header}1 2 3\n").into_bytes())).unwrap();
        assert!(short.next_point().unwrap().is_some());
        assert_eq!(
            short.next_point().unwrap_err(),
            "PLYのデータがファイル末尾より前に終わっている"
        );
    }
}
