use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use pcv_convert::cache;

const COPY_BUFFER_BYTES: usize = 8 * 1024 * 1024;
const CANCELLED_MESSAGE: &str = "キャンセルされた";

pub(crate) struct ProtectedFiles {
    pub(crate) other_open_files: Vec<PathBuf>,
    pub(crate) conversion_sources: Vec<PathBuf>,
}

pub(crate) fn export_file(
    source: &Path,
    protected_files: impl Fn() -> Result<ProtectedFiles, String>,
    destination: &Path,
    cancel: &AtomicBool,
    on_progress: impl FnMut(u64, u64),
) -> Result<(), String> {
    let mut reader = File::open(source).map_err(|e| cannot_read(source, e))?;
    let total = reader.metadata().map_err(|e| cannot_read(source, e))?.len();
    refuse_to_overwrite_the_source(source, destination)?;
    let refuse_protected_files =
        || refuse_to_overwrite_a_protected_file(&protected_files()?, destination);
    refuse_protected_files()?;
    write_then_replace(
        &mut reader,
        total,
        source,
        destination,
        cancel,
        on_progress,
        refuse_protected_files,
    )
}

pub(crate) fn export_to_new_document(
    source: &Path,
    mut reader: File,
    destination: &Path,
    open_for_reading: impl FnOnce() -> std::io::Result<File>,
    open_for_writing: impl FnOnce() -> std::io::Result<File>,
    cancel: &AtomicBool,
    on_progress: impl FnMut(u64, u64),
) -> Result<(), String> {
    let total = reader.metadata().map_err(|e| cannot_read(source, e))?.len();
    require_an_empty_document(destination, open_for_reading)?;
    let mut document = open_for_writing().map_err(|e| cannot_save(destination, e))?;
    let copied = copy_in_chunks(&mut reader, &mut document, total, cancel, on_progress)
        .and_then(|()| flush_to_storage(&document).map_err(CopyError::Write));
    copied.map_err(|e| {
        let message = copy_error_message(e, source, destination, total);
        match discard_partial_content(&document) {
            Ok(()) => message,
            Err(leftover) => format!(
                "{message}。書きかけの {} が残っています。開かずに削除してください ({leftover})",
                file_name_of(destination)
            ),
        }
    })
}

fn require_an_empty_document(
    destination: &Path,
    open_for_reading: impl FnOnce() -> std::io::Result<File>,
) -> Result<(), String> {
    let document = open_for_reading()
        .and_then(|document| document.metadata())
        .map_err(|e| cannot_save(destination, e))?;
    if !document.is_file() {
        return Err(format!(
            "この場所には書き出せません（{}）。端末の中のフォルダを選んでください",
            file_name_of(destination)
        ));
    }
    if document.len() == 0 {
        return Ok(());
    }
    Err(format!(
        "Android 版では、中身のあるファイル（{}）に上書きできません。新しい名前で保存してください",
        file_name_of(destination)
    ))
}

fn flush_to_storage(document: &File) -> std::io::Result<()> {
    match document.sync_all() {
        Err(e) if e.kind() == ErrorKind::InvalidInput => Ok(()),
        result => result,
    }
}

fn discard_partial_content(document: &File) -> std::io::Result<()> {
    document.set_len(0)
}

pub(crate) fn refuse_to_save_among_conversions(
    converted_dir: &Path,
    destination: &Path,
) -> Result<(), String> {
    let folder = destination.parent().and_then(|p| p.canonicalize().ok());
    match (converted_dir.canonicalize(), folder) {
        (Ok(converted), Some(folder)) if folder.starts_with(&converted) => Err(
            "保存先が、アプリが変換結果を置くフォルダです。後で消えることがあるので、別の場所を選んでください"
                .to_string(),
        ),
        _ => Ok(()),
    }
}

fn refuse_to_overwrite_a_protected_file(
    protected: &ProtectedFiles,
    destination: &Path,
) -> Result<(), String> {
    refuse_to_overwrite_a_conversion_source(&protected.conversion_sources, destination)?;
    refuse_to_overwrite_another_open_file(&protected.other_open_files, destination)
}

fn cannot_read(source: &Path, error: std::io::Error) -> String {
    format!(
        "書き出す元のファイルを読めませんでした ({}): {error}",
        source.display()
    )
}

fn cannot_save(destination: &Path, error: std::io::Error) -> String {
    format!(
        "ファイルを保存できませんでした ({}): {error}",
        destination.display()
    )
}

fn refuse_to_overwrite_the_source(source: &Path, destination: &Path) -> Result<(), String> {
    match same_file::is_same_file(source, destination) {
        Ok(false) => Ok(()),
        Ok(true) => Err(
            "保存先が、書き出す元のファイルと同じです。別の名前か場所を選んでください".to_string(),
        ),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!(
            "保存先を確かめられませんでした ({}): {e}",
            destination.display()
        )),
    }
}

fn refuse_to_overwrite_a_conversion_source(
    conversion_sources: &[PathBuf],
    destination: &Path,
) -> Result<(), String> {
    match same_file_among(conversion_sources, destination) {
        None => Ok(()),
        Some(original) => Err(format!(
            "保存先が、開いている点群の変換元のファイル（{}）です。元のデータを残すため、別の名前か場所を選んでください",
            file_name_of(original)
        )),
    }
}

fn refuse_to_overwrite_another_open_file(
    other_open_files: &[PathBuf],
    destination: &Path,
) -> Result<(), String> {
    match same_file_among(other_open_files, destination) {
        None => Ok(()),
        Some(other) => Err(format!(
            "保存先が、開いている別のレイヤーのファイル（{}）と同じです。別の名前か場所を選ぶか、そのレイヤーを削除してから書き出してください",
            file_name_of(other)
        )),
    }
}

pub(crate) fn same_file_among<'a>(files: &'a [PathBuf], destination: &Path) -> Option<&'a PathBuf> {
    files
        .iter()
        .find(|file| match same_file::is_same_file(file, destination) {
            Ok(same) => same,
            Err(e) if e.kind() == ErrorKind::NotFound => false,
            Err(e) => {
                log::warn!(
                    "[export] 開いている点群のファイルと保存先を比べられなかった ({}): {e}",
                    file.display()
                );
                false
            }
        })
}

fn file_name_of(path: &Path) -> std::borrow::Cow<'_, str> {
    path.file_name().unwrap_or_default().to_string_lossy()
}

fn write_then_replace(
    reader: &mut impl Read,
    total: u64,
    source: &Path,
    destination: &Path,
    cancel: &AtomicBool,
    on_progress: impl FnMut(u64, u64),
    before_replacing: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let (partial, mut file) =
        PartialFile::create_beside(destination).map_err(|e| cannot_save(destination, e))?;
    copy_in_chunks(reader, &mut file, total, cancel, on_progress)
        .map_err(|e| copy_error_message(e, source, destination, total))?;
    file.sync_all().map_err(|e| cannot_save(destination, e))?;
    drop(file);
    if cancel.load(Ordering::Relaxed) {
        return Err(CANCELLED_MESSAGE.to_string());
    }
    before_replacing()?;
    forget_the_conversion_recorded_for(destination)?;
    std::fs::rename(&partial.path, destination).map_err(|e| cannot_save(destination, e))
}

fn forget_the_conversion_recorded_for(destination: &Path) -> Result<(), String> {
    let record = cache::sidecar_path(destination);
    match std::fs::remove_file(&record) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!(
            "保存先の変換の記録を消せなかったので、書き出しませんでした ({}): {e}",
            record.display()
        )),
    }
}

fn copy_error_message(error: CopyError, source: &Path, destination: &Path, total: u64) -> String {
    match error {
        CopyError::Cancelled => CANCELLED_MESSAGE.to_string(),
        CopyError::Read(e) => cannot_read(source, e),
        CopyError::Write(e) => cannot_save(destination, e),
        CopyError::WrongLength { copied } => format!(
            "書き出した大きさが元のファイルと違います（元: {total} バイト、書き出し: {copied} バイト）"
        ),
    }
}

#[derive(Debug)]
enum CopyError {
    Cancelled,
    Read(std::io::Error),
    Write(std::io::Error),
    WrongLength { copied: u64 },
}

fn copy_in_chunks(
    reader: &mut impl Read,
    writer: &mut impl Write,
    total: u64,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u64, u64),
) -> Result<(), CopyError> {
    let mut buffer = vec![0u8; COPY_BUFFER_BYTES];
    let mut copied = 0u64;
    on_progress(copied, total);
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(CopyError::Cancelled);
        }
        let read = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err(CopyError::Read(e)),
        };
        writer
            .write_all(&buffer[..read])
            .map_err(CopyError::Write)?;
        copied += read as u64;
        on_progress(copied, total);
    }
    if copied != total {
        return Err(CopyError::WrongLength { copied });
    }
    Ok(())
}

static PARTIAL_FILE_SEQ: AtomicU64 = AtomicU64::new(0);

struct PartialFile {
    path: PathBuf,
}

impl PartialFile {
    fn create_beside(destination: &Path) -> std::io::Result<(Self, File)> {
        if destination.file_name().is_none() {
            return Err(std::io::Error::new(
                ErrorKind::InvalidInput,
                "ファイル名がありません",
            ));
        }
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = PARTIAL_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = destination.with_file_name(format!("pcv-export-{nanos}-{seq}.part"));
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        Ok((Self { path }, file))
    }
}

impl Drop for PartialFile {
    fn drop(&mut self) {
        match std::fs::remove_file(&self.path) {
            Ok(()) => {}
            Err(e) if e.kind() == ErrorKind::NotFound => {}
            Err(e) => log::warn!(
                "[export] 書きかけのファイルを消せなかった ({}): {e}",
                self.path.display()
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder {
        dir: tempfile::TempDir,
    }

    impl Folder {
        fn new() -> Self {
            Self {
                dir: tempfile::tempdir().unwrap(),
            }
        }

        fn path(&self, name: &str) -> PathBuf {
            self.dir.path().join(name)
        }

        fn file(&self, name: &str, content: &[u8]) -> PathBuf {
            let path = self.path(name);
            std::fs::write(&path, content).unwrap();
            path
        }

        fn names(&self) -> Vec<String> {
            let mut names: Vec<String> = std::fs::read_dir(self.dir.path())
                .unwrap()
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }

    fn several_chunks() -> Vec<u8> {
        (0..COPY_BUFFER_BYTES * 2 + 123)
            .map(|i| (i % 251) as u8)
            .collect()
    }

    fn nothing_else() -> Result<ProtectedFiles, String> {
        Ok(ProtectedFiles {
            other_open_files: Vec::new(),
            conversion_sources: Vec::new(),
        })
    }

    fn run(source: &Path, destination: &Path) -> Result<(), String> {
        export_file(
            source,
            nothing_else,
            destination,
            &AtomicBool::new(false),
            |_, _| {},
        )
    }

    fn run_to_document(
        source: &Path,
        document: &Path,
        cancel: &AtomicBool,
        on_progress: impl FnMut(u64, u64),
    ) -> Result<(), String> {
        export_to_new_document(
            source,
            File::open(source).unwrap(),
            document,
            || File::open(document),
            || OpenOptions::new().write(true).truncate(true).open(document),
            cancel,
            on_progress,
        )
    }

    #[test]
    fn a_new_document_receives_the_same_bytes() {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", &several_chunks());
        let document = folder.file("new.copc.laz", b"");

        run_to_document(&source, &document, &AtomicBool::new(false), |_, _| {}).unwrap();

        assert_eq!(std::fs::read(&document).unwrap(), several_chunks());
    }

    #[test]
    fn a_document_with_content_is_refused_and_left_as_it_was() {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", b"points");
        let document = folder.file("old.copc.laz", b"old points");

        let not_cancelled = AtomicBool::new(false);
        let error = run_to_document(&source, &document, &not_cancelled, |_, _| {}).unwrap_err();
        let own_file = run_to_document(&source, &source, &not_cancelled, |_, _| {}).unwrap_err();

        assert!(error.contains("old.copc.laz"), "{error}");
        assert!(own_file.contains("a.copc.laz"), "{own_file}");
        assert_eq!(std::fs::read(&document).unwrap(), b"old points");
        assert_eq!(std::fs::read(&source).unwrap(), b"points");
    }

    #[test]
    fn a_cancelled_export_leaves_no_partial_content_in_the_document() {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", &several_chunks());
        let document = folder.file("new.copc.laz", b"");
        let cancel = AtomicBool::new(false);

        let result = run_to_document(&source, &document, &cancel, |copied, _| {
            cancel.store(copied > 0, Ordering::Relaxed);
        });

        assert_eq!(result, Err(CANCELLED_MESSAGE.to_string()));
        assert_eq!(std::fs::metadata(&document).unwrap().len(), 0);
    }

    #[test]
    fn a_failure_midway_leaves_no_partial_content_in_the_document() {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", &several_chunks());
        let document = folder.file("new.copc.laz", b"");

        let result = run_to_document(&source, &document, &AtomicBool::new(false), |_, _| {
            File::create(&source).unwrap();
        });

        assert!(result.is_err());
        assert_eq!(std::fs::metadata(&document).unwrap().len(), 0);
    }

    #[test]
    fn partial_content_that_cannot_be_discarded_is_reported() {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", b"points");
        let document = folder.file("new.copc.laz", b"");

        let error = export_to_new_document(
            &source,
            File::open(&source).unwrap(),
            &document,
            || File::open(&document),
            || File::open(&document),
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap_err();

        assert!(error.contains("書きかけの new.copc.laz"), "{error}");
    }

    fn refused_without_opening_for_writing(open_for_reading: std::io::Result<File>) -> bool {
        let folder = Folder::new();
        let source = folder.file("a.copc.laz", b"points");
        let result = export_to_new_document(
            &source,
            File::open(&source).unwrap(),
            Path::new("document.copc.laz"),
            || open_for_reading,
            || panic!("the document was opened for writing"),
            &AtomicBool::new(false),
            |_, _| {},
        );
        result.is_err()
    }

    #[test]
    fn an_unreadable_document_is_never_opened_for_writing() {
        let unreadable = Err(std::io::Error::from(ErrorKind::PermissionDenied));
        assert!(refused_without_opening_for_writing(unreadable));
    }

    #[cfg(unix)]
    #[test]
    fn a_pipe_is_never_opened_for_writing() {
        let (reader, _writer) = std::io::pipe().unwrap();
        let pipe = File::from(std::os::fd::OwnedFd::from(reader));
        assert!(refused_without_opening_for_writing(Ok(pipe)));
    }

    #[test]
    fn saving_is_refused_only_inside_the_folder_of_conversions() {
        let folder = Folder::new();
        let converted = folder.path("converted");
        let of_one_source = converted.join("0123456789abcdef");
        let check =
            |destination: PathBuf| refuse_to_save_among_conversions(&converted, &destination);
        assert_eq!(check(folder.path("a.copc.laz")), Ok(()));
        std::fs::create_dir_all(&of_one_source).unwrap();

        assert_eq!(check(folder.path("a.copc.laz")), Ok(()));
        assert!(check(converted.join("a.copc.laz")).is_err());
        assert!(check(of_one_source.join("a.copc.laz")).is_err());
        assert!(check(of_one_source.join("..").join("a.copc.laz")).is_err());
    }

    #[test]
    fn export_copies_every_byte_and_leaves_no_partial_file() {
        let folder = Folder::new();
        let content = several_chunks();
        let source = folder.file("source.copc.laz", &content);
        let destination = folder.path("out.copc.laz");
        let mut seen = Vec::new();

        export_file(
            &source,
            nothing_else,
            &destination,
            &AtomicBool::new(false),
            |copied, total| seen.push((copied, total)),
        )
        .unwrap();

        assert_eq!(std::fs::read(&destination).unwrap(), content);
        assert_eq!(folder.names(), ["out.copc.laz", "source.copc.laz"]);
        let total = content.len() as u64;
        assert_eq!(seen.first(), Some(&(0, total)));
        assert_eq!(seen.last(), Some(&(total, total)));
        assert!(seen.len() > 3);
    }

    #[test]
    fn export_replaces_a_file_that_was_there() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"new points");
        let destination = folder.file("out.laz", b"old");

        run(&source, &destination).unwrap();

        assert_eq!(std::fs::read(&destination).unwrap(), b"new points");
        assert_eq!(folder.names(), ["out.laz", "source.laz"]);
    }

    #[test]
    fn a_cancelled_export_leaves_no_partial_file_and_keeps_the_old_one() {
        let folder = Folder::new();
        let source = folder.file("source.laz", &several_chunks());
        let destination = folder.file("out.laz", b"old");
        let cancel = AtomicBool::new(false);
        let mut partial_seen = false;

        let error = export_file(&source, nothing_else, &destination, &cancel, |copied, _| {
            if copied > 0 {
                partial_seen = folder.names().iter().any(|n| n.ends_with(".part"));
                cancel.store(true, Ordering::Relaxed);
            }
        })
        .unwrap_err();

        assert_eq!(error, "キャンセルされた");
        assert!(partial_seen);
        assert_eq!(std::fs::read(&destination).unwrap(), b"old");
        assert_eq!(folder.names(), ["out.laz", "source.laz"]);
    }

    #[test]
    fn a_cancel_that_arrives_with_the_last_chunk_does_not_replace_the_old_file() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"new");
        let destination = folder.file("out.laz", b"old");
        let cancel = AtomicBool::new(false);

        let error = export_file(
            &source,
            nothing_else,
            &destination,
            &cancel,
            |copied, total| {
                cancel.store(copied == total, Ordering::Relaxed);
            },
        )
        .unwrap_err();

        assert_eq!(error, "キャンセルされた");
        assert_eq!(std::fs::read(&destination).unwrap(), b"old");
    }

    struct FailsAfter {
        left: usize,
    }

    impl Read for FailsAfter {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            if self.left == 0 {
                return Err(std::io::Error::other("disk gone"));
            }
            let read = self.left.min(buffer.len());
            self.left -= read;
            Ok(read)
        }
    }

    #[test]
    fn a_cancel_stops_the_copy_before_the_rest_of_the_file() {
        let content = several_chunks();
        let cancel = AtomicBool::new(false);
        let mut written = Vec::new();

        let result = copy_in_chunks(
            &mut content.as_slice(),
            &mut written,
            content.len() as u64,
            &cancel,
            |copied, _| cancel.store(copied > 0, Ordering::Relaxed),
        );

        assert!(matches!(result, Err(CopyError::Cancelled)), "{result:?}");
        assert_eq!(written.len(), COPY_BUFFER_BYTES);
        assert!(written.len() < content.len());
    }

    struct FullDisk;

    impl Write for FullDisk {
        fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
            Err(std::io::Error::other("disk full"))
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_failure_to_write_names_the_destination() {
        let error = copy_in_chunks(
            &mut &b"points"[..],
            &mut FullDisk,
            6,
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap_err();

        let message = copy_error_message(error, Path::new("from.laz"), Path::new("to.laz"), 6);

        assert_eq!(
            message,
            "ファイルを保存できませんでした (to.laz): disk full"
        );
    }

    #[test]
    fn a_failure_to_read_names_the_source_and_keeps_the_old_file() {
        let folder = Folder::new();
        let destination = folder.file("out.laz", b"old");

        let error = write_then_replace(
            &mut FailsAfter { left: 10 },
            20,
            Path::new("from.laz"),
            &destination,
            &AtomicBool::new(false),
            |_, _| {},
            || Ok(()),
        )
        .unwrap_err();

        assert_eq!(
            error,
            "書き出す元のファイルを読めませんでした (from.laz): disk gone"
        );
        assert_eq!(std::fs::read(&destination).unwrap(), b"old");
        assert_eq!(folder.names(), ["out.laz"]);
    }

    #[test]
    fn a_source_shorter_than_it_was_does_not_replace_the_old_file() {
        let folder = Folder::new();
        let destination = folder.file("out.laz", b"old");

        let error = write_then_replace(
            &mut &b"short"[..],
            9,
            Path::new("from.laz"),
            &destination,
            &AtomicBool::new(false),
            |_, _| {},
            || Ok(()),
        )
        .unwrap_err();

        assert!(error.contains("大きさが元のファイルと違います"), "{error}");
        assert_eq!(std::fs::read(&destination).unwrap(), b"old");
        assert_eq!(folder.names(), ["out.laz"]);
    }

    #[test]
    fn a_failure_to_move_into_place_leaves_no_partial_file() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"new");
        std::fs::create_dir(folder.path("taken.laz")).unwrap();

        let error = run(&source, &folder.path("taken.laz")).unwrap_err();

        assert!(error.contains("ファイルを保存できませんでした"), "{error}");
        assert_eq!(folder.names(), ["source.laz", "taken.laz"]);
    }

    #[test]
    fn a_missing_folder_is_reported() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"new");

        let error = run(&source, &folder.path("no-such-folder").join("out.laz")).unwrap_err();

        assert!(error.contains("ファイルを保存できませんでした"), "{error}");
    }

    fn assert_refused_as_the_source(folder: &Folder, source: &Path, destination: &Path) {
        let error = run(source, destination).unwrap_err();

        assert!(error.contains("元のファイルと同じ"), "{error}");
        assert_eq!(std::fs::read(source).unwrap(), b"points");
        assert!(
            folder.names().iter().all(|n| !n.ends_with(".part")),
            "{:?}",
            folder.names()
        );
    }

    #[test]
    fn the_source_itself_is_refused_as_the_destination() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"points");

        assert_refused_as_the_source(&folder, &source, &source);
    }

    #[test]
    fn the_source_reached_through_dot_dot_is_refused() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"points");
        std::fs::create_dir(folder.path("sub")).unwrap();

        let around = folder.path("sub").join("..").join("source.laz");

        assert_refused_as_the_source(&folder, &source, &around);
    }

    #[cfg(windows)]
    #[test]
    fn the_source_written_in_another_case_is_refused() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"points");

        assert_refused_as_the_source(&folder, &source, &folder.path("SOURCE.LAZ"));
    }

    #[test]
    fn another_name_of_the_same_file_is_refused() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"points");
        std::fs::hard_link(&source, folder.path("linked.laz")).unwrap();

        assert_refused_as_the_source(&folder, &source, &folder.path("linked.laz"));
    }

    #[test]
    fn the_file_of_another_open_layer_is_refused_and_left_as_it_was() {
        let folder = Folder::new();
        let source = folder.file("b.laz", b"points of b");
        let other = folder.file("a.laz", b"points of a");
        std::fs::create_dir(folder.path("sub")).unwrap();
        let destination = folder.path("sub").join("..").join("a.laz");
        let protected_files = || {
            Ok(ProtectedFiles {
                other_open_files: vec![other.clone()],
                conversion_sources: Vec::new(),
            })
        };

        let mut copy_started = false;
        let error = export_file(
            &source,
            protected_files,
            &destination,
            &AtomicBool::new(false),
            |_, _| copy_started = true,
        )
        .unwrap_err();

        assert!(!copy_started);

        assert!(
            error.contains("開いている別のレイヤーのファイル（a.laz）"),
            "{error}"
        );
        assert!(error.contains("そのレイヤーを削除"), "{error}");
        assert_eq!(std::fs::read(folder.path("a.laz")).unwrap(), b"points of a");
        assert_eq!(folder.names(), ["a.laz", "b.laz", "sub"]);
    }

    #[test]
    fn an_open_file_that_is_gone_does_not_stop_the_export() {
        let folder = Folder::new();
        let source = folder.file("b.laz", b"points of b");
        let gone = || {
            Ok(ProtectedFiles {
                other_open_files: vec![folder.path("gone.laz")],
                conversion_sources: vec![folder.path("gone-original.laz")],
            })
        };
        let destination = folder.file("out.laz", b"old");

        export_file(
            &source,
            gone,
            &destination,
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap();

        assert_eq!(std::fs::read(&destination).unwrap(), b"points of b");
    }

    #[test]
    fn a_destination_that_does_not_exist_yet_is_not_the_source() {
        let folder = Folder::new();
        let source = folder.file("source.laz", b"points");

        refuse_to_overwrite_the_source(&source, &folder.path("new.laz")).unwrap();
    }

    struct LargestRequest<R> {
        inner: R,
        largest: usize,
    }

    impl<R: Read> Read for LargestRequest<R> {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            self.largest = self.largest.max(buffer.len());
            self.inner.read(buffer)
        }
    }

    fn largest_buffer_for(total: u64) -> usize {
        let mut reader = LargestRequest {
            inner: std::io::repeat(7).take(total),
            largest: 0,
        };
        copy_in_chunks(
            &mut reader,
            &mut std::io::sink(),
            total,
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap();
        reader.largest
    }

    #[test]
    fn the_copy_buffer_does_not_grow_with_the_file() {
        let small = 2 * COPY_BUFFER_BYTES as u64;

        assert_eq!(largest_buffer_for(small), COPY_BUFFER_BYTES);
        assert_eq!(largest_buffer_for(small * 10), COPY_BUFFER_BYTES);
    }

    #[test]
    fn an_export_over_a_converted_file_is_not_taken_for_the_conversion_of_its_source() {
        let folder = Folder::new();
        let original = folder.file("a.laz", b"the original of a");
        let converted = folder.file("a.copc.laz", b"points of a");
        let fingerprint = cache::fingerprint_of(&original).unwrap();
        cache::write_sidecar(&converted, fingerprint).unwrap();
        let source = folder.file("b.copc.laz", b"points of b");

        run(&source, &converted).unwrap();

        assert_eq!(std::fs::read(&converted).unwrap(), b"points of b");
        assert!(
            cache::needs_reconversion(fingerprint, cache::read_sidecar(&converted)),
            "opening a.laz would show the points of b from the conversion cache"
        );
    }

    #[test]
    fn an_export_over_a_merged_conversion_removes_its_record() {
        let folder = Folder::new();
        let inputs = [
            folder.file("x.laz", b"points of x"),
            folder.file("y.laz", b"points of y"),
        ];
        let merged = folder.file("x.copc.laz", b"points of x and y");
        let fingerprint = cache::multi_fingerprint_of_paths(&inputs).unwrap();
        cache::write_multi_sidecar(&merged, fingerprint).unwrap();
        let source = folder.file("b.copc.laz", b"points of b");

        run(&source, &merged).unwrap();

        assert!(cache::needs_remerge(
            fingerprint,
            cache::read_multi_sidecar(&merged)
        ));
    }

    fn converted_file(folder: &Folder) -> (PathBuf, cache::SourceFingerprint) {
        let original = folder.file("a.laz", b"the original of a");
        let converted = folder.file("a.copc.laz", b"old");
        let fingerprint = cache::fingerprint_of(&original).unwrap();
        cache::write_sidecar(&converted, fingerprint).unwrap();
        (converted, fingerprint)
    }

    #[test]
    fn a_cancelled_export_keeps_the_record_of_the_conversion() {
        let folder = Folder::new();
        let (converted, fingerprint) = converted_file(&folder);
        let source = folder.file("b.laz", b"new");
        let cancel = AtomicBool::new(false);

        export_file(
            &source,
            nothing_else,
            &converted,
            &cancel,
            |copied, total| {
                cancel.store(copied == total, Ordering::Relaxed);
            },
        )
        .unwrap_err();

        assert_eq!(cache::read_sidecar(&converted), Some(fingerprint));
    }

    #[test]
    fn an_export_that_cannot_read_keeps_the_record_of_the_conversion() {
        let folder = Folder::new();
        let (converted, fingerprint) = converted_file(&folder);

        write_then_replace(
            &mut FailsAfter { left: 10 },
            20,
            Path::new("from.laz"),
            &converted,
            &AtomicBool::new(false),
            |_, _| {},
            || Ok(()),
        )
        .unwrap_err();

        assert_eq!(cache::read_sidecar(&converted), Some(fingerprint));
    }

    #[test]
    fn a_record_that_cannot_be_removed_leaves_the_destination_as_it_was() {
        let folder = Folder::new();
        let destination = folder.file("a.copc.laz", b"old");
        std::fs::create_dir(folder.path("a.copc.laz.meta")).unwrap();
        let source = folder.file("b.laz", b"new");

        let error = run(&source, &destination).unwrap_err();

        assert!(error.contains("変換の記録を消せなかった"), "{error}");
        assert_eq!(std::fs::read(&destination).unwrap(), b"old");
        assert_eq!(folder.names(), ["a.copc.laz", "a.copc.laz.meta", "b.laz"]);
    }
}
