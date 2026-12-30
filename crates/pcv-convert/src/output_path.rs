use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io;
use std::path::{Path, PathBuf};

pub fn copc_output_file_name(source_file_name: &str) -> String {
    let lower = source_file_name.to_ascii_lowercase();
    let stem_len = if lower.ends_with(".laz") || lower.ends_with(".las") {
        source_file_name.len() - 4
    } else {
        source_file_name.len()
    };
    format!("{}.copc.laz", &source_file_name[..stem_len])
}

pub fn resolve_output_path(source: &Path, converted_dir: &Path) -> io::Result<PathBuf> {
    let file_name = source.file_name().and_then(|n| n.to_str()).ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "元ファイル名にファイル名部分が無い",
        )
    })?;
    let output_name = copc_output_file_name(file_name);

    let dir = converted_dir.join(format!("{:016x}", hash_path(source)));
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(output_name))
}

pub fn multi_output_file_name(sorted_file_names: &[String]) -> String {
    debug_assert!(
        !sorted_file_names.is_empty(),
        "呼び出し側が空でないことを保証する"
    );
    if sorted_file_names.len() == 1 {
        return copc_output_file_name(&sorted_file_names[0]);
    }
    let first = copc_output_file_name(&sorted_file_names[0]);
    let first_stem = first.strip_suffix(".copc.laz").unwrap_or(&first);
    let rest = sorted_file_names.len() - 1;
    format!("{first_stem} ほか{rest}ファイル.copc.laz")
}

pub fn resolve_multi_output_path(
    sorted_file_names: &[String],
    converted_dir: &Path,
) -> io::Result<PathBuf> {
    std::fs::create_dir_all(converted_dir)?;
    Ok(converted_dir.join(multi_output_file_name(sorted_file_names)))
}

fn hash_path(path: &Path) -> u64 {
    let mut hasher = DefaultHasher::new();
    path.hash(&mut hasher);
    hasher.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_las_and_laz_extensions_case_insensitively() {
        assert_eq!(copc_output_file_name("beer.laz"), "beer.copc.laz");
        assert_eq!(copc_output_file_name("scan.LAS"), "scan.copc.laz");
        assert_eq!(copc_output_file_name("mixed.LaZ"), "mixed.copc.laz");
    }

    #[test]
    fn appends_when_extension_is_neither_las_nor_laz() {
        assert_eq!(
            copc_output_file_name("no-extension"),
            "no-extension.copc.laz"
        );
    }

    #[test]
    fn converts_into_the_converted_dir_and_leaves_the_folder_of_the_source_alone() {
        let dir = tempfile::tempdir().expect("tempdir");
        let survey = dir.path().join("survey");
        std::fs::create_dir(&survey).unwrap();
        let source = survey.join("beer.laz");
        std::fs::write(&source, b"dummy").unwrap();
        let converted = dir.path().join("converted");

        let output = resolve_output_path(&source, &converted).unwrap();

        assert_eq!(output.file_name().unwrap(), "beer.copc.laz");
        assert_eq!(output.parent().unwrap().parent().unwrap(), converted);
        assert!(output.parent().unwrap().is_dir());
        assert_eq!(std::fs::read_dir(&survey).unwrap().count(), 1);
    }

    #[test]
    fn the_same_source_always_gets_the_same_output() {
        let dir = tempfile::tempdir().expect("tempdir");
        let source = Path::new("/survey/beer.laz");

        assert_eq!(
            resolve_output_path(source, dir.path()).unwrap(),
            resolve_output_path(source, dir.path()).unwrap()
        );
    }

    #[test]
    fn multi_output_file_name_for_single_file_matches_single_file_naming() {
        assert_eq!(
            multi_output_file_name(&["09LD2626.las".to_string()]),
            "09LD2626.copc.laz"
        );
    }

    #[test]
    fn multi_output_file_name_shows_first_name_and_remaining_count() {
        let names: Vec<String> = (26..=29).map(|n| format!("09LD26{n}.las")).collect();
        assert_eq!(
            multi_output_file_name(&names),
            "09LD2626 ほか3ファイル.copc.laz"
        );
    }

    #[test]
    fn multi_output_file_name_is_order_independent_given_sorted_input() {
        let mut names = vec![
            "b.las".to_string(),
            "a.las".to_string(),
            "c.las".to_string(),
        ];
        names.sort();
        assert_eq!(multi_output_file_name(&names), "a ほか2ファイル.copc.laz");
    }

    #[test]
    fn resolve_multi_output_path_uses_the_converted_dir() {
        let dir = tempfile::tempdir().expect("tempdir");
        let converted = dir.path().join("converted");
        let names = vec!["a.las".to_string(), "b.las".to_string()];

        let output = resolve_multi_output_path(&names, &converted).unwrap();

        assert_eq!(output, converted.join("a ほか1ファイル.copc.laz"));
        assert!(converted.is_dir());
    }

    #[test]
    fn outputs_differ_for_different_source_paths_with_same_basename() {
        let dir = tempfile::tempdir().expect("tempdir");
        let converted = dir.path().join("converted");
        let a = Path::new("/one/does-not-exist/beer.laz");
        let b = Path::new("/two/does-not-exist/beer.laz");

        let out_a = resolve_output_path(a, &converted).unwrap();
        let out_b = resolve_output_path(b, &converted).unwrap();

        assert_ne!(out_a, out_b, "元パスが違えば衝突しない名前になるはず");
    }
}
