use std::io::BufReader;
use std::panic::AssertUnwindSafe;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use pcv_core::{CloudInfo, CopcFile};
use tauri::{AppHandle, Runtime};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::conversion::panic_message;
use crate::tools::file_path_of;

pub(crate) fn default_pool_size() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
}

struct Readers {
    idle: Vec<CopcFile>,
    opened: usize,
}

pub(crate) struct CopcPool {
    readers: Mutex<Readers>,
    available: Condvar,
    pub(crate) max_readers: usize,
    info_at_open: CloudInfo,
    open_one: Box<dyn Fn() -> Result<CopcFile, String> + Send + Sync>,
    pub(crate) source: Option<FilePath>,
}

impl CopcPool {
    pub(crate) fn open_path(path: &Path, max_readers: usize) -> Result<Self, String> {
        let path = path.to_path_buf();
        let source = Some(FilePath::Path(path.clone()));
        let pool = Self::build(max_readers, move || {
            CopcFile::open(&path).map_err(|e| e.to_string())
        })?;
        Ok(Self { source, ..pool })
    }

    pub(crate) fn open_uri<R: Runtime>(
        app: &AppHandle<R>,
        uri: &str,
        max_readers: usize,
    ) -> Result<Self, String> {
        let app = app.clone();
        let source = Some(file_path_of(uri));
        let uri = uri.to_string();
        let pool = Self::build(max_readers, move || open_uri_reader(&app, &uri))?;
        Ok(Self { source, ..pool })
    }

    pub(crate) fn source_path(&self) -> Option<PathBuf> {
        self.source.as_ref()?.as_path().map(Path::to_path_buf)
    }

    pub(crate) fn build<F>(max_readers: usize, open_one: F) -> Result<Self, String>
    where
        F: Fn() -> Result<CopcFile, String> + Send + Sync + 'static,
    {
        let first = open_one()?;
        Ok(Self {
            info_at_open: first.info().clone(),
            readers: Mutex::new(Readers {
                idle: vec![first],
                opened: 1,
            }),
            available: Condvar::new(),
            max_readers: max_readers.max(1),
            open_one: Box::new(open_one),
            source: None,
        })
    }

    fn lock_readers(&self) -> MutexGuard<'_, Readers> {
        self.readers.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn checkout(&self) -> Result<CopcFile, String> {
        let mut readers = self.lock_readers();
        loop {
            if let Some(file) = readers.idle.pop() {
                return Ok(file);
            }
            if readers.opened < self.max_readers {
                readers.opened += 1;
                drop(readers);
                return self
                    .open_another()
                    .inspect_err(|_| self.give_up_one_reader());
            }
            readers = self
                .available
                .wait(readers)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    fn open_another(&self) -> Result<CopcFile, String> {
        let file = std::panic::catch_unwind(AssertUnwindSafe(|| (self.open_one)()))
            .unwrap_or_else(|payload| {
                Err(format!(
                    "点群のファイルを開く途中でpanicが発生した: {}",
                    panic_message(payload.as_ref())
                ))
            })?;
        if !describes_the_same_points(file.info(), &self.info_at_open) {
            return Err(
                "点群のファイルが、開いた後に書き換えられています。開き直してください".to_string(),
            );
        }
        Ok(file)
    }

    pub(crate) fn checkin(&self, file: CopcFile) {
        self.lock_readers().idle.push(file);
        self.available.notify_one();
    }

    fn give_up_one_reader(&self) {
        self.lock_readers().opened -= 1;
        self.available.notify_one();
    }

    pub(crate) fn replenish_after_panic(&self) {
        match self.open_another() {
            Ok(file) => self.checkin(file),
            Err(err) => {
                self.give_up_one_reader();
                log::error!(
                    "[pcv] panic後のリーダー再生成に失敗した。次に足りなくなったときに開き直す: {err}"
                );
            }
        }
    }

    pub(crate) fn run_with_file<T>(
        &self,
        work: impl FnOnce(&mut CopcFile) -> T,
    ) -> Result<T, String> {
        let mut file = self.checkout()?;
        match std::panic::catch_unwind(AssertUnwindSafe(|| work(&mut file))) {
            Ok(value) => {
                self.checkin(file);
                Ok(value)
            }
            Err(payload) => {
                self.replenish_after_panic();
                Err(format!(
                    "処理中にpanicが発生した: {}",
                    panic_message(payload.as_ref())
                ))
            }
        }
    }
}

fn describes_the_same_points(a: &CloudInfo, b: &CloudInfo) -> bool {
    (a.point_count, a.min, a.max, a.scale, a.offset, a.has_color)
        == (b.point_count, b.min, b.max, b.scale, b.offset, b.has_color)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::copc_state::tests::{synthetic_copc_file, synthetic_copc_file_with_points};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;

    #[test]
    fn a_pool_opened_from_a_path_reads_nodes() {
        let (_dir, path) = synthetic_copc_file();

        let pool = CopcPool::open_path(&path, 3).unwrap();

        let mut file = pool.checkout().unwrap();
        assert_eq!(file.info().point_count, 500);
        let root = *file.hierarchy().nodes().next().unwrap();
        assert!(file.read_node(root.key).is_ok());
        pool.checkin(file);
    }

    struct CountedOpens {
        pool: Arc<CopcPool>,
        opens: Arc<AtomicU64>,
        next_open: Arc<Mutex<NextOpen>>,
        _dir: tempfile::TempDir,
    }

    enum NextOpen {
        Works,
        Fails,
        Panics,
        WaitsFor(std::sync::mpsc::Receiver<()>),
    }

    fn counted_pool(max_readers: usize) -> CountedOpens {
        let (dir, path) = synthetic_copc_file();
        let opens = Arc::new(AtomicU64::new(0));
        let next_open = Arc::new(Mutex::new(NextOpen::Works));
        let opens_in_pool = opens.clone();
        let next_open_in_pool = next_open.clone();
        let pool = CopcPool::build(max_readers, move || {
            opens_in_pool.fetch_add(1, Ordering::SeqCst);
            let this_open =
                std::mem::replace(&mut *next_open_in_pool.lock().unwrap(), NextOpen::Works);
            match this_open {
                NextOpen::Works => {}
                NextOpen::Fails => return Err("test-injected open failure".to_string()),
                NextOpen::Panics => panic!("test-injected open panic"),
                NextOpen::WaitsFor(gate) => gate.recv().unwrap(),
            }
            CopcFile::open(&path).map_err(|e| e.to_string())
        })
        .unwrap();
        CountedOpens {
            pool: Arc::new(pool),
            opens,
            next_open,
            _dir: dir,
        }
    }

    impl CountedOpens {
        fn opens(&self) -> u64 {
            self.opens.load(Ordering::SeqCst)
        }

        fn set_next_open(&self, next: NextOpen) {
            *self.next_open.lock().unwrap() = next;
        }

        fn checkout_on_a_thread(&self) -> std::sync::mpsc::Receiver<Result<CopcFile, String>> {
            let (sender, receiver) = std::sync::mpsc::channel();
            let pool = self.pool.clone();
            std::thread::spawn(move || sender.send(pool.checkout()).is_ok());
            receiver
        }
    }

    const LONG_ENOUGH: std::time::Duration = std::time::Duration::from_secs(20);
    const A_MOMENT: std::time::Duration = std::time::Duration::from_millis(100);

    #[test]
    fn building_a_pool_opens_the_file_once() {
        assert_eq!(counted_pool(8).opens(), 1);
    }

    #[test]
    fn a_returned_reader_is_lent_again_instead_of_opening_another() {
        let counted = counted_pool(8);
        for _ in 0..5 {
            let file = counted.pool.checkout().unwrap();
            counted.pool.checkin(file);
        }
        assert_eq!(counted.opens(), 1);
    }

    #[test]
    fn another_reader_is_opened_only_when_none_is_idle() {
        let counted = counted_pool(8);
        let _first = counted.pool.checkout().unwrap();
        assert_eq!(counted.opens(), 1);
        let _second = counted.pool.checkout().unwrap();
        assert_eq!(counted.opens(), 2);
    }

    #[test]
    fn simultaneous_borrowers_never_hold_more_readers_than_the_limit() {
        let max_readers = 3;
        let counted = counted_pool(max_readers);
        let held = AtomicU64::new(0);
        let most_held = AtomicU64::new(0);
        let start = std::sync::Barrier::new(16);
        std::thread::scope(|scope| {
            for _ in 0..16 {
                scope.spawn(|| {
                    start.wait();
                    for _ in 0..20 {
                        let file = counted.pool.checkout().unwrap();
                        let now = held.fetch_add(1, Ordering::SeqCst) + 1;
                        most_held.fetch_max(now, Ordering::SeqCst);
                        std::thread::yield_now();
                        held.fetch_sub(1, Ordering::SeqCst);
                        counted.pool.checkin(file);
                    }
                });
            }
        });
        assert!(most_held.load(Ordering::SeqCst) <= max_readers as u64);
        assert!(counted.opens() <= max_readers as u64);
    }

    #[test]
    fn readers_can_be_returned_and_lent_while_another_is_being_opened() {
        let counted = counted_pool(2);
        let first = counted.pool.checkout().unwrap();
        let (open_gate, gate) = std::sync::mpsc::channel();
        counted.set_next_open(NextOpen::WaitsFor(gate));
        let opening = counted.checkout_on_a_thread();
        while counted.opens() < 2 {
            std::thread::yield_now();
        }

        let (sender, returned_and_lent) = std::sync::mpsc::channel();
        let pool = counted.pool.clone();
        std::thread::spawn(move || {
            pool.checkin(first);
            sender.send(pool.checkout().is_ok()).is_ok()
        });

        assert_eq!(returned_and_lent.recv_timeout(LONG_ENOUGH), Ok(true));
        open_gate.send(()).unwrap();
        assert!(opening.recv_timeout(LONG_ENOUGH).unwrap().is_ok());
    }

    #[test]
    fn a_failed_open_is_reported_and_can_be_tried_again() {
        for (next_open, expected) in [
            (NextOpen::Fails, "test-injected open failure"),
            (NextOpen::Panics, "test-injected open panic"),
        ] {
            let counted = counted_pool(2);
            let _first = counted.pool.checkout().unwrap();
            counted.set_next_open(next_open);

            let error = counted.pool.checkout().err().unwrap();

            assert!(error.contains(expected), "{error}");
            let retried = counted.checkout_on_a_thread();
            assert!(retried.recv_timeout(LONG_ENOUGH).unwrap().is_ok());
        }
    }

    #[test]
    fn a_failed_open_wakes_a_borrower_that_waits_at_the_limit() {
        let counted = counted_pool(2);
        let _first = counted.pool.checkout().unwrap();
        let (open_gate, gate) = std::sync::mpsc::channel::<()>();
        counted.set_next_open(NextOpen::WaitsFor(gate));
        let opening = counted.checkout_on_a_thread();
        while counted.opens() < 2 {
            std::thread::yield_now();
        }
        let waiting = counted.checkout_on_a_thread();
        assert!(waiting.recv_timeout(A_MOMENT).is_err());

        drop(open_gate);

        assert!(opening.recv_timeout(LONG_ENOUGH).unwrap().is_err());
        assert!(waiting.recv_timeout(LONG_ENOUGH).unwrap().is_ok());
    }

    #[test]
    fn a_failed_replenish_after_a_panic_does_not_shrink_the_pool() {
        let counted = counted_pool(1);
        drop(counted.pool.checkout().unwrap());
        counted.set_next_open(NextOpen::Fails);

        counted.pool.replenish_after_panic();

        let next = counted.checkout_on_a_thread();
        assert!(next.recv_timeout(LONG_ENOUGH).unwrap().is_ok());
    }

    #[test]
    fn a_successful_replenish_after_a_panic_keeps_the_pool_at_its_limit() {
        let counted = counted_pool(2);
        drop(counted.pool.checkout().unwrap());

        counted.pool.replenish_after_panic();

        let first = counted.checkout_on_a_thread();
        let _first = first.recv_timeout(LONG_ENOUGH).unwrap().unwrap();
        let second = counted.checkout_on_a_thread();
        assert!(second.recv_timeout(LONG_ENOUGH).unwrap().is_ok());
        assert_eq!(counted.opens(), 3);
    }

    #[test]
    fn a_failure_to_read_the_crs_does_not_make_the_file_look_replaced() {
        let (_dir, path) = synthetic_copc_file();
        let info = CopcFile::open(&path).unwrap().info().clone();
        let without_crs = CloudInfo {
            crs: pcv_core::crs::CrsInfo::failed("test-injected".to_string()),
            ..info.clone()
        };
        assert!(describes_the_same_points(&info, &without_crs));
    }

    #[test]
    fn a_reader_of_a_file_that_was_replaced_after_opening_is_refused() {
        let (_dir, path) = synthetic_copc_file();
        let (_other_dir, replacement) = synthetic_copc_file_with_points(300);
        let current = Arc::new(Mutex::new(path));
        let current_in_pool = current.clone();
        let pool = CopcPool::build(2, move || {
            CopcFile::open(&current_in_pool.lock().unwrap()).map_err(|e| e.to_string())
        })
        .unwrap();
        let _first = pool.checkout().unwrap();
        *current.lock().unwrap() = replacement;

        let error = pool.checkout().err().unwrap();

        assert!(error.contains("書き換えられています"), "{error}");
    }
}
