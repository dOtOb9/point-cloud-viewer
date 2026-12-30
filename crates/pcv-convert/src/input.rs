use std::ffi::OsStr;
use std::fmt;
use std::fs::File;
use std::io::{self, BufReader};
use std::path::{Path, PathBuf};

use copc_reader::CopcReader;
use pcv_project::RangeReader;

pub(crate) type InputReader = BufReader<RangeReader<File>>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PointCloudInput {
    path: PathBuf,
    entry: Option<Box<ProjectEntry>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ProjectEntry {
    layer_name: String,
    start: u64,
    length: u64,
}

impl PointCloudInput {
    pub fn in_project(project: PathBuf, layer_name: String, start: u64, length: u64) -> Self {
        Self {
            path: project,
            entry: Some(Box::new(ProjectEntry {
                layer_name,
                start,
                length,
            })),
        }
    }

    pub fn is_in_project(&self) -> bool {
        self.entry.is_some()
    }

    pub fn file_name(&self) -> Option<&OsStr> {
        match &self.entry {
            None => self.path.file_name(),
            Some(_) => None,
        }
    }

    pub(crate) fn surface_name(&self) -> &str {
        match &self.entry {
            None => self
                .path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("DTM")
                .trim_end_matches(".laz")
                .trim_end_matches(".copc"),
            Some(entry) => &entry.layer_name,
        }
    }

    pub(crate) fn open_copc(&self) -> copc_core::Result<CopcReader<InputReader>> {
        let reader = self
            .open_reader()
            .map_err(|e| copc_core::Error::io("open COPC file", e))?;
        CopcReader::open(reader)
    }

    pub(crate) fn open_las(&self) -> las::Result<las::Reader> {
        las::Reader::new(self.open_reader()?)
    }

    fn open_reader(&self) -> io::Result<InputReader> {
        let file = File::open(&self.path)?;
        let file_size = file.metadata()?.len();
        let (start, length) = match &self.entry {
            None => (0, file_size),
            Some(entry) => (entry.start, entry.length),
        };
        let ends_inside_file = start
            .checked_add(length)
            .is_some_and(|end| end <= file_size);
        if !ends_inside_file {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "点群の範囲がファイルの終わりを超えています",
            ));
        }
        Ok(BufReader::new(RangeReader::new(file, start, length)?))
    }
}

impl fmt::Display for PointCloudInput {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.entry {
            None => write!(f, "{}", self.path.display()),
            Some(entry) => write!(f, "{} の中の {}", self.path.display(), entry.layer_name),
        }
    }
}

impl From<PathBuf> for PointCloudInput {
    fn from(path: PathBuf) -> Self {
        Self { path, entry: None }
    }
}

impl From<&PathBuf> for PointCloudInput {
    fn from(path: &PathBuf) -> Self {
        Self::from(path.clone())
    }
}

impl From<&Path> for PointCloudInput {
    fn from(path: &Path) -> Self {
        Self::from(path.to_path_buf())
    }
}
