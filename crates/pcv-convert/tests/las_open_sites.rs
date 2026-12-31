use std::path::{Path, PathBuf};

const UNCHECKED_WAYS_TO_OPEN: [&str; 4] = [
    "las::Reader::new(",
    "las::Reader::from_path(",
    "las::Reader::with_options(",
    "use las::Reader",
];

fn rust_files(folder: &Path, found: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(folder).expect("source folder") {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            rust_files(&path, found);
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
}

fn code_without_tests(source: &str) -> &str {
    source.split("#[cfg(test)]").next().unwrap_or(source)
}

#[test]
fn every_las_file_is_checked_before_the_las_crate_reads_it() {
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut files = Vec::new();
    for source_folder in [
        "crates/pcv-core/src",
        "crates/pcv-convert/src",
        "crates/pcv-import/src",
        "crates/pcv-project/src",
        "crates/pcv-wasm/src",
        "src-tauri/src",
    ] {
        rust_files(&repo.join(source_folder), &mut files);
    }
    let unchecked: Vec<String> = files
        .iter()
        .filter(|path| !path.ends_with("las_open.rs"))
        .flat_map(|path| {
            let source = std::fs::read_to_string(path).expect("source");
            code_without_tests(&source)
                .lines()
                .filter(|line| !line.trim_start().starts_with("//"))
                .filter(|line| UNCHECKED_WAYS_TO_OPEN.iter().any(|way| line.contains(way)))
                .map(|line| format!("{}: {}", path.display(), line.trim()))
                .collect::<Vec<_>>()
        })
        .collect();
    assert!(files.len() > 50, "found only {} files", files.len());
    assert!(
        unchecked.is_empty(),
        "use pcv_core::las_open instead: {unchecked:#?}"
    );
}
