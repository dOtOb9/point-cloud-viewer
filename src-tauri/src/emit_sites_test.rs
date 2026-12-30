const CONVERSION_EMIT_SITES: &[(&str, &str)] = &[
    ("emit_failed", "EVENT_FAILED"),
    ("emit_preview", "EVENT_PREVIEW"),
    ("run_conversion_thread", "EVENT_DONE"),
    ("run_conversion_thread", "EVENT_PROGRESS"),
    ("run_merge_conversion_thread", "EVENT_DONE"),
    ("run_merge_conversion_thread", "EVENT_PROGRESS"),
];

const TOOL_EMIT_SITES: &[(&str, &str)] = &[("tool_progress", "tool_progress_emission")];

fn top_level_fn_name(line: &str) -> Option<&str> {
    let rest = ["pub async fn ", "pub fn ", "async fn ", "fn "]
        .iter()
        .find_map(|prefix| line.strip_prefix(prefix))?;
    rest.split(['(', '<']).next()
}

fn production_lines(source: &str) -> Vec<&str> {
    let lines: Vec<&str> = source.lines().collect();
    let test_module_start = lines.windows(2).position(|pair| {
        pair[0].trim() == "#[cfg(test)]" && pair[1].trim_start().starts_with("mod tests")
    });
    lines[..test_module_start.unwrap_or(lines.len())].to_vec()
}

struct EmitCall<'a> {
    method: &'a str,
    arguments: Vec<&'a str>,
}

fn emit_calls(line: &str) -> Vec<EmitCall<'_>> {
    let mut calls = Vec::new();
    for separator in [".", "::"] {
        let marker = format!("{separator}{}", "emit");
        let mut from = 0;
        while let Some(found) = line[from..].find(&marker) {
            let name_start = from + found + separator.len();
            let name_end = line[name_start..]
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .map_or(line.len(), |end| name_start + end);
            from = name_end;
            if !line[name_end..].starts_with('(') {
                continue;
            }
            let method = &line[name_start..name_end];
            let arguments = line[name_end + 1..].split(',').map(str::trim).collect();
            let method = if separator == "::" {
                let path_start = line[..name_start - separator.len()]
                    .rfind(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                    .map_or(0, |at| at + 1);
                &line[path_start..name_end]
            } else {
                method
            };
            calls.push(EmitCall { method, arguments });
        }
    }
    calls
}

fn event_argument<'a>(call: &EmitCall<'a>) -> &'a str {
    let position = match call.method {
        "emit" | "emit_filter" => 0,
        "emit_to" => 1,
        path if path.ends_with("::emit") => 1,
        _ => 0,
    };
    call.arguments.get(position).copied().unwrap_or("")
}

fn tuple_binding_name(line: &str) -> Option<&str> {
    let rest = line.trim_start().strip_prefix("let (")?;
    Some(rest.split(',').next()?.trim())
}

fn emitted_events_by_function(source: &str) -> Vec<(String, String)> {
    let mut current_fn = String::new();
    let mut names_from_tool_progress_emission: Vec<String> = Vec::new();
    let mut pending_binding: Option<String> = None;
    let mut sites = Vec::new();
    for line in production_lines(source) {
        if let Some(name) = top_level_fn_name(line) {
            current_fn = name.to_string();
            names_from_tool_progress_emission.clear();
            pending_binding = None;
        }
        if let Some(name) = tuple_binding_name(line) {
            pending_binding = Some(name.to_string());
        }
        if line.contains("tool_progress_emission(") {
            if let Some(name) = pending_binding.take() {
                names_from_tool_progress_emission.push(name);
            }
        }
        if line.trim_end().ends_with(';') {
            pending_binding = None;
        }
        for call in emit_calls(line) {
            let argument = event_argument(&call);
            let event = if names_from_tool_progress_emission
                .iter()
                .any(|name| name == argument)
            {
                "tool_progress_emission".to_string()
            } else {
                argument.to_string()
            };
            let site = if call.method == "emit" {
                event
            } else {
                format!("{}:{event}", call.method)
            };
            sites.push((current_fn.clone(), site));
        }
    }
    sites.sort();
    sites.dedup();
    sites
}

fn assert_emit_sites(source: &str, listed: &[(&str, &str)]) {
    let expected: Vec<(String, String)> = listed
        .iter()
        .map(|(f, e)| (f.to_string(), e.to_string()))
        .collect();
    assert_eq!(emitted_events_by_function(source), expected);
}

#[test]
fn every_emit_site_sends_the_event_listed_for_its_function() {
    assert_emit_sites(include_str!("conversion.rs"), CONVERSION_EMIT_SITES);
    assert_emit_sites(include_str!("tools.rs"), TOOL_EMIT_SITES);
}

#[test]
fn no_other_source_file_emits_events() {
    for source in [
        include_str!("blocking.rs"),
        include_str!("conversion_preview.rs"),
        include_str!("copc_pool.rs"),
        include_str!("copc_state.rs"),
        include_str!("lib.rs"),
    ] {
        assert_emit_sites(source, &[]);
    }
}

#[test]
fn the_emit_site_scan_sees_tool_progress_sent_on_the_conversion_event() {
    let reverted = concat!(
        "fn tool_progress(app: &AppHandle) {\n",
        "    let event = 1;\n",
        "    app.",
        "emit(EVENT_PROGRESS, &event);\n",
        "}\n",
    );
    assert_eq!(
        emitted_events_by_function(reverted),
        vec![("tool_progress".to_string(), "EVENT_PROGRESS".to_string())]
    );
}

#[test]
fn audit_rf3_r2_red_the_emit_site_scan_does_not_take_a_literal_name_for_the_tool_progress_emission()
{
    let reverted = concat!(
        "fn tool_progress(app: &AppHandle) {\n",
        "    let (_event_name, event) = tool_progress_emission(progress, 0.0);\n",
        "    app.",
        "emit(\"conversion-progress\", &event);\n",
        "}\n",
    );
    assert_ne!(
        emitted_events_by_function(reverted),
        vec![(
            "tool_progress".to_string(),
            "tool_progress_emission".to_string()
        )]
    );
}

#[test]
fn audit_rf3_r2_red_the_emit_site_scan_sees_emit_to() {
    let source = concat!(
        "fn tool_progress(app: &AppHandle) {\n",
        "    app.",
        "emit_to(\"main\", EVENT_PROGRESS, &event);\n",
        "}\n",
    );
    assert!(!emitted_events_by_function(source).is_empty());
}

#[test]
fn audit_rf3_r2_red_the_emit_site_scan_reads_production_code_after_a_test_only_item() {
    let source = concat!(
        "#[cfg(test)]\n",
        "fn helper() {}\n",
        "fn tool_progress(app: &AppHandle) {\n",
        "    app.",
        "emit(EVENT_PROGRESS, &event);\n",
        "}\n",
    );
    assert!(!emitted_events_by_function(source).is_empty());
}

#[test]
fn the_emit_site_scan_records_each_emitting_method_with_its_event_argument() {
    let source = concat!(
        "fn tool_progress(app: &AppHandle) {\n",
        "    app.",
        "emit_to(\"main\", EVENT_PROGRESS, &event);\n",
        "    Emitter::",
        "emit(&app, EVENT_DONE, &event);\n",
        "    app.",
        "emit_filter(EVENT_FAILED, &event, |_| true);\n",
        "    app.",
        "emit(\"conversion-progress\", &event);\n",
        "}\n",
    );
    assert_eq!(
        emitted_events_by_function(source),
        vec![
            (
                "tool_progress".to_string(),
                "\"conversion-progress\"".to_string()
            ),
            (
                "tool_progress".to_string(),
                "Emitter::emit:EVENT_DONE".to_string()
            ),
            (
                "tool_progress".to_string(),
                "emit_filter:EVENT_FAILED".to_string()
            ),
            (
                "tool_progress".to_string(),
                "emit_to:EVENT_PROGRESS".to_string()
            ),
        ]
    );
}

#[test]
fn the_emit_site_scan_takes_only_the_name_bound_from_tool_progress_emission() {
    let source = concat!(
        "fn tool_progress(app: &AppHandle) {\n",
        "    let (event_name, event) =\n",
        "        tool_progress_emission(progress, 0.0);\n",
        "    let (other_name, _) = (EVENT_PROGRESS, 1);\n",
        "    app.",
        "emit(event_name, &event);\n",
        "    app.",
        "emit(other_name, &event);\n",
        "}\n",
    );
    assert_eq!(
        emitted_events_by_function(source),
        vec![
            ("tool_progress".to_string(), "other_name".to_string()),
            (
                "tool_progress".to_string(),
                "tool_progress_emission".to_string()
            ),
        ]
    );
}
