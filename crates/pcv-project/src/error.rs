use std::fmt;
use std::io;

const MAX_SHOWN_CHARS: usize = 200;
const SHOWN_TAIL_CHARS: usize = 50;
const CUT_MARK: &str = "…（中略）…";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShortText(String);

impl ShortText {
    pub(crate) fn new(text: impl fmt::Display) -> Self {
        let text = text.to_string();
        if text.chars().nth(MAX_SHOWN_CHARS).is_none() {
            return Self(text);
        }
        let head: String = text
            .chars()
            .take(MAX_SHOWN_CHARS - SHOWN_TAIL_CHARS)
            .collect();
        let mut tail: Vec<char> = text.chars().rev().take(SHOWN_TAIL_CHARS).collect();
        tail.reverse();
        let tail: String = tail.into_iter().collect();
        Self(format!("{head}{CUT_MARK}{tail}"))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for ShortText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl PartialEq<str> for ShortText {
    fn eq(&self, other: &str) -> bool {
        self.0 == other
    }
}

impl PartialEq<&str> for ShortText {
    fn eq(&self, other: &&str) -> bool {
        self.0 == *other
    }
}

impl PartialEq<String> for ShortText {
    fn eq(&self, other: &String) -> bool {
        self.0 == *other
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ProjectError {
    #[error("案件ファイルを読み書きできなかった: {0}")]
    Io(#[from] io::Error),
    #[error("ZIP の終わりの記録がない。途中で切れているか、案件ファイルではない")]
    NoEndRecord,
    #[error("ZIP の構造が壊れている: {0}")]
    InvalidZip(ShortText),
    #[error("ZIP の目次が大きすぎる（項目 {entries} 件、{bytes} バイト）")]
    DirectoryTooLarge { entries: u64, bytes: u64 },
    #[error("同じ名前の項目が ZIP に2つ以上ある")]
    DuplicateEntry,
    #[error("圧縮された項目がある: {0}")]
    CompressedEntry(ShortText),
    #[error("暗号化された項目がある: {0}")]
    EncryptedEntry(ShortText),
    #[error("項目の位置と長さがファイルの範囲を超えている: {0}")]
    EntryOutOfRange(ShortText),
    #[error("項目が重なっている: {first} と {second}")]
    OverlappingEntries { first: ShortText, second: ShortText },
    #[error("project.json がない")]
    MissingManifest,
    #[error("project.json が大きすぎる（{bytes} バイト。上限は {limit} バイト）")]
    ManifestTooLarge { bytes: u64, limit: u64 },
    #[error("project.json を読めない: {0}")]
    InvalidManifest(ShortText),
    #[error("対応していない版の案件ファイル（version {0}）。アプリを更新してほしい")]
    UnsupportedVersion(u64),
    #[error("点群の場所が layers/ の直下を指していない: {0}")]
    InvalidLayerPath(ShortText),
    #[error("点群が ZIP に入っていない: {0}")]
    MissingEntry(ShortText),
    #[error("点群の中身が記録と違う（レイヤー {layer_id}。記録は {expected}、実際は {actual}）")]
    HashMismatch {
        layer_id: ShortText,
        expected: ShortText,
        actual: ShortText,
    },
    #[error("点群の読み手が渡されていない（レイヤー {0}）")]
    MissingSource(ShortText),
    #[error("どのレイヤーにも使わない読み手が渡された（レイヤー {0}）")]
    UnusedSource(ShortText),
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
            other => ProjectError::InvalidZip(ShortText::new(other)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_cut_only_past_200_characters_and_keeps_both_ends() {
        let whole = "あ".repeat(MAX_SHOWN_CHARS);
        assert_eq!(ShortText::new(&whole), whole);

        let long = format!("head{}tail", "あ".repeat(MAX_SHOWN_CHARS));
        let cut = ShortText::new(&long);
        assert!(cut.as_str().starts_with("head"));
        assert!(cut.as_str().ends_with("tail"));
        assert!(cut.as_str().contains(CUT_MARK));
        assert_eq!(
            cut.as_str().chars().count(),
            MAX_SHOWN_CHARS + CUT_MARK.chars().count()
        );
    }

    #[test]
    fn no_error_variant_holds_an_unbounded_string() {
        let definition = include_str!("error.rs")
            .split("pub enum ProjectError {")
            .nth(1)
            .and_then(|rest| rest.split("pub type Result").next())
            .unwrap();
        assert!(definition.contains("ShortText"));
        assert!(!definition.contains("String"), "use ShortText");
    }
}
