use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use copc_writer::CopcWriterParams;
use pcv_convert::import::{self, SourceFormat};
use pcv_convert::merge;
use pcv_convert::source_kind::{self, SourceKind};
use pcv_convert::stage_timings::ConversionStageTimings;
use pcv_convert::streaming::{convert_and_timings_with_preview, AtomicCancel, ReadProgress};
use pcv_convert::{cache, disk_space, output_path};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::blocking::run_blocking;
use crate::conversion_preview::{next_conversion_id, PreviewEvent, PreviewSession, PreviewState};
use crate::converted_files::converted_dir;
use crate::copc_state::CopcState;

pub const EVENT_PROGRESS: &str = "conversion-progress";
pub const EVENT_DONE: &str = "conversion-done";
pub const EVENT_FAILED: &str = "conversion-failed";
pub const EVENT_PREVIEW: &str = "conversion-preview";

#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "phase", rename_all = "snake_case")]
pub enum ConversionProgressEvent {
    Reading {
        points_read: u64,
        total_points: u64,
        elapsed_secs: f64,
    },
    PostProcessing {
        elapsed_secs: f64,
    },
}

#[derive(Debug, Clone, Copy, serde::Serialize)]
pub struct ConversionStageBreakdownDto {
    pub source_read_and_decode_secs: f64,
    pub spill_write_secs: f64,
    pub lod_index_build_secs: f64,
    pub node_compression_secs: f64,
    pub header_and_hierarchy_write_secs: f64,
    pub total_secs: f64,
    pub opfs_io_secs: Option<f64>,
    pub opfs_read_at_calls: Option<u64>,
    pub opfs_cache_hits: Option<u64>,
    pub opfs_cache_misses: Option<u64>,
    pub opfs_bytes_read_from_opfs: Option<u64>,
    pub opfs_read_secs: Option<f64>,
    pub opfs_seq_read_calls: Option<u64>,
    pub opfs_seq_read_secs: Option<f64>,
    pub point_count: u64,
    pub file_size_bytes: u64,
    pub input_file_count: u64,
}

impl ConversionStageBreakdownDto {
    fn new(
        timings: ConversionStageTimings,
        point_count: u64,
        file_size_bytes: u64,
        input_file_count: u64,
    ) -> Self {
        Self {
            source_read_and_decode_secs: timings.source_read_and_decode.as_secs_f64(),
            spill_write_secs: timings.spill_write.as_secs_f64(),
            lod_index_build_secs: timings.lod_index_build.as_secs_f64(),
            node_compression_secs: timings.node_compression.as_secs_f64(),
            header_and_hierarchy_write_secs: timings.header_and_hierarchy_write.as_secs_f64(),
            total_secs: timings.total().as_secs_f64(),
            opfs_io_secs: None,
            opfs_read_at_calls: None,
            opfs_cache_hits: None,
            opfs_cache_misses: None,
            opfs_bytes_read_from_opfs: None,
            opfs_read_secs: None,
            opfs_seq_read_calls: None,
            opfs_seq_read_secs: None,
            point_count,
            file_size_bytes,
            input_file_count,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ConversionDoneEvent {
    pub output_path: String,
    pub source_format: String,
    pub stage_timings: ConversionStageBreakdownDto,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ConversionFailedEvent {
    pub message: String,
    pub cancelled: bool,
}

type RunningSlot = Arc<Mutex<Option<Arc<AtomicBool>>>>;

pub const BUSY_MESSAGE: &str = "別の変換またはツールの処理が進行中です";

#[derive(Default)]
pub struct ConversionState(RunningSlot);

pub struct RunningJob {
    slot: RunningSlot,
    cancel_flag: Arc<AtomicBool>,
}

impl ConversionState {
    pub fn begin(&self) -> Result<RunningJob, String> {
        let mut running = self
            .0
            .lock()
            .map_err(|_| "内部状態が壊れています".to_string())?;
        if running.is_some() {
            return Err(BUSY_MESSAGE.to_string());
        }
        let cancel_flag = Arc::new(AtomicBool::new(false));
        *running = Some(cancel_flag.clone());
        Ok(RunningJob {
            slot: self.0.clone(),
            cancel_flag,
        })
    }

    pub fn cancel(&self) -> Result<(), String> {
        let running = self
            .0
            .lock()
            .map_err(|_| "内部状態が壊れています".to_string())?;
        match running.as_ref() {
            Some(flag) => {
                flag.store(true, Ordering::Relaxed);
                Ok(())
            }
            None => Err("進行中の変換が無い".to_string()),
        }
    }
}

impl RunningJob {
    pub fn cancel_flag(&self) -> Arc<AtomicBool> {
        self.cancel_flag.clone()
    }
}

impl Drop for RunningJob {
    fn drop(&mut self) {
        if let Ok(mut running) = self.slot.lock() {
            if running
                .as_ref()
                .is_some_and(|flag| Arc::ptr_eq(flag, &self.cancel_flag))
            {
                *running = None;
            }
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ConversionOutcome {
    AlreadyCopc {
        path: String,
    },
    Cached {
        output_path: String,
    },
    InsufficientSpace {
        required_bytes: u64,
        available_bytes: u64,
    },
    Converting {
        conversion_id: u64,
    },
}

pub fn redirect_os_temp_dir(dir: &Path) {
    // SAFETY: Windows allows this from any thread; elsewhere std locks its own environment access, and we know of no C library here that calls getenv while a command runs.
    unsafe {
        if cfg!(windows) {
            std::env::set_var("TMP", dir);
            std::env::set_var("TEMP", dir);
        } else {
            std::env::set_var("TMPDIR", dir);
        }
    }
}

#[tauri::command]
pub fn supports_custom_temp_dir() -> bool {
    !cfg!(target_os = "android")
}

#[tauri::command]
pub fn cancel_las_conversion(state: State<ConversionState>) -> Result<(), String> {
    state.cancel()
}

#[tauri::command]
pub async fn start_las_conversion(
    app: AppHandle,
    path: String,
    temp_dir: Option<String>,
) -> Result<ConversionOutcome, String> {
    run_blocking(move || check_and_start_one(app, path, temp_dir)).await
}

#[tauri::command]
pub async fn start_multi_las_conversion(
    app: AppHandle,
    paths: Vec<String>,
    temp_dir: Option<String>,
) -> Result<ConversionOutcome, String> {
    run_blocking(move || check_and_start_merge(app, paths, temp_dir)).await
}

fn check_and_start_one(
    app: AppHandle,
    path: String,
    temp_dir: Option<String>,
) -> Result<ConversionOutcome, String> {
    let state = app.state::<ConversionState>();
    match FilePath::from_str(&path).unwrap_or_else(|e: std::convert::Infallible| match e {}) {
        FilePath::Path(source_path) => {
            let file = std::fs::File::open(&source_path)
                .map_err(|e| format!("ファイルを開けなかった ({}): {e}", source_path.display()))?;
            let source_path_for_convert = source_path.clone();
            decide_and_start(
                &app,
                &path,
                &source_path,
                file,
                temp_dir,
                &state,
                move || {
                    std::fs::File::open(&source_path_for_convert)
                        .map_err(|e| format!("ファイルを開けなかった: {e}"))
                },
            )
        }
        FilePath::Url(_) => {
            let file = open_uri_file(&app, &path)?;
            let app_for_convert = app.clone();
            let uri_for_convert = path.clone();
            decide_and_start(
                &app,
                &path,
                Path::new(&path),
                file,
                temp_dir,
                &state,
                move || open_uri_file(&app_for_convert, &uri_for_convert),
            )
        }
    }
}

fn check_and_start_merge(
    app: AppHandle,
    paths: Vec<String>,
    temp_dir: Option<String>,
) -> Result<ConversionOutcome, String> {
    if paths.len() == 1 {
        return check_and_start_one(app, paths[0].clone(), temp_dir);
    }
    if paths.is_empty() {
        return Err("ファイルが選択されていない".to_string());
    }

    let mut fs_paths: Vec<PathBuf> = Vec::with_capacity(paths.len());
    for raw in &paths {
        match FilePath::from_str(raw).unwrap_or_else(|e: std::convert::Infallible| match e {}) {
            FilePath::Path(p) => fs_paths.push(p),
            FilePath::Url(_) => {
                return Err(format!(
                    "複数ファイルの選択はこの環境(Android等のcontent:// URI)では未対応: {raw}"
                ));
            }
        }
    }
    fs_paths.sort();

    let fingerprint = cache::multi_fingerprint_of_paths(&fs_paths)
        .map_err(|e| format!("入力ファイルの情報取得に失敗した: {e}"))?;

    let sorted_names: Vec<String> = fs_paths
        .iter()
        .map(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("input")
                .to_string()
        })
        .collect();

    let converted_dir = converted_dir(&app)?;
    let output_path = output_path_of_merge(
        &app.state::<CopcState>(),
        &fs_paths,
        &sorted_names,
        &converted_dir,
    )?;

    if cache::can_reuse_merge(&output_path, fingerprint) {
        return Ok(ConversionOutcome::Cached {
            output_path: output_path.to_string_lossy().into_owned(),
        });
    }

    let job = app.state::<ConversionState>().begin()?;
    let spill_dir = resolve_spill_dir(&app, temp_dir.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    std::fs::create_dir_all(&spill_dir).map_err(|e| {
        format!(
            "一時ディレクトリを作成できなかった ({}): {e}",
            spill_dir.display()
        )
    })?;

    let available = disk_space::free_bytes_at(&spill_dir)
        .map_err(|e| format!("空き容量を確認できなかった ({}): {e}", spill_dir.display()))?;
    if !disk_space::has_enough_free_space(fingerprint.total_bytes, available) {
        return Ok(ConversionOutcome::InsufficientSpace {
            required_bytes: disk_space::required_free_bytes(fingerprint.total_bytes),
            available_bytes: available,
        });
    }

    create_folder_of_the_output(&output_path)?;
    require_room_for_the_output(&output_path, fingerprint.total_bytes)?;

    let app_for_thread = app.clone();
    spawn_guarded_conversion(app.clone(), move || {
        let cancel_flag = job.cancel_flag();
        run_merge_conversion_thread(
            app_for_thread,
            fs_paths,
            output_path,
            spill_dir,
            fingerprint,
            cancel_flag,
        );
        drop(job);
    });

    Ok(ConversionOutcome::Converting {
        conversion_id: next_conversion_id(),
    })
}

fn create_folder_of_the_output(output: &Path) -> Result<(), String> {
    let Some(folder) = output.parent() else {
        return Ok(());
    };
    std::fs::create_dir_all(folder).map_err(|e| {
        format!(
            "変換結果のフォルダを作成できなかった ({}): {e}",
            folder.display()
        )
    })
}

fn require_room_for_the_output(output: &Path, input_len: u64) -> Result<(), String> {
    let available = disk_space::free_bytes_at(output)
        .map_err(|e| format!("空き容量を確認できなかった ({}): {e}", output.display()))?;
    refuse_when_the_output_does_not_fit(input_len, available)
}

fn refuse_when_the_output_does_not_fit(input_len: u64, available: u64) -> Result<(), String> {
    let required = disk_space::required_output_bytes(input_len);
    if available >= required {
        return Ok(());
    }
    let gib = |bytes: u64| bytes as f64 / 1024f64.powi(3);
    Err(format!(
        "変換結果を置く場所の空き容量が足りません(必要: 約{:.1}GiB、空き: 約{:.1}GiB)。設定の「保存領域」で変換結果を消すと空きます。",
        gib(required),
        gib(available)
    ))
}

pub(crate) fn output_path_of_conversion(
    copc: &CopcState,
    source: &Path,
    converted_dir: &Path,
) -> Result<PathBuf, String> {
    let output = output_path::resolve_output_path(source, converted_dir)
        .map_err(|e| format!("出力先の決定に失敗した: {e}"))?;
    copc.remember_conversion(&output, &[source.to_path_buf()])?;
    Ok(output)
}

pub(crate) fn output_path_of_merge(
    copc: &CopcState,
    sources: &[PathBuf],
    sorted_names: &[String],
    converted_dir: &Path,
) -> Result<PathBuf, String> {
    let output = output_path::resolve_multi_output_path(sorted_names, converted_dir)
        .map_err(|e| format!("出力先の決定に失敗した: {e}"))?;
    copc.remember_conversion(&output, sources)?;
    Ok(output)
}

fn run_merge_conversion_thread(
    app: AppHandle,
    paths: Vec<PathBuf>,
    output_path: PathBuf,
    spill_dir: PathBuf,
    fingerprint: cache::MultiSourceFingerprint,
    cancel_flag: Arc<AtomicBool>,
) {
    let input_file_count = paths.len() as u64;
    let started = Instant::now();
    let app_for_progress = app.clone();
    let points_read_for_breakdown = Arc::new(AtomicU64::new(0));
    let points_read_for_breakdown_in_closure = points_read_for_breakdown.clone();
    let on_progress = move |progress: ReadProgress| {
        points_read_for_breakdown_in_closure.store(progress.points_read, Ordering::Relaxed);
        let event = ConversionProgressEvent::Reading {
            points_read: progress.points_read,
            total_points: progress.total_points,
            elapsed_secs: started.elapsed().as_secs_f64(),
        };
        if let Err(e) = app_for_progress.emit(EVENT_PROGRESS, &event) {
            log::warn!("[conversion] progressイベントの送出に失敗した(マージ): {e}");
        }
        if progress.points_read == progress.total_points {
            let event = ConversionProgressEvent::PostProcessing {
                elapsed_secs: started.elapsed().as_secs_f64(),
            };
            if let Err(e) = app_for_progress.emit(EVENT_PROGRESS, &event) {
                log::warn!("[conversion] progressイベントの送出に失敗した(マージ): {e}");
            }
        }
    };

    let cancel = AtomicCancel(cancel_flag);
    let mut timings = ConversionStageTimings::default();
    let result = merge_by_format(
        paths,
        &output_path,
        &spill_dir,
        &cancel,
        on_progress,
        &mut timings,
    );

    match result {
        Ok(merged) => {
            if let Err(e) = cache::write_multi_sidecar(&output_path, fingerprint) {
                log::warn!(
                    "[conversion] キャッシュ情報の保存に失敗した(次回は再変換される、マージ): {e}"
                );
            }
            log::info!("[conversion] マージ完了: {}", output_path.display());
            let point_count = points_read_for_breakdown.load(Ordering::Relaxed);
            let event = ConversionDoneEvent {
                output_path: output_path.to_string_lossy().into_owned(),
                source_format: merged.source_format.to_string(),
                stage_timings: ConversionStageBreakdownDto::new(
                    timings,
                    point_count,
                    fingerprint.total_bytes,
                    input_file_count,
                ),
                warnings: merged.warnings,
            };
            if let Err(e) = app.emit(EVENT_DONE, &event) {
                log::warn!("[conversion] done イベントの送出に失敗した(マージ): {e}");
            }
        }
        Err(failure) if failure.cancelled => {
            log::info!(
                "[conversion] マージがキャンセルされた: {}",
                output_path.display()
            );
            emit_failed(&app, "キャンセルされた".to_string(), true);
        }
        Err(failure) => {
            log::error!("[conversion] マージに失敗した: {}", failure.message);
            emit_failed(&app, failure.message, false);
        }
    }
}

struct MergedOutcome {
    source_format: &'static str,
    warnings: Vec<String>,
}

struct MergeFailure {
    message: String,
    cancelled: bool,
}

fn merge_by_format(
    paths: Vec<PathBuf>,
    output_path: &Path,
    spill_dir: &Path,
    cancel: &AtomicCancel,
    on_progress: impl FnMut(ReadProgress),
    timings: &mut ConversionStageTimings,
) -> Result<MergedOutcome, MergeFailure> {
    let params = CopcWriterParams::default();
    if paths.iter().all(|p| import::merge::is_las_or_laz(p)) {
        return match merge::merge_paths_and_timings(
            paths,
            output_path,
            spill_dir,
            &params,
            cancel,
            on_progress,
            timings,
        ) {
            Ok(summary) => Ok(MergedOutcome {
                source_format: "las/laz(複数ファイル)",
                warnings: summary.crs_warnings(),
            }),
            Err(e) => Err(MergeFailure {
                cancelled: matches!(e, merge::MergeError::Write(copc_core::Error::Cancelled)),
                message: e.to_string(),
            }),
        };
    }
    match import::merge::convert_paths_to_copc_and_timings(
        &paths,
        output_path,
        spill_dir,
        &params,
        cancel,
        on_progress,
        timings,
    ) {
        Ok(summary) => Ok(MergedOutcome {
            source_format: "複数ファイル(形式混在)",
            warnings: summary.warnings,
        }),
        Err(e) => Err(MergeFailure {
            cancelled: matches!(e, import::ImportError::Copc(copc_core::Error::Cancelled)),
            message: e.to_string(),
        }),
    }
}

pub(crate) fn open_uri_file<R: Runtime>(
    app: &AppHandle<R>,
    uri: &str,
) -> Result<std::fs::File, String> {
    let file_path = FilePath::from_str(uri)
        .unwrap_or_else(|infallible: std::convert::Infallible| match infallible {});
    let mut open_options = OpenOptions::new();
    open_options.read(true);
    app.fs()
        .open(file_path, open_options)
        .map_err(|e| format!("URIを開けなかった ({uri}): {e}"))
}

fn decide_and_start(
    app: &AppHandle,
    display_path: &str,
    path_for_naming: &Path,
    probe_file: std::fs::File,
    temp_dir_override: Option<String>,
    state: &ConversionState,
    open_for_convert: impl FnOnce() -> Result<std::fs::File, String> + Send + 'static,
) -> Result<ConversionOutcome, String> {
    let source_fingerprint = cache::fingerprint_of_file(&probe_file)
        .map_err(|e| format!("ファイル情報の取得に失敗した ({display_path}): {e}"))?;
    let input_len = source_fingerprint.len;

    let import_format = match source_kind::identify(path_for_naming, probe_file)
        .map_err(|e| format!("ヘッダーの読み取りに失敗した ({display_path}): {e}"))?
    {
        SourceKind::Copc => {
            return Ok(ConversionOutcome::AlreadyCopc {
                path: display_path.to_string(),
            });
        }
        SourceKind::LasOrLaz => None,
        SourceKind::Import(format) => Some(format),
    };

    let converted_dir = converted_dir(app)?;
    let output_path =
        output_path_of_conversion(&app.state::<CopcState>(), path_for_naming, &converted_dir)?;

    if cache::can_reuse(&output_path, source_fingerprint) {
        return Ok(ConversionOutcome::Cached {
            output_path: output_path.to_string_lossy().into_owned(),
        });
    }

    let job = state.begin()?;
    let spill_dir = resolve_spill_dir(app, temp_dir_override.as_deref())?;
    redirect_os_temp_dir(&spill_dir);
    std::fs::create_dir_all(&spill_dir).map_err(|e| {
        format!(
            "一時ディレクトリを作成できなかった ({}): {e}",
            spill_dir.display()
        )
    })?;

    let available = disk_space::free_bytes_at(&spill_dir)
        .map_err(|e| format!("空き容量を確認できなかった ({}): {e}", spill_dir.display()))?;
    if !disk_space::has_enough_free_space(input_len, available) {
        return Ok(ConversionOutcome::InsufficientSpace {
            required_bytes: disk_space::required_free_bytes(input_len),
            available_bytes: available,
        });
    }

    create_folder_of_the_output(&output_path)?;
    require_room_for_the_output(&output_path, input_len)?;

    let conversion_id = next_conversion_id();

    let source_format_label = path_for_naming
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_else(|| "(不明)".to_string());

    let app_for_thread = app.clone();
    let output_for_thread = output_path.clone();
    spawn_guarded_conversion(app.clone(), move || {
        let cancel_flag = job.cancel_flag();
        run_conversion_thread(
            app_for_thread,
            open_for_convert,
            output_for_thread,
            spill_dir,
            source_fingerprint,
            cancel_flag,
            import_format,
            source_format_label,
            conversion_id,
        );
        drop(job);
    });

    Ok(ConversionOutcome::Converting { conversion_id })
}

pub fn resolve_spill_dir(
    app: &AppHandle,
    temp_dir_override: Option<&str>,
) -> Result<PathBuf, String> {
    if let Some(dir) = temp_dir_override {
        if !dir.trim().is_empty() {
            return Ok(PathBuf::from(dir));
        }
    }
    if cfg!(target_os = "android") {
        return app
            .path()
            .app_cache_dir()
            .map(|dir| dir.join("convert-tmp"))
            .map_err(|e| format!("アプリのキャッシュディレクトリを取得できなかった: {e}"));
    }
    Ok(std::env::temp_dir())
}

#[allow(clippy::too_many_arguments)]
fn run_conversion_thread(
    app: AppHandle,
    open_for_convert: impl FnOnce() -> Result<std::fs::File, String>,
    output_path: PathBuf,
    spill_dir: PathBuf,
    source_fingerprint: cache::SourceFingerprint,
    cancel_flag: Arc<AtomicBool>,
    import_format: Option<SourceFormat>,
    source_format_label: String,
    conversion_id: u64,
) {
    let file = match open_for_convert() {
        Ok(file) => file,
        Err(message) => {
            emit_failed(&app, message, false);
            return;
        }
    };
    let input_len = source_fingerprint.len;

    let started = Instant::now();
    let app_for_progress = app.clone();
    let points_read_for_breakdown = Arc::new(AtomicU64::new(0));
    let points_read_for_breakdown_in_closure = points_read_for_breakdown.clone();
    let on_progress = move |progress: ReadProgress| {
        points_read_for_breakdown_in_closure.store(progress.points_read, Ordering::Relaxed);
        let event = ConversionProgressEvent::Reading {
            points_read: progress.points_read,
            total_points: progress.total_points,
            elapsed_secs: started.elapsed().as_secs_f64(),
        };
        if let Err(e) = app_for_progress.emit(EVENT_PROGRESS, &event) {
            log::warn!("[conversion] progressイベントの送出に失敗した: {e}");
        }
        if progress.points_read == progress.total_points {
            let event = ConversionProgressEvent::PostProcessing {
                elapsed_secs: started.elapsed().as_secs_f64(),
            };
            if let Err(e) = app_for_progress.emit(EVENT_PROGRESS, &event) {
                log::warn!("[conversion] progress イベントの送出に失敗した: {e}");
            }
        }
    };

    let cancel = AtomicCancel(cancel_flag.clone());
    let mut timings = ConversionStageTimings::default();
    let mut point_count: u64 = 0;
    let result: copc_core::Result<()> = match import_format {
        None => {
            let preview = start_preview_session(&app, conversion_id, cancel_flag);
            let result = convert_and_timings_with_preview(
                BufReader::new(file),
                &output_path,
                &spill_dir,
                &CopcWriterParams::default(),
                &cancel,
                on_progress,
                preview.as_ref().map(PreviewSession::feed),
                &mut timings,
            );
            if let Some(preview) = preview {
                preview.finish();
            }
            result
        }
        Some(format) => import::convert_to_copc_and_timings(
            BufReader::new(file),
            format,
            &output_path,
            &spill_dir,
            &CopcWriterParams::default(),
            &cancel,
            None,
            on_progress,
            &mut timings,
        )
        .map(|summary| {
            point_count = summary.point_count;
        })
        .map_err(copc_core::Error::from),
    };

    if import_format.is_none() {
        point_count = points_read_for_breakdown.load(Ordering::Relaxed);
    }

    match result {
        Ok(()) => {
            if let Err(e) = cache::write_sidecar(&output_path, source_fingerprint) {
                log::warn!("[conversion] キャッシュ情報の保存に失敗した(次回は再変換される): {e}");
            }
            log::info!("[conversion] 変換完了: {}", output_path.display());
            let event = ConversionDoneEvent {
                output_path: output_path.to_string_lossy().into_owned(),
                source_format: source_format_label,
                stage_timings: ConversionStageBreakdownDto::new(timings, point_count, input_len, 1),
                warnings: Vec::new(),
            };
            if let Err(e) = app.emit(EVENT_DONE, &event) {
                log::warn!("[conversion] done イベントの送出に失敗した: {e}");
            }
        }
        Err(copc_core::Error::Cancelled) => {
            log::info!("[conversion] キャンセルされた: {}", output_path.display());
            emit_failed(&app, "キャンセルされた".to_string(), true);
        }
        Err(e) => {
            log::error!("[conversion] 変換に失敗した: {e}");
            emit_failed(&app, e.to_string(), false);
        }
    }
}

fn start_preview_session(
    app: &AppHandle,
    conversion_id: u64,
    cancel_flag: Arc<AtomicBool>,
) -> Option<PreviewSession> {
    let app_for_emit = app.clone();
    let state = app.state::<PreviewState>();
    match PreviewSession::start(&state, conversion_id, cancel_flag, move |event| {
        emit_preview(&app_for_emit, &event)
    }) {
        Ok(session) => Some(session),
        Err(e) => {
            log::warn!("[conversion] 下見を始められなかった(下見なしで変換する): {e}");
            None
        }
    }
}

fn emit_preview(app: &AppHandle, event: &PreviewEvent) {
    if let Err(e) = app.emit(EVENT_PREVIEW, event) {
        log::warn!("[conversion] preview イベントの送出に失敗した: {e}");
    }
}

fn spawn_guarded_conversion(app: AppHandle, work: impl FnOnce() + Send + 'static) {
    std::thread::spawn(move || {
        run_guarded(work, |message| emit_failed(&app, message, false));
    });
}

fn run_guarded(work: impl FnOnce(), on_panic: impl FnOnce(String)) -> bool {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)) {
        Ok(()) => true,
        Err(panic) => {
            let message = panic_message(panic.as_ref());
            log::error!("[conversion] thread panicked: {message}");
            on_panic(format!("内部エラー(panic): {message}"));
            false
        }
    }
}

pub fn panic_message(panic: &(dyn std::any::Any + Send)) -> String {
    panic
        .downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| panic.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "(本文なし)".to_string())
}

fn emit_failed(app: &AppHandle, message: String, cancelled: bool) {
    let event = ConversionFailedEvent { message, cancelled };
    if let Err(e) = app.emit(EVENT_FAILED, &event) {
        log::warn!("[conversion] failed イベントの送出に失敗した: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_conversion_starts_only_when_its_output_fits() {
        assert_eq!(refuse_when_the_output_does_not_fit(100, 200), Ok(()));
        let error = refuse_when_the_output_does_not_fit(100, 199).unwrap_err();
        assert!(error.contains("変換結果を置く場所"), "{error}");
    }

    #[test]
    fn the_folder_of_the_output_is_created_again_when_it_was_removed() {
        let dir = tempfile::tempdir().unwrap();
        let output = dir.path().join("0123456789abcdef").join("a.copc.laz");

        create_folder_of_the_output(&output).unwrap();

        std::fs::write(&output, b"converted").unwrap();
    }

    #[test]
    fn run_guarded_does_not_report_when_work_finishes() {
        let mut reported = None;
        let finished = run_guarded(|| {}, |m| reported = Some(m));
        assert!(finished);
        assert!(reported.is_none());
    }

    #[test]
    fn run_guarded_reports_a_str_panic() {
        let mut reported = None;
        let finished = run_guarded(|| panic!("boom"), |m| reported = Some(m));
        assert!(!finished);
        assert_eq!(reported.as_deref(), Some("内部エラー(panic): boom"));
    }

    #[test]
    fn a_second_job_is_refused_while_one_is_running() {
        let state = ConversionState::default();
        let _running = state.begin().expect("first job starts");
        assert_eq!(state.begin().err().as_deref(), Some(BUSY_MESSAGE));
    }

    #[test]
    fn a_finished_job_frees_the_slot() {
        let state = ConversionState::default();
        drop(state.begin().expect("first job starts"));
        let _next = state.begin().expect("next job starts");
        assert_eq!(state.cancel(), Ok(()));
    }

    #[test]
    fn cancel_without_a_running_job_is_an_error() {
        let state = ConversionState::default();
        assert!(state.cancel().is_err());
    }

    #[test]
    fn cancel_sets_the_flag_of_the_running_job() {
        let state = ConversionState::default();
        let running = state.begin().expect("job starts");
        state.cancel().expect("cancel succeeds");
        assert!(running.cancel_flag().load(Ordering::Relaxed));
    }

    #[test]
    fn a_job_that_panics_frees_the_slot() {
        let state = ConversionState::default();
        let running = state.begin().expect("job starts");
        run_guarded(
            move || {
                let _held = running;
                panic!("boom");
            },
            |_| {},
        );
        assert!(state.begin().is_ok());
    }

    #[test]
    fn run_guarded_reports_a_formatted_panic() {
        let mut reported = None;
        run_guarded(|| panic!("bad value {}", 7), |m| reported = Some(m));
        assert_eq!(reported.as_deref(), Some("内部エラー(panic): bad value 7"));
    }
}
