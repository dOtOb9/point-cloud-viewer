use std::collections::HashMap;
use std::io::BufReader;
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};

use pcv_core::{CloudInfo, CopcFile, HierarchyNode, NodeKey};
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::export::ProtectedFiles;

fn default_pool_size() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

pub(crate) struct CopcPool {
    idle: Mutex<Vec<CopcFile>>,
    available: Condvar,
    pool_size: usize,
    open_one: Box<dyn Fn() -> Result<CopcFile, String> + Send + Sync>,
    source_path: Option<PathBuf>,
}

impl CopcPool {
    pub(crate) fn open_path(path: &Path, pool_size: usize) -> Result<Self, String> {
        let path = path.to_path_buf();
        let source_path = Some(path.clone());
        let pool = Self::build(pool_size, move || {
            CopcFile::open(&path).map_err(|e| e.to_string())
        })?;
        Ok(Self {
            source_path,
            ..pool
        })
    }

    fn open_uri<R: Runtime>(
        app: &AppHandle<R>,
        uri: &str,
        pool_size: usize,
    ) -> Result<Self, String> {
        let app = app.clone();
        let uri = uri.to_string();
        Self::build(pool_size, move || open_uri_reader(&app, &uri))
    }

    fn build<F>(pool_size: usize, open_one: F) -> Result<Self, String>
    where
        F: Fn() -> Result<CopcFile, String> + Send + Sync + 'static,
    {
        let pool_size = pool_size.max(1);
        let mut idle = Vec::with_capacity(pool_size);
        for _ in 0..pool_size {
            idle.push(open_one()?);
        }
        Ok(Self {
            idle: Mutex::new(idle),
            available: Condvar::new(),
            pool_size,
            open_one: Box::new(open_one),
            source_path: None,
        })
    }

    fn checkout(&self) -> CopcFile {
        let mut idle = self.idle.lock().expect("CopcPool mutex poisoned");
        loop {
            if let Some(file) = idle.pop() {
                return file;
            }
            idle = self
                .available
                .wait(idle)
                .expect("CopcPool condvar poisoned");
        }
    }

    fn checkin(&self, file: CopcFile) {
        self.idle
            .lock()
            .expect("CopcPool mutex poisoned")
            .push(file);
        self.available.notify_one();
    }

    fn replenish_after_panic(&self) {
        match (self.open_one)() {
            Ok(file) => self.checkin(file),
            Err(err) => {
                log::error!(
                    "[pcv] panic後のリーダー再生成に失敗した。プールが1本減った状態のまま続行する: {err}"
                );
            }
        }
    }
}

fn open_uri_reader<R: Runtime>(app: &AppHandle<R>, uri: &str) -> Result<CopcFile, String> {
    let file_path = FilePath::from_str(uri)
        .unwrap_or_else(|infallible: std::convert::Infallible| match infallible {});
    let mut open_options = OpenOptions::new();
    open_options.read(true);
    let file = app
        .fs()
        .open(file_path, open_options)
        .map_err(|e| format!("URIを開けなかった ({uri}): {e}"))?;
    CopcFile::from_reader(BufReader::new(file)).map_err(|e| e.to_string())
}

type OpenedFiles = HashMap<u64, Arc<CopcPool>>;

#[derive(Default)]
pub struct CopcState {
    opened: Mutex<OpenedFiles>,
    next_generation: AtomicU64,
    converted_from: Mutex<HashMap<PathBuf, Vec<PathBuf>>>,
}

impl CopcState {
    fn lock_opened(&self) -> Result<MutexGuard<'_, OpenedFiles>, String> {
        self.opened
            .lock()
            .map_err(|_| "CopcState mutex poisoned".to_string())
    }

    fn lock_converted_from(
        &self,
    ) -> Result<MutexGuard<'_, HashMap<PathBuf, Vec<PathBuf>>>, String> {
        self.converted_from
            .lock()
            .map_err(|_| "CopcState mutex poisoned".to_string())
    }

    pub(crate) fn remember_conversion(
        &self,
        output: &Path,
        sources: &[PathBuf],
    ) -> Result<(), String> {
        let mut converted_from = self.lock_converted_from()?;
        let known = converted_from.entry(output.to_path_buf()).or_default();
        for source in sources {
            if !known.contains(source) {
                known.push(source.clone());
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct CloudInfoDto {
    pub point_count: u64,
    pub min: [f64; 3],
    pub max: [f64; 3],
    pub scale: [f64; 3],
    pub offset: [f64; 3],
    pub has_color: bool,
    pub crs: CrsInfoDto,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct CrsInfoDto {
    pub epsg: Option<u32>,
    pub name: String,
    pub kind: &'static str,
    pub error: Option<String>,
    pub horizontal_unit_to_meter: Option<f64>,
    pub vertical_unit_to_meter: Option<f64>,
}

impl From<&pcv_core::crs::CrsInfo> for CrsInfoDto {
    fn from(crs: &pcv_core::crs::CrsInfo) -> Self {
        Self {
            epsg: crs.epsg,
            name: crs.name.clone(),
            kind: crs.kind.as_str(),
            error: crs.error.clone(),
            horizontal_unit_to_meter: crs.horizontal_unit_to_meter,
            vertical_unit_to_meter: crs.vertical_unit_to_meter,
        }
    }
}

impl From<&CloudInfo> for CloudInfoDto {
    fn from(info: &CloudInfo) -> Self {
        Self {
            point_count: info.point_count,
            min: info.min,
            max: info.max,
            scale: info.scale,
            offset: info.offset,
            has_color: info.has_color,
            crs: CrsInfoDto::from(&info.crs),
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct HierarchyNodeDto {
    pub key: String,
    pub point_count: u32,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
}

impl From<&HierarchyNode> for HierarchyNodeDto {
    fn from(node: &HierarchyNode) -> Self {
        Self {
            key: node.key.to_string(),
            point_count: node.point_count,
            bounds_min: node.bounds_min,
            bounds_max: node.bounds_max,
        }
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct OpenCopcResponse {
    pub info: CloudInfoDto,
    pub nodes: Vec<HierarchyNodeDto>,
    pub generation: u64,
}

#[tauri::command]
pub fn open_copc(
    app: AppHandle,
    path: String,
    state: State<CopcState>,
) -> Result<OpenCopcResponse, String> {
    let pool_size = default_pool_size();
    let pool =
        match FilePath::from_str(&path).unwrap_or_else(|e: std::convert::Infallible| match e {}) {
            FilePath::Path(p) => CopcPool::open_path(&p, pool_size)?,
            FilePath::Url(_) => CopcPool::open_uri(&app, &path, pool_size)?,
        };
    open_copc_impl(pool, &path, &state)
}

pub(crate) fn open_copc_impl(
    pool: CopcPool,
    path: &str,
    state: &CopcState,
) -> Result<OpenCopcResponse, String> {
    let file = pool.checkout();
    let info = CloudInfoDto::from(file.info());
    let nodes: Vec<HierarchyNodeDto> = file
        .hierarchy()
        .nodes()
        .map(HierarchyNodeDto::from)
        .collect();
    pool.checkin(file);

    let generation = state.next_generation.fetch_add(1, Ordering::SeqCst);

    println!(
        "[pcv] opened {path}: {} points, {} nodes (reader pool size {}, generation {generation})",
        info.point_count,
        nodes.len(),
        pool.pool_size
    );

    state.lock_opened()?.insert(generation, Arc::new(pool));

    Ok(OpenCopcResponse {
        info,
        nodes,
        generation,
    })
}

#[derive(Debug)]
pub enum ReadNodeError {
    Normal(String),
    Panicked(String),
    Stale,
}

fn panic_payload_message(payload: Box<dyn std::any::Any + Send>) -> String {
    if let Some(s) = payload.downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "詳細不明のpanic（&str/String以外のpayload）".to_string()
    }
}

#[tauri::command]
pub async fn read_section_profile(
    generation: u64,
    line: pcv_core::profile::SectionLine,
    cap: Option<u32>,
    state: State<'_, CopcState>,
) -> Result<tauri::ipc::Response, String> {
    let pool = state
        .lock_opened()?
        .get(&generation)
        .cloned()
        .ok_or_else(|| "断面のレイヤーが閉じられています".to_string())?;
    let cap = cap.map_or(0, |c| c as usize);
    let joined = tauri::async_runtime::spawn_blocking(move || {
        let mut file = pool.checkout();
        let result = std::panic::catch_unwind(AssertUnwindSafe(|| {
            pcv_core::profile::read_section_profile(&mut file, &line, cap)
        }));
        match result {
            Ok(read) => {
                pool.checkin(file);
                read.map_err(|e| e.to_string())
            }
            Err(payload) => {
                pool.replenish_after_panic();
                Err(format!(
                    "断面の読み出し中にpanicが発生した: {}",
                    panic_payload_message(payload)
                ))
            }
        }
    })
    .await;
    match joined {
        Ok(Ok(bytes)) => Ok(tauri::ipc::Response::new(bytes)),
        Ok(Err(message)) => Err(message),
        Err(e) => Err(format!("断面の読み出しを実行できなかった: {e}")),
    }
}

impl CopcState {
    pub(crate) fn export_source(&self, generation: u64) -> Result<PathBuf, String> {
        let opened = self.lock_opened()?;
        let pool = opened
            .get(&generation)
            .ok_or_else(|| "書き出すレイヤーが閉じられています".to_string())?;
        pool.source_path
            .clone()
            .ok_or_else(|| "この環境(content:// URI)では未対応です".to_string())
    }

    pub(crate) fn files_to_protect_from(&self, generation: u64) -> Result<ProtectedFiles, String> {
        let opened = self.lock_opened()?;
        let other_open_files = opened
            .iter()
            .filter(|(other, _)| **other != generation)
            .filter_map(|(_, pool)| pool.source_path.clone())
            .collect();
        let converted_from = self.lock_converted_from()?;
        let conversion_sources = opened
            .values()
            .filter_map(|pool| converted_from.get(pool.source_path.as_ref()?))
            .flatten()
            .cloned()
            .collect();
        Ok(ProtectedFiles {
            other_open_files,
            conversion_sources,
        })
    }

    pub(crate) fn pool_of(&self, generation: u64) -> Result<Arc<CopcPool>, String> {
        self.lock_opened()?
            .get(&generation)
            .cloned()
            .ok_or_else(|| "断面線の元になるレイヤーが閉じられています".to_string())
    }
}

impl CopcPool {
    pub(crate) fn run_with_file<T>(
        &self,
        work: impl FnOnce(&mut CopcFile) -> T,
    ) -> Result<T, String> {
        let mut file = self.checkout();
        match std::panic::catch_unwind(AssertUnwindSafe(|| work(&mut file))) {
            Ok(value) => {
                self.checkin(file);
                Ok(value)
            }
            Err(payload) => {
                self.replenish_after_panic();
                Err(format!(
                    "処理中にpanicが発生した: {}",
                    panic_payload_message(payload)
                ))
            }
        }
    }
}

#[cfg(test)]
thread_local! {
    static PANIC_ON_NEXT_READ: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[tauri::command]
pub fn close_copc(generation: u64, state: State<CopcState>) -> Result<(), String> {
    close_copc_impl(generation, &state)
}

fn close_copc_impl(generation: u64, state: &CopcState) -> Result<(), String> {
    let removed = state.lock_opened()?.remove(&generation);
    if removed.is_some() {
        println!("[pcv] closed generation {generation}");
    }
    Ok(())
}

pub fn read_node_bytes(
    state: &CopcState,
    requested_generation: u64,
    key: NodeKey,
) -> Result<Vec<u8>, ReadNodeError> {
    let pool = {
        let guard = state.lock_opened().map_err(ReadNodeError::Normal)?;
        guard
            .get(&requested_generation)
            .cloned()
            .ok_or(ReadNodeError::Stale)?
    };

    let mut file = pool.checkout();
    let result = std::panic::catch_unwind(AssertUnwindSafe(|| {
        #[cfg(test)]
        if PANIC_ON_NEXT_READ.with(|flag| flag.replace(false)) {
            panic!("test-injected panic while reading node {key}");
        }
        file.read_node(key)
    }));

    let read_result = match result {
        Ok(read_result) => read_result,
        Err(panic_payload) => {
            pool.replenish_after_panic();
            let panic_message = panic_payload_message(panic_payload);
            return Err(ReadNodeError::Panicked(format!(
                "ノード{key}の読み出し中にpanicが発生した: {panic_message}"
            )));
        }
    };

    pool.checkin(file);

    let buf = read_result.map_err(|e| ReadNodeError::Normal(e.to_string()))?;
    println!(
        "[pcv] served node {key}: {} points, {} bytes",
        buf.point_count,
        buf.bytes.len()
    );
    Ok(buf.bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use copc_writer::{
        write_source, CopcPointFields, CopcPointSource, CopcWriteMetadata, CopcWriterParams,
    };
    use std::str::FromStr;

    struct SyntheticSource {
        points: Vec<CopcPointFields>,
    }

    impl CopcPointSource for SyntheticSource {
        fn len(&self) -> usize {
            self.points.len()
        }

        fn xyz(&self, index: usize) -> copc_core::Result<(f64, f64, f64)> {
            let p = &self.points[index];
            Ok((p.x, p.y, p.z))
        }

        fn fields_into(&self, index: usize, out: &mut CopcPointFields) -> copc_core::Result<()> {
            out.clone_from(&self.points[index]);
            Ok(())
        }
    }

    fn synthetic_copc_file() -> (tempfile::TempDir, std::path::PathBuf) {
        let mut points = Vec::new();
        for i in 0..500 {
            points.push(CopcPointFields {
                x: 500_000.0 + i as f64 * 0.01,
                y: 4_000_000.0,
                z: 10.0,
                intensity: 0,
                return_number: 1,
                number_of_returns: 1,
                synthetic: 0,
                key_point: 0,
                withheld: 0,
                overlap: 0,
                scan_channel: 0,
                scan_direction_flag: 0,
                edge_of_flight_line: 0,
                classification: 2,
                user_data: 0,
                scan_angle: 0.0,
                point_source_id: 1,
                gps_time: 0.0,
                red: 0,
                green: 0,
                blue: 0,
                extra_bytes: Vec::new(),
            });
        }
        let bounds = points.iter().fold(
            copc_core::Bounds::point(points[0].x, points[0].y, points[0].z),
            |mut bounds, p| {
                bounds.extend(p.x, p.y, p.z);
                bounds
            },
        );

        let dir = tempfile::tempdir().expect("tempdir作成に失敗");
        let path = dir.path().join("synthetic.copc.laz");
        let source = SyntheticSource { points };
        write_source(
            &path,
            &source,
            false,
            bounds,
            &CopcWriterParams::new(64),
            &CopcWriteMetadata::default(),
        )
        .expect("テスト用COPCの書き出しに失敗");

        (dir, path)
    }

    #[test]
    fn open_copc_impl_populates_state_and_reports_summary() {
        let (_dir, path) = synthetic_copc_file();
        let state = CopcState::default();
        let pool = CopcPool::open_path(&path, default_pool_size()).unwrap();

        let response = open_copc_impl(pool, path.to_str().unwrap(), &state).unwrap();

        assert_eq!(response.info.point_count, 500);
        assert_eq!(response.info.crs.kind, "none");
        assert_eq!(response.info.crs.epsg, None);
        assert!(!response.nodes.is_empty());
        assert!(state
            .opened
            .lock()
            .unwrap()
            .contains_key(&response.generation));
    }

    #[test]
    fn copc_pool_open_path_builds_pool_with_requested_size() {
        let (_dir, path) = synthetic_copc_file();
        let pool_size = 3;

        let pool = CopcPool::open_path(&path, pool_size).unwrap();

        assert_eq!(pool.pool_size, pool_size);
        let mut file = pool.checkout();
        assert_eq!(file.info().point_count, 500);
        let root = *file.hierarchy().nodes().next().unwrap();
        assert!(file.read_node(root.key).is_ok());
        pool.checkin(file);
    }

    #[test]
    fn independently_opened_file_handles_have_independent_seek_positions() {
        use std::fs::File;
        use std::io::{Read, Seek, SeekFrom};

        let dir = tempfile::tempdir().expect("tempdir作成に失敗");
        let path = dir.path().join("independent-seek.bin");
        std::fs::write(&path, b"0123456789").expect("テストファイルの書き込みに失敗");

        let mut original = File::open(&path).unwrap();
        let mut cloned = original.try_clone().unwrap();
        let mut buf = [0u8; 4];
        original.read_exact(&mut buf).unwrap();
        let mut buf2 = [0u8; 4];
        cloned.read_exact(&mut buf2).unwrap();
        assert_eq!(&buf2, b"4567", "try_clone()はシーク位置を共有するはず");

        let mut reader_a = File::open(&path).unwrap();
        let mut reader_b = File::open(&path).unwrap();
        reader_a.seek(SeekFrom::Start(6)).unwrap();
        let mut a_buf = [0u8; 4];
        reader_a.read_exact(&mut a_buf).unwrap();
        assert_eq!(&a_buf, b"6789");

        let mut b_buf = [0u8; 4];
        reader_b.read_exact(&mut b_buf).unwrap();
        assert_eq!(
            &b_buf, b"0123",
            "独立にopenしたハンドルは互いのシークに影響されない"
        );
    }

    #[test]
    fn export_copies_the_open_cloud_byte_for_byte_and_refuses_its_own_file() {
        let (dir, path) = synthetic_copc_file();
        let state = CopcState::default();
        let pool = CopcPool::open_path(&path, 1).unwrap();
        let opened = open_copc_impl(pool, path.to_str().unwrap(), &state).unwrap();
        let original = std::fs::read(&path).unwrap();
        let destination = dir.path().join("exported.copc.laz");
        let export_to = |destination: &Path| {
            crate::export::export_file(
                &state.export_source(opened.generation)?,
                || state.files_to_protect_from(opened.generation),
                destination,
                &std::sync::atomic::AtomicBool::new(false),
                |_, _| {},
            )
        };

        export_to(&destination).unwrap();

        assert_eq!(std::fs::read(&destination).unwrap(), original);
        assert!(export_to(&path).unwrap_err().contains("元のファイルと同じ"));
        assert_eq!(std::fs::read(&path).unwrap(), original);
        close_copc_impl(opened.generation, &state).unwrap();
        assert!(export_to(&destination)
            .unwrap_err()
            .contains("閉じられています"));
    }

    #[test]
    fn export_refuses_the_file_of_another_open_cloud_until_it_is_closed() {
        let (dir, path_of_a) = synthetic_copc_file();
        let path_of_b = dir.path().join("b.copc.laz");
        std::fs::copy(&path_of_a, &path_of_b).unwrap();
        let state = CopcState::default();
        let open = |pool: CopcPool, path: &Path| {
            open_copc_impl(pool, path.to_str().unwrap(), &state)
                .unwrap()
                .generation
        };
        let a = open(CopcPool::open_path(&path_of_a, 1).unwrap(), &path_of_a);
        let b = open(CopcPool::open_path(&path_of_b, 1).unwrap(), &path_of_b);
        let export_b_to = |destination: &Path| export_to(&state, b, destination);

        let error = export_b_to(&path_of_a).unwrap_err();
        assert!(error.contains("開いている別のレイヤー"), "{error}");

        close_copc_impl(a, &state).unwrap();
        export_b_to(&path_of_a).unwrap();
    }

    fn open_converted(state: &CopcState, template: &Path, output: &Path) -> u64 {
        std::fs::copy(template, output).unwrap();
        let pool = CopcPool::open_path(output, 1).unwrap();
        open_copc_impl(pool, output.to_str().unwrap(), state)
            .unwrap()
            .generation
    }

    fn export_to(state: &CopcState, generation: u64, destination: &Path) -> Result<(), String> {
        export_while(state, generation, destination, |_, _| {})
    }

    fn export_while(
        state: &CopcState,
        generation: u64,
        destination: &Path,
        on_progress: impl FnMut(u64, u64),
    ) -> Result<(), String> {
        crate::export::export_file(
            &state.export_source(generation)?,
            || state.files_to_protect_from(generation),
            destination,
            &std::sync::atomic::AtomicBool::new(false),
            on_progress,
        )
    }

    #[test]
    fn a_destination_opened_while_the_export_runs_is_left_as_it_was() {
        let (dir, template) = synthetic_copc_file();
        let destination = dir.path().join("old.copc.laz");
        std::fs::write(&destination, std::fs::read(&template).unwrap()).unwrap();
        let fingerprint = pcv_convert::cache::fingerprint_of(&destination).unwrap();
        pcv_convert::cache::write_sidecar(&destination, fingerprint).unwrap();
        let before = std::fs::read(&destination).unwrap();
        let state = CopcState::default();
        let exported = open_converted(&state, &template, &dir.path().join("b.copc.laz"));
        let mut opened_meanwhile = false;

        let error = export_while(&state, exported, &destination, |_, _| {
            if !opened_meanwhile {
                opened_meanwhile = true;
                let pool = CopcPool::open_path(&destination, 1).unwrap();
                open_copc_impl(pool, "old", &state).unwrap();
            }
        })
        .unwrap_err();

        assert!(error.contains("開いている別のレイヤー"), "{error}");
        assert_eq!(std::fs::read(&destination).unwrap(), before);
        assert_eq!(
            pcv_convert::cache::read_sidecar(&destination),
            Some(fingerprint)
        );
        assert!(std::fs::read_dir(dir.path()).unwrap().all(|entry| !entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".part")));
    }

    #[test]
    fn closing_the_exported_layer_while_the_export_runs_does_not_stop_it() {
        let (dir, template) = synthetic_copc_file();
        let destination = dir.path().join("out.copc.laz");
        let state = CopcState::default();
        let exported = open_converted(&state, &template, &dir.path().join("b.copc.laz"));

        export_while(&state, exported, &destination, |_, _| {
            close_copc_impl(exported, &state).unwrap();
        })
        .unwrap();

        assert_eq!(
            std::fs::read(&destination).unwrap(),
            std::fs::read(&template).unwrap()
        );
    }

    fn assert_refused_as_a_conversion_source(state: &CopcState, generation: u64, original: &Path) {
        let before = std::fs::read(original).unwrap();

        let error = export_to(state, generation, original).unwrap_err();

        assert!(error.contains("変換元のファイル"), "{error}");
        assert!(!error.contains("削除"), "{error}");
        assert_eq!(std::fs::read(original).unwrap(), before);
    }

    #[test]
    fn export_refuses_the_file_an_open_cloud_was_converted_from_until_it_is_closed() {
        let (dir, template) = synthetic_copc_file();
        let original = dir.path().join("site.laz");
        std::fs::write(&original, b"the survey").unwrap();
        let state = CopcState::default();
        let output =
            crate::conversion::output_path_of_conversion(&state, &original, dir.path()).unwrap();
        let converted = open_converted(&state, &template, &output);
        let other = open_converted(&state, &template, &dir.path().join("other.copc.laz"));

        assert_refused_as_a_conversion_source(&state, converted, &original);
        assert_refused_as_a_conversion_source(&state, other, &original);

        close_copc_impl(converted, &state).unwrap();
        export_to(&state, other, &original).unwrap();
    }

    #[test]
    fn export_refuses_every_file_that_was_merged_into_an_open_cloud() {
        let (dir, template) = synthetic_copc_file();
        let originals = [dir.path().join("x.laz"), dir.path().join("y.laz")];
        for original in &originals {
            std::fs::write(original, b"a survey").unwrap();
        }
        let state = CopcState::default();
        let names = ["x.laz".to_string(), "y.laz".to_string()];
        let output = crate::conversion::output_path_of_merge(
            &state,
            &originals,
            &names,
            &dir.path().join("converted"),
        )
        .unwrap();
        let merged = open_converted(&state, &template, &output);

        for original in &originals {
            assert_refused_as_a_conversion_source(&state, merged, original);
        }
    }

    #[test]
    fn export_keeps_refusing_an_original_after_another_file_is_converted_to_the_same_output() {
        let (dir, template) = synthetic_copc_file();
        let originals = [dir.path().join("a.laz"), dir.path().join("a.las")];
        for original in &originals {
            std::fs::write(original, b"a survey").unwrap();
        }
        let state = CopcState::default();
        let convert = |original: &Path| {
            crate::conversion::output_path_of_conversion(&state, original, dir.path()).unwrap()
        };
        let output = convert(&originals[0]);
        let first = open_converted(&state, &template, &output);
        let fingerprint = pcv_convert::cache::fingerprint_of(&originals[0]).unwrap();
        pcv_convert::cache::write_sidecar(&output, fingerprint).unwrap();
        assert_eq!(convert(&originals[1]), output);

        for original in &originals {
            assert_refused_as_a_conversion_source(&state, first, original);
        }
    }

    #[test]
    fn opening_the_original_again_does_not_overwrite_what_was_exported_over_its_conversion() {
        use crate::conversion::output_path_of_conversion;
        use pcv_convert::{cache, streaming};
        let (dir, exported) = synthetic_copc_file();
        let original = dir.path().join("a.laz");
        std::fs::copy(&exported, &original).unwrap();
        let state = CopcState::default();
        let fingerprint = cache::fingerprint_of(&original).unwrap();
        let open_the_original = || {
            let output = output_path_of_conversion(&state, &original, dir.path()).unwrap();
            if cache::needs_reconversion(fingerprint, cache::read_sidecar(&output)) {
                streaming::convert_path(
                    &original,
                    &output,
                    dir.path(),
                    &CopcWriterParams::default(),
                    &streaming::AtomicCancel(Arc::default()),
                    |_| {},
                )
                .unwrap();
                cache::write_sidecar(&output, fingerprint).unwrap();
            }
            output
        };
        let converted = open_the_original();
        let layer = open_converted(&state, &exported, &dir.path().join("b.copc.laz"));
        let saved = std::fs::read(&exported).unwrap();
        assert_ne!(std::fs::read(&converted).unwrap(), saved);

        let answer = export_to(&state, layer, &converted);
        open_the_original();

        if answer.is_ok() {
            assert!(
                std::fs::read(&converted).unwrap() == saved,
                "the export said it was saved, and opening a.laz replaced it"
            );
        }
    }

    #[derive(Debug, Clone, Copy)]
    enum Step {
        OpenOriginal,
        CloseItsLayers,
        ExportOverConverted,
    }

    const STEPS: [Step; 3] = [
        Step::OpenOriginal,
        Step::CloseItsLayers,
        Step::ExportOverConverted,
    ];

    const STEPS_PER_SEQUENCE: u32 = 4;

    struct Session {
        dir: tempfile::TempDir,
        conversion_of_a: Vec<u8>,
        state: CopcState,
        layers_of_a: Vec<u64>,
        layer_of_b: u64,
        saved_by_the_user: Option<PathBuf>,
    }

    impl Session {
        fn new(template: &[u8]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            std::fs::write(dir.path().join("a.laz"), b"points of a").unwrap();
            let b = dir.path().join("b.copc.laz");
            std::fs::write(&b, [template, b"points of b"].concat()).unwrap();
            let state = CopcState::default();
            let layer_of_b = open_path_as_layer(&state, &b);
            Self {
                conversion_of_a: [template, b"points of a"].concat(),
                state,
                layers_of_a: Vec::new(),
                layer_of_b,
                saved_by_the_user: None,
                dir,
            }
        }

        fn open_original(&mut self) {
            use pcv_convert::cache;
            let original = self.dir.path().join("a.laz");
            let output = crate::conversion::output_path_of_conversion(
                &self.state,
                &original,
                &self.dir.path().join("cache"),
            )
            .unwrap();
            let fingerprint = cache::fingerprint_of(&original).unwrap();
            if cache::needs_reconversion(fingerprint, cache::read_sidecar(&output)) {
                std::fs::write(&output, &self.conversion_of_a).unwrap();
                cache::write_sidecar(&output, fingerprint).unwrap();
            }
            assert!(
                std::fs::read(&output).unwrap() == self.conversion_of_a,
                "opening a.laz shows another point cloud"
            );
            self.layers_of_a
                .push(open_path_as_layer(&self.state, &output));
        }

        fn take(&mut self, step: Step) {
            match step {
                Step::OpenOriginal => self.open_original(),
                Step::CloseItsLayers => {
                    for layer in self.layers_of_a.drain(..) {
                        close_copc_impl(layer, &self.state).unwrap();
                    }
                }
                Step::ExportOverConverted => {
                    let destination = self.dir.path().join("a.copc.laz");
                    if export_to(&self.state, self.layer_of_b, &destination).is_ok() {
                        self.saved_by_the_user = Some(destination);
                    }
                }
            }
        }

        fn assert_nothing_saved_is_lost(&self) {
            let of_b = std::fs::read(self.dir.path().join("b.copc.laz")).unwrap();
            if let Some(saved) = &self.saved_by_the_user {
                assert!(
                    std::fs::read(saved).unwrap() == of_b,
                    "what the user saved is lost"
                );
            }
        }
    }

    fn open_path_as_layer(state: &CopcState, path: &Path) -> u64 {
        let pool = CopcPool::open_path(path, 1).unwrap();
        open_copc_impl(pool, "layer", state).unwrap().generation
    }

    #[test]
    fn no_order_of_opening_closing_and_exporting_loses_saved_points_or_shows_other_points() {
        let (_dir, template) = synthetic_copc_file();
        let template = std::fs::read(template).unwrap();

        for number in 0..STEPS.len().pow(STEPS_PER_SEQUENCE) {
            let steps: Vec<Step> = (0..STEPS_PER_SEQUENCE)
                .map(|place| STEPS[number / STEPS.len().pow(place) % STEPS.len()])
                .collect();
            let taken = std::panic::catch_unwind(|| {
                let mut session = Session::new(&template);
                for step in &steps {
                    session.take(*step);
                    session.assert_nothing_saved_is_lost();
                }
            });
            assert!(taken.is_ok(), "failed after {steps:?}");
        }
    }

    #[test]
    fn open_clouds_without_a_file_to_compare_do_not_stop_an_export() {
        let (dir, path) = synthetic_copc_file();
        let removed = dir.path().join("removed.copc.laz");
        std::fs::copy(&path, &removed).unwrap();
        let state = CopcState::default();
        let open = |pool: CopcPool| open_copc_impl(pool, "any", &state).unwrap().generation;
        let exported = open(CopcPool::open_path(&path, 1).unwrap());
        open(CopcPool::open_path(&removed, 1).unwrap());
        let without_path = path.clone();
        open(
            CopcPool::build(1, move || {
                CopcFile::open(&without_path).map_err(|e| e.to_string())
            })
            .unwrap(),
        );
        std::fs::remove_file(&removed).unwrap();
        let destination = dir.path().join("exported.copc.laz");
        std::fs::write(&destination, b"old").unwrap();

        export_to(&state, exported, &destination).unwrap();

        assert_eq!(
            state
                .files_to_protect_from(exported)
                .unwrap()
                .other_open_files,
            [removed]
        );
        assert_eq!(
            std::fs::read(&destination).unwrap(),
            std::fs::read(&path).unwrap()
        );
    }

    #[test]
    fn read_node_bytes_matches_m1_2_wire_format() {
        let (_dir, path) = synthetic_copc_file();
        let state = CopcState::default();
        let pool = CopcPool::open_path(&path, default_pool_size()).unwrap();
        let response = open_copc_impl(pool, path.to_str().unwrap(), &state).unwrap();

        let first_node = &response.nodes[0];
        let key = NodeKey::from_str(&first_node.key).unwrap();
        let bytes = read_node_bytes(&state, response.generation, key).unwrap();

        assert_eq!(&bytes[0..4], pcv_core::MAGIC);
        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        let point_count = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        assert_eq!(version, pcv_core::VERSION);
        assert_eq!(point_count, first_node.point_count);
        assert_eq!(
            bytes.len(),
            pcv_core::HEADER_BYTES + point_count as usize * pcv_core::POINT_STRIDE
        );
    }

    #[test]
    fn read_node_bytes_is_stale_before_any_file_is_open() {
        let state = CopcState::default();
        let err = read_node_bytes(&state, 0, NodeKey::root()).unwrap_err();
        assert!(matches!(err, ReadNodeError::Stale), "{err:?}");
    }

    #[test]
    fn two_files_open_at_once_and_close_independently() {
        let (_dir, path) = synthetic_copc_file();
        let state = CopcState::default();
        let open = || {
            let pool = CopcPool::open_path(&path, default_pool_size()).unwrap();
            open_copc_impl(pool, path.to_str().unwrap(), &state).unwrap()
        };
        let a = open();
        let b = open();
        assert_ne!(a.generation, b.generation);
        let key = NodeKey::from_str(&a.nodes[0].key).unwrap();

        assert!(read_node_bytes(&state, a.generation, key).is_ok());
        assert!(read_node_bytes(&state, b.generation, key).is_ok());

        close_copc_impl(a.generation, &state).unwrap();
        assert!(matches!(
            read_node_bytes(&state, a.generation, key),
            Err(ReadNodeError::Stale)
        ));
        assert!(read_node_bytes(&state, b.generation, key).is_ok());
        close_copc_impl(a.generation, &state).unwrap();
        assert_eq!(state.opened.lock().unwrap().len(), 1);
    }

    #[test]
    fn read_node_bytes_rejects_stale_generation_after_reopen() {
        let (_dir, path) = synthetic_copc_file();
        let state = CopcState::default();

        let pool1 = CopcPool::open_path(&path, default_pool_size()).unwrap();
        let response1 = open_copc_impl(pool1, path.to_str().unwrap(), &state).unwrap();
        let key = NodeKey::from_str(&response1.nodes[0].key).unwrap();

        let pool2 = CopcPool::open_path(&path, default_pool_size()).unwrap();
        let response2 = open_copc_impl(pool2, path.to_str().unwrap(), &state).unwrap();
        assert_ne!(
            response1.generation, response2.generation,
            "開き直すたびに世代が進むこと"
        );

        close_copc_impl(response1.generation, &state).unwrap();
        let err = read_node_bytes(&state, response1.generation, key).unwrap_err();
        match err {
            ReadNodeError::Stale => {}
            other => panic!("Staleになるはずが別の結果だった: {other:?}"),
        }

        let bytes = read_node_bytes(&state, response2.generation, key).unwrap();
        assert_eq!(&bytes[0..4], pcv_core::MAGIC);
    }

    #[test]
    fn read_node_bytes_recovers_pool_after_panic_during_read() {
        let (_dir, path) = synthetic_copc_file();
        let state = CopcState::default();
        let pool = CopcPool::open_path(&path, default_pool_size()).unwrap();
        let response = open_copc_impl(pool, path.to_str().unwrap(), &state).unwrap();
        let key = NodeKey::from_str(&response.nodes[0].key).unwrap();

        PANIC_ON_NEXT_READ.with(|flag| flag.set(true));
        let err = read_node_bytes(&state, response.generation, key).unwrap_err();
        match &err {
            ReadNodeError::Panicked(message) => {
                assert!(
                    message.contains(&key.to_string()),
                    "パニックメッセージにノードキーが含まれるべき: {message}"
                );
            }
            other => panic!("Panickedになるはずが別の結果だった: {other:?}"),
        }
        assert!(!PANIC_ON_NEXT_READ.with(|flag| flag.get()));

        for node in &response.nodes {
            let node_key = NodeKey::from_str(&node.key).unwrap();
            let bytes = read_node_bytes(&state, response.generation, node_key).unwrap();
            assert_eq!(&bytes[0..4], pcv_core::MAGIC);
        }
    }
}
