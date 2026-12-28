mod common;

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::io::Cursor;

use common::zip_of;
use pcv_project::{read_project, MAX_MANIFEST_BYTES};

struct CountingAlloc;

thread_local! {
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
}

fn add_live(delta: isize) {
    LIVE.with(|live| {
        let now = live.get() + delta;
        live.set(now);
        PEAK.with(|peak| peak.set(peak.get().max(now)));
    });
}

// SAFETY: every call is forwarded unchanged to the system allocator; we only count sizes.
unsafe impl GlobalAlloc for CountingAlloc {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            add_live(layout.size() as isize);
        }
        ptr
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) };
        add_live(-(layout.size() as isize));
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        let new_ptr = unsafe { System.realloc(ptr, layout, new_size) };
        if !new_ptr.is_null() {
            add_live(new_size as isize - layout.size() as isize);
        }
        new_ptr
    }
}

#[global_allocator]
static ALLOCATOR: CountingAlloc = CountingAlloc;

const PEAK_LIMIT_AT_MAX_MANIFEST_BYTES: u64 = 1024 * 1024 * 1024;
const TESTED_MANIFEST_BYTES: usize = MAX_MANIFEST_BYTES as usize / 4;

fn repeated_to_tested_size(before: &str, item: &str, after: &str) -> String {
    let count = (TESTED_MANIFEST_BYTES - before.len() - after.len()) / (item.len() + 1);
    format!("{before}{}{after}", vec![item; count].join(","))
}

fn peak_bytes_of_reading(json: &str) -> (u64, Option<String>) {
    let project = zip_of(&[("project.json", json.as_bytes())]);
    let before = LIVE.with(Cell::get);
    PEAK.with(|peak| peak.set(before));
    let contents = read_project(Cursor::new(&project));
    let peak = (PEAK.with(Cell::get) - before) as u64;
    let refused = contents.err().map(|error| error.to_string());
    (peak, refused)
}

fn assert_read_within_the_limit(json: &str) {
    let (peak, refused) = peak_bytes_of_reading(json);
    assert_eq!(refused, None);
    let limit = PEAK_LIMIT_AT_MAX_MANIFEST_BYTES / 4;
    assert!(
        peak <= limit,
        "reading {} bytes of project.json took {peak} bytes of memory (limit {limit})",
        json.len()
    );
}

fn repeated_to_max_size(before: &str, item: impl Fn(usize) -> String, after: &str) -> String {
    let mut json = before.to_string();
    for i in 0.. {
        let next = item(i);
        if json.len() + next.len() + after.len() + 1 > MAX_MANIFEST_BYTES as usize {
            break;
        }
        if i > 0 {
            json.push(',');
        }
        json.push_str(&next);
    }
    json + after
}

#[test]
#[ignore = "prints the peak memory of reading project.json files of the maximum size"]
fn print_peak_memory_at_the_manifest_limit() {
    const HEAD: &str = r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","#;
    let cases = [
        (
            "unknown array of small objects",
            repeated_to_max_size(
                &format!(r#"{HEAD}"layers":[],"x":["#),
                |_| r#"{"":0}"#.to_string(),
                "]}",
            ),
        ),
        (
            "distinct unknown keys",
            repeated_to_max_size(
                &format!(r#"{HEAD}"layers":[],"#),
                |i| format!(r#""k{i}":0"#),
                "}",
            ),
        ),
        (
            "measurement points [0,0,0]",
            repeated_to_max_size(
                &format!(
                    r#"{HEAD}"layers":[{{"id":"m","kind":"measurement","name":"n","display":{{"visible":true}},"measurement":{{"kind":"distance","up":[0,0,1],"points":["#
                ),
                |_| "[0,0,0]".to_string(),
                "]}}]}",
            ),
        ),
        (
            "distance measurements",
            repeated_to_max_size(
                &format!(r#"{HEAD}"layers":["#),
                |i| {
                    format!(
                        r#"{{"id":"3f2b8c1e-9d4a-4e7b-a1c2-{i:012}","kind":"measurement","name":"n","display":{{"visible":true}},"measurement":{{"kind":"distance","up":[0.0,0.0,1.0],"points":[[-12000.123456789,-37800.987654321,35.000001],[-11980.123456789,-37795.487654321,35.600001]]}}}}"#
                    )
                },
                "]}",
            ),
        ),
        (
            "createdFrom with empty layer ids",
            repeated_to_max_size(
                &format!(
                    r#"{HEAD}"layers":[{{"id":"m","kind":"measurement","name":"n","display":{{"visible":true}},"measurement":{{"kind":"distance","up":[0,0,1],"points":[]}},"createdFrom":{{"operation":"o","layerIds":["#
                ),
                |_| r#""""#.to_string(),
                "]}}]}",
            ),
        ),
        (
            "layers that are not objects",
            repeated_to_max_size(&format!(r#"{HEAD}"layers":["#), |_| "0".to_string(), "]}"),
        ),
    ];
    let huge = "\u{7f}".repeat(MAX_MANIFEST_BYTES as usize - 1024);
    let huge_values = [
        (
            "a huge string where visible belongs",
            format!(
                r#"{HEAD}"layers":[{{"id":"m","kind":"measurement","name":"n","display":{{"visible":"{huge}"}}}}]}}"#
            ),
        ),
        (
            "a huge file",
            format!(
                r#"{HEAD}"layers":[{{"id":"a","kind":"pointCloud","name":"n","file":"{huge}","pointCount":1,"display":{{"visible":true,"colorMode":"rgb","pointShape":"round","pointSize":4}}}}]}}"#
            ),
        ),
    ];
    let mut exact = format!(r#"{HEAD}"layers":[]}}"#);
    exact.push_str(&" ".repeat(MAX_MANIFEST_BYTES as usize - exact.len()));
    let exact_size = [("spaces up to exactly the limit", exact)];
    for (name, json) in cases.into_iter().chain(huge_values).chain(exact_size) {
        let (peak, refused) = peak_bytes_of_reading(&json);
        let outcome = match refused {
            Some(message) => format!("refused with {} bytes of text", message.len()),
            None => "read".to_string(),
        };
        println!(
            "{name}: {} bytes of project.json, peak {peak} bytes, {outcome}",
            json.len()
        );
    }
}

#[test]
fn a_large_unknown_field_is_read_within_the_memory_limit() {
    assert_read_within_the_limit(&repeated_to_tested_size(
        r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[],"x":["#,
        r#"{"":0}"#,
        "]}",
    ));
}

#[test]
fn many_short_measurement_points_are_read_within_the_memory_limit() {
    assert_read_within_the_limit(&repeated_to_tested_size(
        r#"{"format":"pcv-project","version":1,"id":"p","name":"n","savedAt":"s","layers":[
        {"id":"m","kind":"measurement","name":"n",
        "display":{"visible":true},"measurement":{"kind":"distance","up":[0,0,1],"points":["#,
        "[0,0,0]",
        "]}}]}",
    ));
}
