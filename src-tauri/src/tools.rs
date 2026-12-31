use std::io::Write;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use copc_writer::CopcWriterParams;
use pcv_convert::input::PointCloudInput;
use pcv_convert::merge;
use pcv_convert::stage_timings::ConversionStageTimings;
use pcv_convert::streaming::{AtomicCancel, ReadProgress};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::blocking::run_blocking;
use crate::conversion::{
    open_uri_file, panic_message, redirect_os_temp_dir, resolve_spill_dir, ConversionState,
};

pub const EVENT_TOOL_PROGRESS: &str = "tool-progress";

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct ToolProgressEvent {
    pub points_read: u64,
    pub total_points: u64,
    pub elapsed_secs: f64,
}

fn tool_progress_emission(
    progress: ReadProgress,
    elapsed_secs: f64,
) -> (&'static str, ToolProgressEvent) {
    let event = ToolProgressEvent {
        points_read: progress.points_read,
        total_points: progress.total_points,
        elapsed_secs,
    };
    (EVENT_TOOL_PROGRESS, event)
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ToolOutput {
    pub output_path: String,
    pub point_count: u64,
    pub warnings: Vec<String>,
}

pub(crate) fn file_path_of(raw: &str) -> FilePath {
    FilePath::from_str(raw).unwrap_or_else(|e: std::convert::Infallible| match e {})
}

fn is_uri(raw: &str) -> bool {
    matches!(file_path_of(raw), FilePath::Url(_))
}

fn tool_input(app: &AppHandle, raw: &str) -> PointCloudInput {
    match file_path_of(raw) {
        FilePath::Path(path) => PointCloudInput::from(path),
        FilePath::Url(_) => {
            let app = app.clone();
            let uri = raw.to_string();
            let name = shown_name(&app, raw);
            PointCloudInput::opened_by(name, move || {
                open_uri_file(&app, &uri).map_err(std::io::Error::other)
            })
        }
    }
}

static TOOL_OUTPUT_SEQ: AtomicU64 = AtomicU64::new(0);

fn tool_output_path(
    app: &AppHandle,
    temp_dir: Option<&str>,
    stem: &str,
) -> Result<PathBuf, String> {
    let base = resolve_spill_dir(app, temp_dir)?.join("pcv-tools");
    std::fs::create_dir_all(&base)
        .map_err(|e| format!("一時フォルダを作成できなかった ({}): {e}", base.display()))?;
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = TOOL_OUTPUT_SEQ.fetch_add(1, Ordering::Relaxed);
    Ok(base.join(format!("{stem}-{nanos}-{seq}.copc.laz")))
}

fn tool_progress(app: &AppHandle) -> impl FnMut(ReadProgress) + Send + 'static {
    let app = app.clone();
    let started = Instant::now();
    move |progress: ReadProgress| {
        let (event_name, event) = tool_progress_emission(progress, started.elapsed().as_secs_f64());
        if let Err(e) = app.emit(event_name, &event) {
            log::warn!("[tool] progressイベントの送出に失敗した: {e}");
        }
    }
}

async fn run_tool<T: Send + 'static>(
    state: &ConversionState,
    work: impl FnOnce(AtomicCancel) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let job = state.begin()?;
    let cancel = AtomicCancel(job.cancel_flag());
    let result = run_blocking(move || work(cancel)).await;
    drop(job);
    result
}

#[tauri::command]
pub async fn extract_copc(
    app: AppHandle,
    path: String,
    filter: pcv_core::extract::ExtractFilter,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<ToolOutput, String> {
    let input = tool_input(&app, &path);
    let stem = tool_stem(&path, "extract");
    let output = tool_output_path(&app, temp_dir.as_deref(), &format!("{stem}-extract"))?;
    let on_progress = tool_progress(&app);
    run_tool(&state, move |cancel| {
        let summary = pcv_convert::extract::extract_path(
            input,
            &filter,
            &output,
            pcv_convert::extract::ExtractLimits::default(),
            &cancel,
            on_progress,
        )
        .map_err(|e| {
            if e.is_cancelled() {
                "キャンセルされた".to_string()
            } else {
                e.to_string()
            }
        })?;
        Ok(ToolOutput {
            output_path: output.to_string_lossy().into_owned(),
            point_count: summary.point_count,
            warnings: Vec::new(),
        })
    })
    .await
}

#[tauri::command]
pub async fn merge_copcs(
    app: AppHandle,
    paths: Vec<String>,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<ToolOutput, String> {
    if paths.len() < 2 {
        return Err("合成するレイヤーが2つ未満です".to_string());
    }
    let inputs: Vec<PointCloudInput> = paths.iter().map(|path| tool_input(&app, path)).collect();
    let output = tool_output_path(&app, temp_dir.as_deref(), "merged")?;
    let spill_dir = resolve_spill_dir(&app, temp_dir.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    let on_progress = tool_progress(&app);
    run_tool(&state, move |cancel| {
        let mut timings = ConversionStageTimings::default();
        let summary = merge::merge_paths_and_timings(
            inputs,
            &output,
            &spill_dir,
            &CopcWriterParams::default(),
            &cancel,
            on_progress,
            &mut timings,
        )
        .map_err(|e| match e {
            merge::MergeError::Write(copc_core::Error::Cancelled) => "キャンセルされた".to_string(),
            other => other.to_string(),
        })?;
        Ok(ToolOutput {
            output_path: output.to_string_lossy().into_owned(),
            point_count: summary.declared_points_total,
            warnings: summary.crs_warnings(),
        })
    })
    .await
}

const RASTER_MAX_CELLS_DESKTOP: u64 = 64_000_000;

#[derive(Default)]
pub struct RasterPreviewState {
    stores: Mutex<std::collections::HashMap<u64, Arc<pcv_core::raster::preview::CoarsePoints>>>,
    next_id: AtomicU64,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RasterPreviewOpened {
    pub id: u64,
    #[serde(flatten)]
    pub info: pcv_core::raster::preview::PreviewOpenInfo,
}

#[tauri::command]
pub async fn raster_preview_open(
    app: AppHandle,
    path: String,
    state: State<'_, ConversionState>,
    previews: State<'_, RasterPreviewState>,
) -> Result<RasterPreviewOpened, String> {
    let input = tool_input(&app, &path);
    let store = run_tool(&state, move |cancel| {
        pcv_convert::raster::read_coarse_path(
            input,
            pcv_core::raster::preview::PREVIEW_POINT_BUDGET as usize,
            &cancel,
            |_| {},
        )
        .map_err(|e| {
            if e.is_cancelled() {
                "キャンセルされた".to_string()
            } else {
                e.to_string()
            }
        })
    })
    .await?;
    let info = store.open_info();
    let id = previews.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    previews
        .stores
        .lock()
        .map_err(|_| "内部状態が壊れています".to_string())?
        .insert(id, Arc::new(store));
    Ok(RasterPreviewOpened { id, info })
}

#[tauri::command]
pub async fn raster_preview_render(
    id: u64,
    options: pcv_core::raster::preview::PreviewOptions,
    previews: State<'_, RasterPreviewState>,
) -> Result<tauri::ipc::Response, String> {
    let store = previews
        .stores
        .lock()
        .map_err(|_| "内部状態が壊れています".to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "ラスタ化のウィンドウが閉じられています".to_string())?;
    let joined = tauri::async_runtime::spawn_blocking(move || {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            store.render(&options).map(|image| image.to_bytes())
        }))
    })
    .await;
    match joined {
        Ok(Ok(Ok(bytes))) => Ok(tauri::ipc::Response::new(bytes)),
        Ok(Ok(Err(e))) => Err(e.to_string()),
        Ok(Err(panic)) => Err(format!(
            "内部エラー(panic): {}",
            panic_message(panic.as_ref())
        )),
        Err(e) => Err(format!("プレビューを作れなかった: {e}")),
    }
}

#[tauri::command]
pub fn raster_preview_close(
    id: u64,
    previews: State<'_, RasterPreviewState>,
) -> Result<(), String> {
    previews
        .stores
        .lock()
        .map_err(|_| "内部状態が壊れています".to_string())?
        .remove(&id);
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct RasterOutput {
    pub warnings: Vec<String>,
    pub geotiff_path: String,
    pub width: u32,
    pub height: u32,
}

#[tauri::command]
pub async fn rasterize_copc(
    app: AppHandle,
    path: String,
    options: pcv_core::raster::RasterOptions,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<RasterOutput, String> {
    let input = tool_input(&app, &path);
    let stem = tool_stem(&path, "raster");
    let output = tool_output_path(&app, temp_dir.as_deref(), &format!("{stem}-raster"))?;
    let geotiff_output = output.with_file_name(
        output
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| format!("{}.tif", n.trim_end_matches(".copc.laz")))
            .unwrap_or_else(|| "raster.tif".to_string()),
    );
    let on_progress = tool_progress(&app);
    run_tool(&state, move |cancel| {
        let summary = pcv_convert::raster::rasterize_path(
            input,
            options,
            RASTER_MAX_CELLS_DESKTOP,
            &geotiff_output,
            &cancel,
            on_progress,
        )
        .map_err(|e| {
            if e.is_cancelled() {
                "キャンセルされた".to_string()
            } else {
                e.to_string()
            }
        })?;
        Ok(RasterOutput {
            warnings: summary.warnings,
            geotiff_path: geotiff_output.to_string_lossy().into_owned(),
            width: summary.width,
            height: summary.height,
        })
    })
    .await
}

#[tauri::command]
pub async fn save_tool_file(
    app: AppHandle,
    source: String,
    destination: String,
) -> Result<(), String> {
    let source = PathBuf::from(source);
    let in_tools_folder = source
        .parent()
        .and_then(|p| p.file_name())
        .is_some_and(|n| n.to_str() == Some("pcv-tools"));
    if !in_tools_folder {
        return Err("ツールが作ったファイル以外は保存できません".to_string());
    }
    run_blocking(move || {
        copy_to_destination(&app, &source, &destination).map_err(|e| save_error(&destination, e))
    })
    .await
}

fn save_error(destination: &str, error: std::io::Error) -> String {
    format!("ファイルを保存できませんでした ({destination}): {error}")
}

fn copy_to_destination(app: &AppHandle, source: &Path, destination: &str) -> std::io::Result<()> {
    match file_path_of(destination) {
        FilePath::Path(path) => std::fs::copy(source, path).map(|_| ()),
        FilePath::Url(_) => {
            let mut reader = std::fs::File::open(source)?;
            let mut writer = open_uri_for_writing(app, destination)?;
            std::io::copy(&mut reader, &mut writer).map(|_| ())
        }
    }
}

fn open_uri_for_writing(app: &AppHandle, uri: &str) -> std::io::Result<std::fs::File> {
    let mut options = OpenOptions::new();
    options.write(true).truncate(true);
    app.fs().open(file_path_of(uri), options)
}

#[tauri::command]
pub async fn export_point_cloud(
    app: AppHandle,
    generation: u64,
    destination: String,
    state: State<'_, ConversionState>,
    copc: State<'_, crate::copc_state::CopcState>,
) -> Result<(), String> {
    let source = copc.export_source(generation)?;
    match file_path_of(&destination) {
        FilePath::Path(path) => export_to_file(app, generation, source, path, &state).await,
        FilePath::Url(_) => export_to_android_document(app, source, destination, &state).await,
    }
}

async fn export_to_file(
    app: AppHandle,
    generation: u64,
    source: FilePath,
    destination: PathBuf,
    state: &ConversionState,
) -> Result<(), String> {
    let source = source.into_path().map_err(|e| e.to_string())?;
    crate::export::refuse_to_save_among_conversions(
        &crate::converted_files::converted_dir(&app)?,
        &destination,
    )?;
    let report = export_progress(&app);
    run_tool(state, move |cancel| {
        let protected_files = || {
            app.state::<crate::copc_state::CopcState>()
                .files_to_protect_from(generation)
        };
        crate::export::export_file(&source, protected_files, &destination, &cancel.0, report)
    })
    .await
}

async fn export_to_android_document(
    app: AppHandle,
    source: FilePath,
    destination: String,
    state: &ConversionState,
) -> Result<(), String> {
    let report = export_progress(&app);
    run_tool(state, move |cancel| {
        let source_name = shown_name(&app, &source.to_string());
        let reader = open_for_reading(&app, source).map_err(|e| {
            format!(
                "書き出す元のファイルを読めませんでした ({}): {e}",
                source_name.display()
            )
        })?;
        crate::export::export_to_new_document(
            &source_name,
            reader,
            &shown_name(&app, &destination),
            || open_for_reading(&app, file_path_of(&destination)),
            || open_uri_for_writing(&app, &destination),
            &cancel.0,
            report,
        )
    })
    .await
}

fn export_progress(app: &AppHandle) -> impl FnMut(u64, u64) + Send + 'static {
    let mut report = tool_progress(app);
    move |copied_bytes, total_bytes| {
        report(ReadProgress {
            points_read: copied_bytes,
            total_points: total_bytes,
        });
    }
}

fn shown_name(app: &AppHandle, location: &str) -> PathBuf {
    let name = app.path().file_name(location);
    PathBuf::from(name.unwrap_or_else(|| location.to_string()))
}

fn open_for_reading(app: &AppHandle, location: FilePath) -> std::io::Result<std::fs::File> {
    let mut options = OpenOptions::new();
    options.read(true);
    app.fs().open(location, options)
}

#[tauri::command]
pub async fn save_text_file(
    app: AppHandle,
    destination: String,
    text: String,
) -> Result<(), String> {
    run_blocking(move || {
        if !is_uri(&destination) {
            return write_text_file(&destination, &text);
        }
        open_uri_for_writing(&app, &destination)
            .and_then(|mut file| file.write_all(text.as_bytes()))
            .map_err(|e| save_error(&destination, e))
    })
    .await
}

fn write_text_file(destination: &str, text: &str) -> Result<(), String> {
    std::fs::write(destination, text.as_bytes()).map_err(|e| save_error(destination, e))
}

#[tauri::command]
pub async fn compute_section_line(
    app: AppHandle,
    generation: u64,
    line: pcv_core::profile::SectionLine,
    request: pcv_core::section_line::SectionLineRequest,
    state: State<'_, ConversionState>,
    copc: State<'_, crate::copc_state::CopcState>,
) -> Result<tauri::ipc::Response, String> {
    let pool = copc.pool_of(generation)?;
    let params = request.to_params(pcv_core::section_line::DEFAULT_SECTION_LINE_CELL_CAP);
    let mut report = tool_progress(&app);
    let bytes = run_tool(&state, move |cancel| {
        let result = pool.run_with_file(|file| {
            pcv_core::section_line::compute_section_line(file, &line, &params, &mut |fraction| {
                report(ReadProgress {
                    points_read: (fraction * 1000.0) as u64,
                    total_points: 1000,
                });
                !cancel.0.load(Ordering::Relaxed)
            })
        })?;
        result.map_err(|e| e.to_string())
    })
    .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

fn tool_stem(path: &str, fallback: &str) -> String {
    if is_uri(path) {
        return fallback.to_string();
    }
    Path::new(path)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| {
            n.trim_end_matches(".laz")
                .trim_end_matches(".copc")
                .to_string()
        })
        .unwrap_or_else(|| fallback.to_string())
}

fn thin_filter_error_text(e: pcv_convert::thin_filter::ThinFilterError) -> String {
    if e.is_cancelled() {
        "キャンセルされた".to_string()
    } else {
        e.to_string()
    }
}

#[tauri::command]
pub async fn thin_copc(
    app: AppHandle,
    path: String,
    request: pcv_core::thin_filter_job::ThinRequest,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<ToolOutput, String> {
    let input = tool_input(&app, &path);
    let stem = tool_stem(&path, "thin");
    let output = tool_output_path(&app, temp_dir.as_deref(), &format!("{stem}-thin"))?;
    let spill_dir = resolve_spill_dir(&app, temp_dir.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    let on_progress = tool_progress(&app);
    run_tool(&state, move |cancel| {
        let mut timings = ConversionStageTimings::default();
        let summary = pcv_convert::thin_filter::thin_path(
            input,
            &request.settings(),
            &pcv_convert::thin_filter::TilingParams::default(),
            &output,
            &spill_dir,
            &CopcWriterParams::default(),
            &cancel,
            on_progress,
            &mut timings,
        )
        .map_err(thin_filter_error_text)?;
        Ok(ToolOutput {
            output_path: output.to_string_lossy().into_owned(),
            point_count: summary.kept_points,
            warnings: Vec::new(),
        })
    })
    .await
}

#[tauri::command]
pub async fn filter_copc(
    app: AppHandle,
    path: String,
    request: pcv_core::thin_filter_job::FilterRequest,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<ToolOutput, String> {
    use pcv_convert::thin_filter::OutlierFilter;
    use pcv_core::thin_filter_job::JobMode;
    let input = tool_input(&app, &path);
    let filter = match JobMode::from(request) {
        JobMode::Ror(s) => OutlierFilter::Ror(s),
        JobMode::Sor(s) => OutlierFilter::Sor(s),
        JobMode::Thin(_) => return Err("フィルタの指定が正しくありません".to_string()),
    };
    let stem = tool_stem(&path, "filter");
    let output = tool_output_path(&app, temp_dir.as_deref(), &format!("{stem}-filter"))?;
    let spill_dir = resolve_spill_dir(&app, temp_dir.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    let on_progress = tool_progress(&app);
    run_tool(&state, move |cancel| {
        let mut timings = ConversionStageTimings::default();
        let summary = pcv_convert::thin_filter::filter_path(
            input,
            &filter,
            &pcv_convert::thin_filter::TilingParams::default(),
            &output,
            &spill_dir,
            &CopcWriterParams::default(),
            &cancel,
            on_progress,
            &mut timings,
        )
        .map_err(thin_filter_error_text)?;
        Ok(ToolOutput {
            output_path: output.to_string_lossy().into_owned(),
            point_count: summary.kept_points,
            warnings: Vec::new(),
        })
    })
    .await
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DtmOutput {
    pub output_path: String,
    pub point_count: u64,
    pub warnings: Vec<String>,
    pub geotiff_path: Option<String>,
    pub landxml_path: Option<String>,
    pub width: u32,
    pub height: u32,
    pub cell_size: f64,
    pub tin_points: u64,
    pub tin_triangles: u64,
    pub ground_points: u64,
}

#[tauri::command]
pub async fn dtm_copc(
    app: AppHandle,
    path: String,
    request: pcv_core::dtm::DtmRequest,
    temp_dir: Option<String>,
    state: State<'_, ConversionState>,
) -> Result<DtmOutput, String> {
    let input = tool_input(&app, &path);
    let stem = tool_stem(&path, "dtm");
    let copc = tool_output_path(&app, temp_dir.as_deref(), &format!("{stem}-dtm"))?;
    let beside = |extension: &str| {
        copc.with_file_name(
            copc.file_name()
                .and_then(|n| n.to_str())
                .map(|n| format!("{}.{extension}", n.trim_end_matches(".copc.laz")))
                .unwrap_or_else(|| format!("dtm.{extension}")),
        )
    };
    let outputs = pcv_convert::dtm::DtmOutputs {
        geotiff: beside("tif"),
        landxml: beside("xml"),
        copc,
    };
    let spill_dir = resolve_spill_dir(&app, temp_dir.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    let on_progress = tool_progress(&app);
    let unix_seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    run_tool(&state, move |cancel| {
        let summary = pcv_convert::dtm::dtm_path_desktop(
            input,
            request,
            &outputs,
            &spill_dir,
            unix_seconds,
            &cancel,
            on_progress,
        )
        .map_err(|e| {
            if e.is_cancelled() {
                "キャンセルされた".to_string()
            } else {
                e.to_string()
            }
        })?;
        let path_if = |wanted: bool, p: &Path| wanted.then(|| p.to_string_lossy().into_owned());
        Ok(DtmOutput {
            output_path: outputs.copc.to_string_lossy().into_owned(),
            point_count: summary.point_count,
            warnings: summary.warnings,
            geotiff_path: path_if(request.output.geotiff, &outputs.geotiff),
            landxml_path: path_if(request.output.landxml, &outputs.landxml),
            width: summary.width,
            height: summary.height,
            cell_size: summary.cell_size,
            tin_points: summary.tin_points as u64,
            tin_triangles: summary.tin_triangles as u64,
            ground_points: summary.ground_points,
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_while_saving_becomes_an_error() {
        let result: Result<(), String> =
            tauri::async_runtime::block_on(run_blocking(|| panic!("no file descriptor")));
        assert!(result.unwrap_err().contains("no file descriptor"));
    }
    use crate::conversion::{ConversionProgressEvent, EVENT_PROGRESS};

    #[test]
    fn tool_progress_goes_out_on_its_own_event_name() {
        assert_eq!(EVENT_TOOL_PROGRESS, "tool-progress");
        assert_ne!(EVENT_TOOL_PROGRESS, EVENT_PROGRESS);
    }

    #[test]
    fn tool_progress_emission_names_the_tool_progress_event_not_the_conversion_one() {
        let progress = ReadProgress {
            points_read: 1,
            total_points: 2,
        };
        let (event_name, _) = tool_progress_emission(progress, 0.0);
        assert_eq!(event_name, "tool-progress");
        assert_ne!(event_name, EVENT_PROGRESS);
    }

    #[test]
    fn tool_progress_event_carries_the_same_values_as_a_conversion_reading_event() {
        let progress = ReadProgress {
            points_read: 1_234,
            total_points: 5_000_000_000,
        };
        let tool = serde_json::to_value(tool_progress_emission(progress, 2.5).1).unwrap();
        let reading = serde_json::to_value(ConversionProgressEvent::Reading {
            points_read: 1_234,
            total_points: 5_000_000_000,
            elapsed_secs: 2.5,
        })
        .unwrap();
        let mut reading_without_phase = reading.as_object().unwrap().clone();
        assert_eq!(
            reading_without_phase.remove("phase"),
            Some(serde_json::json!("reading"))
        );
        assert_eq!(tool, serde_json::Value::Object(reading_without_phase));
    }

    #[test]
    fn tool_progress_event_is_serialized_with_the_field_names_the_frontend_reads() {
        let progress = ReadProgress {
            points_read: 7,
            total_points: 10,
        };
        assert_eq!(
            serde_json::to_value(tool_progress_emission(progress, 0.25).1).unwrap(),
            serde_json::json!({ "points_read": 7, "total_points": 10, "elapsed_secs": 0.25 })
        );
    }

    #[test]
    fn a_content_uri_is_told_apart_from_a_windows_or_unix_path() {
        assert!(is_uri(
            "content://com.android.providers.media.documents/document/msf%3A37"
        ));
        assert!(!is_uri("C:\\survey\\town.copc.laz"));
        assert!(!is_uri("/data/user/0/app/cache/pcv-tools/town.copc.laz"));
    }

    #[test]
    fn the_output_of_a_content_uri_is_not_named_after_the_encoded_uri() {
        let uri = "content://provider/document/primary%3ADownload%2F%E6%B8%8B%E8%B0%B7.copc.laz";
        assert_eq!(tool_stem(uri, "thin"), "thin");
        assert_eq!(tool_stem("/survey/town.copc.laz", "thin"), "town");
    }

    #[test]
    fn write_text_file_writes_the_text_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("line.csv");
        write_text_file(path.to_str().unwrap(), "s,z\r\n1.000,2.000\r\n").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"s,z\r\n1.000,2.000\r\n");
    }

    #[test]
    fn write_text_file_reports_a_missing_folder() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("no-such-folder").join("line.csv");
        let err = write_text_file(path.to_str().unwrap(), "x").unwrap_err();
        assert!(err.contains("ファイルを保存できませんでした"));
    }
}
