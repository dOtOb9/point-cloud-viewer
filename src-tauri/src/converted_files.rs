use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use pcv_convert::cache;
use tauri::{AppHandle, Manager, State};

use crate::conversion::ConversionState;
use crate::copc_state::CopcState;
use crate::export::same_file_among;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ConvertedFileDto {
    pub id: String,
    pub name: String,
    pub size_bytes: u64,
    pub in_use: bool,
}

pub(crate) fn converted_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|dir| dir.join("converted"))
        .map_err(|e| format!("アプリのキャッシュディレクトリを取得できなかった: {e}"))
}

#[tauri::command(async)]
pub fn list_converted_files(
    app: AppHandle,
    copc: State<CopcState>,
) -> Result<Vec<ConvertedFileDto>, String> {
    let files = converted_files_in(&converted_dir(&app)?, &copc.open_files()?)?;
    Ok(files.into_iter().map(|file| file.dto).collect())
}

#[tauri::command(async)]
pub fn remove_converted_files(
    app: AppHandle,
    ids: Vec<String>,
    copc: State<CopcState>,
    conversion: State<ConversionState>,
) -> Result<(), String> {
    let _no_conversion_meanwhile = conversion.begin()?;
    let dir = converted_dir(&app)?;
    copc.while_no_file_starts_opening(|open_files| remove_from(&dir, open_files, &ids))
}

struct ConvertedFile {
    path: PathBuf,
    dto: ConvertedFileDto,
}

fn converted_files_in(dir: &Path, open_files: &[PathBuf]) -> Result<Vec<ConvertedFile>, String> {
    let mut paths = Vec::new();
    for path in entries_that_are_not_links(dir)? {
        if path.is_dir() {
            paths.extend(entries_that_are_not_links(&path)?);
        } else {
            paths.push(path);
        }
    }
    let mut files = Vec::new();
    for path in paths {
        if path.extension().is_some_and(|e| e == "meta") || !path.is_file() {
            continue;
        }
        let size_bytes = std::fs::metadata(&path)
            .map_err(|e| cannot_read(&path, e))?
            .len();
        let id = path.strip_prefix(dir).unwrap_or(&path).to_string_lossy();
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        files.push(ConvertedFile {
            dto: ConvertedFileDto {
                id: id.into_owned(),
                name: name.into_owned(),
                size_bytes,
                in_use: same_file_among(open_files, &path).is_some(),
            },
            path,
        });
    }
    files.sort_by(|a, b| (&a.dto.name, &a.dto.id).cmp(&(&b.dto.name, &b.dto.id)));
    Ok(files)
}

fn entries_that_are_not_links(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut entries = entries_of(dir)?;
    entries.retain(|path| !path.is_symlink());
    Ok(entries)
}

fn entries_of(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(cannot_read(dir, e)),
    };
    entries
        .map(|entry| {
            entry
                .map(|entry| entry.path())
                .map_err(|e| cannot_read(dir, e))
        })
        .collect()
}

fn cannot_read(path: &Path, error: std::io::Error) -> String {
    format!(
        "変換結果を調べられませんでした ({}): {error}",
        path.display()
    )
}

fn remove_from(dir: &Path, open_files: &[PathBuf], ids: &[String]) -> Result<(), String> {
    for file in converted_files_in(dir, open_files)? {
        if !ids.contains(&file.dto.id) {
            continue;
        }
        if file.dto.in_use {
            return Err(format!(
                "開いているレイヤーの変換結果なので消せません（{}）。レイヤーを削除してから消してください",
                file.dto.name
            ));
        }
        remove_if_present(&cache::sidecar_path(&file.path))?;
        remove_if_present(&file.path)?;
        remove_folder_left_empty(dir, &file.path)?;
    }
    Ok(())
}

fn remove_if_present(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(cannot_remove(path, e)),
        _ => Ok(()),
    }
}

fn remove_folder_left_empty(dir: &Path, removed_file: &Path) -> Result<(), String> {
    match removed_file.parent() {
        Some(parent) if parent != dir && entries_of(parent)?.is_empty() => {
            std::fs::remove_dir(parent).map_err(|e| cannot_remove(parent, e))
        }
        _ => Ok(()),
    }
}

fn cannot_remove(path: &Path, error: std::io::Error) -> String {
    format!("変換結果を消せませんでした ({}): {error}", path.display())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pcv_convert::cache::{write_sidecar, SourceFingerprint};
    use pcv_convert::output_path::resolve_output_path;

    fn convert(source: &str, converted: &Path, content: &[u8]) -> PathBuf {
        let output = resolve_output_path(Path::new(source), converted).unwrap();
        std::fs::write(&output, content).unwrap();
        let source = SourceFingerprint {
            len: 1,
            modified_unix_nanos: 1,
        };
        write_sidecar(&output, source).unwrap();
        output
    }

    fn listed(converted: &Path, open_files: &[PathBuf]) -> Vec<ConvertedFileDto> {
        converted_files_in(converted, open_files)
            .unwrap()
            .into_iter()
            .map(|file| file.dto)
            .collect()
    }

    #[test]
    fn nothing_is_listed_before_the_first_conversion() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(listed(&dir.path().join("converted"), &[]), []);
    }

    #[test]
    fn lists_new_and_old_places_with_sizes_and_marks_the_open_one() {
        let dir = tempfile::tempdir().unwrap();
        let open = convert("/one/a.laz", dir.path(), b"12345");
        std::fs::write(dir.path().join("0123456789abcdef-b.copc.laz"), b"123").unwrap();

        let files = listed(dir.path(), &[open]);

        let seen: Vec<_> = files
            .iter()
            .map(|f| (f.name.as_str(), f.size_bytes, f.in_use))
            .collect();
        assert_eq!(
            seen,
            [
                ("0123456789abcdef-b.copc.laz", 3, false),
                ("a.copc.laz", 5, true)
            ]
        );
    }

    #[test]
    fn removes_only_the_requested_conversion_with_its_sidecar_and_folder() {
        let dir = tempfile::tempdir().unwrap();
        let removed = convert("/one/a.laz", dir.path(), b"a");
        let kept = convert("/two/a.laz", dir.path(), b"b");
        let id = listed(dir.path(), std::slice::from_ref(&removed))
            .into_iter()
            .find(|file| file.in_use)
            .unwrap()
            .id;

        remove_from(dir.path(), &[], &[id]).unwrap();

        assert!(!removed.parent().unwrap().exists());
        assert!(kept.is_file());
        assert!(cache::sidecar_path(&kept).is_file());
    }

    #[test]
    fn keeps_the_conversion_of_an_open_layer() {
        let dir = tempfile::tempdir().unwrap();
        let open = convert("/one/a.laz", dir.path(), b"a");
        let open_files = [open.clone()];
        let id = listed(dir.path(), &open_files)[0].id.clone();

        let error = remove_from(dir.path(), &open_files, &[id]).unwrap_err();

        assert!(error.contains("開いているレイヤー"), "{error}");
        assert!(open.is_file());
        assert!(cache::sidecar_path(&open).is_file());
    }

    #[test]
    fn a_conversion_that_is_being_opened_is_kept_and_stays_readable() {
        let (_template_dir, template) = crate::copc_state::tests::synthetic_copc_file();
        let dir = tempfile::tempdir().unwrap();
        let output = convert("/one/a.laz", dir.path(), &std::fs::read(template).unwrap());
        let id = listed(dir.path(), &[])[0].id.clone();
        let state = CopcState::default();

        let opened = crate::copc_state::open_file_in_use(
            &output,
            || {
                let pool = crate::copc_pool::CopcPool::open_path(&output, 2);
                let error = state
                    .while_no_file_starts_opening(|open_files| {
                        remove_from(dir.path(), open_files, &[id])
                    })
                    .unwrap_err();
                assert!(error.contains("開いているレイヤー"), "{error}");
                pool
            },
            &state,
        )
        .unwrap();

        let pool = state.pool_of(opened.generation).unwrap();
        let _first = pool.checkout().unwrap();
        assert!(pool.checkout().is_ok());
    }

    fn link_to_folder(link: &Path, target: &Path) {
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([link, target])
            .output()
            .unwrap()
            .status
            .success());
        #[cfg(unix)]
        std::os::unix::fs::symlink(target, link).unwrap();
    }

    #[test]
    fn a_link_to_another_folder_is_neither_listed_nor_followed_when_removing() {
        let dir = tempfile::tempdir().unwrap();
        let survey = dir.path().join("survey");
        std::fs::create_dir(&survey).unwrap();
        let original = survey.join("original.laz");
        std::fs::write(&original, b"the survey").unwrap();
        let converted = dir.path().join("converted");
        std::fs::create_dir(&converted).unwrap();
        link_to_folder(&converted.join("link"), &survey);
        let id = Path::new("link").join("original.laz");

        assert_eq!(listed(&converted, &[]), []);
        remove_from(&converted, &[], &[id.to_string_lossy().into_owned()]).unwrap();

        assert!(original.is_file());
    }

    #[test]
    fn an_id_that_points_outside_the_converted_folder_removes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("survey.laz");
        std::fs::write(&outside, b"the survey").unwrap();
        let converted = dir.path().join("converted");
        convert("/one/a.laz", &converted, b"a");

        let ids = [
            "../survey.laz".to_string(),
            outside.to_string_lossy().into_owned(),
        ];
        remove_from(&converted, &[], &ids).unwrap();

        assert!(outside.is_file());
        assert_eq!(listed(&converted, &[]).len(), 1);
    }
}
