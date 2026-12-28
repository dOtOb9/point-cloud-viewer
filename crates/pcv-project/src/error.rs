use std::io;

#[derive(Debug, thiserror::Error)]
pub enum ProjectError {
    #[error("案件ファイルを読み書きできなかった: {0}")]
    Io(#[from] io::Error),
    #[error("ZIP の終わりの記録がない。途中で切れているか、案件ファイルではない")]
    NoEndRecord,
    #[error("ZIP の構造が壊れている: {0}")]
    InvalidZip(String),
    #[error("ZIP の目次が大きすぎる（項目 {entries} 件、{bytes} バイト）")]
    DirectoryTooLarge { entries: u64, bytes: u64 },
    #[error("同じ名前の項目が ZIP に2つ以上ある")]
    DuplicateEntry,
    #[error("圧縮された項目がある: {0}")]
    CompressedEntry(String),
    #[error("暗号化された項目がある: {0}")]
    EncryptedEntry(String),
    #[error("項目の位置と長さがファイルの範囲を超えている: {0}")]
    EntryOutOfRange(String),
    #[error("項目が重なっている: {first} と {second}")]
    OverlappingEntries { first: String, second: String },
    #[error("project.json がない")]
    MissingManifest,
    #[error("project.json が大きすぎる（{bytes} バイト。上限は {limit} バイト）")]
    ManifestTooLarge { bytes: u64, limit: u64 },
    #[error("project.json を読めない: {0}")]
    InvalidManifest(String),
    #[error("対応していない版の案件ファイル（version {0}）。アプリを更新してほしい")]
    UnsupportedVersion(u64),
    #[error("点群の場所が layers/ の直下を指していない: {0}")]
    InvalidLayerPath(String),
    #[error("点群が ZIP に入っていない: {0}")]
    MissingEntry(String),
    #[error("点群の中身が記録と違う（レイヤー {layer_id}。記録は {expected}、実際は {actual}）")]
    HashMismatch {
        layer_id: String,
        expected: String,
        actual: String,
    },
    #[error("点群の読み手が渡されていない（レイヤー {0}）")]
    MissingSource(String),
    #[error("どのレイヤーにも使わない読み手が渡された（レイヤー {0}）")]
    UnusedSource(String),
    #[error("保存を中止した")]
    Cancelled,
}

pub type Result<T> = std::result::Result<T, ProjectError>;

impl From<zip::result::ZipError> for ProjectError {
    fn from(error: zip::result::ZipError) -> Self {
        match error {
            zip::result::ZipError::Io(e) if e.kind() != io::ErrorKind::UnexpectedEof => {
                ProjectError::Io(e)
            }
            other => ProjectError::InvalidZip(other.to_string()),
        }
    }
}
