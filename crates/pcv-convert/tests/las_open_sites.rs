use std::path::{Path, PathBuf};

const UNCHECKED_WAYS_TO_OPEN: [&str; 3] = [
    "las::Reader::",
    "Header::new(",
    "convert_las_to_copc_streaming",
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

fn code_without_tests(source: &str) -> String {
    let source = source.replace("\r\n", "\n");
    match source.find("#[cfg(test)]\nmod tests {") {
        Some(start) => source[..start].to_owned(),
        None => source,
    }
}

fn unchecked_opens(source: &str) -> Vec<String> {
    let calls = source
        .lines()
        .filter(|line| !line.trim_start().starts_with("//"))
        .filter(|line| UNCHECKED_WAYS_TO_OPEN.iter().any(|way| line.contains(way)));
    let imports = source
        .split("use las::")
        .skip(1)
        .filter_map(|rest| rest.split(';').next())
        .filter(|imported| imported.contains("Reader") || imported.contains('*'));
    calls.chain(imports).map(|s| s.trim().to_owned()).collect()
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
        "vendor/copc-core/src",
        "vendor/copc-reader/src",
    ] {
        rust_files(&repo.join(source_folder), &mut files);
    }
    let unchecked: Vec<String> = files
        .iter()
        .filter(|path| !path.ends_with("las_open.rs"))
        .flat_map(|path| {
            let source = std::fs::read_to_string(path).expect("source");
            unchecked_opens(&code_without_tests(&source))
                .into_iter()
                .map(|found| format!("{}: {found}", path.display()))
                .collect::<Vec<_>>()
        })
        .collect();
    assert!(files.len() > 50, "found only {} files", files.len());
    assert!(
        unchecked.is_empty(),
        "use pcv_core::las_open instead: {unchecked:#?}"
    );
}

#[test]
fn every_way_around_the_check_is_found() {
    for source in [
        "let r = las::Reader::from_path(p);",
        "let r = las::Reader::new(source)?;",
        "use las::{Header, Reader};",
        "use las::{\n    Header,\n    Reader,\n};",
        "use las::Reader as LasReader;",
        "use las::*;",
        "let h = las::Header::new(source)?;",
        "copc_writer::convert_las_to_copc_streaming(input, output);",
        "#[cfg(test)]\nmod fixtures;\nlet r = las::Reader::from_path(p);",
    ] {
        assert!(
            !unchecked_opens(&code_without_tests(source)).is_empty(),
            "{source}"
        );
    }
    assert!(unchecked_opens("use las::{Header, Vlr};").is_empty());
}
