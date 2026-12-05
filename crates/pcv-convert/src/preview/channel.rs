use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use super::store::{PreviewPoint, PreviewReadError, PreviewStore, PreviewUpdate};

pub const PREVIEW_PUBLISH_INTERVAL: Duration = Duration::from_millis(500);

#[derive(Default)]
struct PreviewSlot {
    store: Option<PreviewStore>,
    closed: bool,
}

pub struct PreviewChannel {
    slot: Mutex<PreviewSlot>,
    wake: Condvar,
    cancel: Arc<AtomicBool>,
}

impl PreviewChannel {
    pub fn new(cancel: Arc<AtomicBool>) -> Arc<PreviewChannel> {
        Arc::new(PreviewChannel {
            slot: Mutex::new(PreviewSlot::default()),
            wake: Condvar::new(),
            cancel,
        })
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    fn lock(&self) -> Option<MutexGuard<'_, PreviewSlot>> {
        self.slot.lock().ok()
    }

    pub fn start(&self, store: PreviewStore) {
        if self.is_cancelled() {
            return;
        }
        if let Some(mut slot) = self.lock() {
            if !slot.closed {
                slot.store = Some(store);
            }
        }
        self.wake.notify_all();
    }

    pub fn add(&self, points: &[PreviewPoint]) -> Option<u32> {
        if self.is_cancelled() {
            return None;
        }
        let coarseness = {
            let mut slot = self.lock()?;
            if slot.closed {
                return None;
            }
            let store = slot.store.as_mut()?;
            store.add(points);
            store.coarseness()
        };
        self.wake.notify_all();
        Some(coarseness)
    }

    pub fn close(&self) {
        if let Some(mut slot) = self.lock() {
            slot.closed = true;
        }
        self.wake.notify_all();
    }

    pub fn discard(&self) {
        if let Some(mut slot) = self.lock() {
            slot.closed = true;
            slot.store = None;
        }
        self.wake.notify_all();
    }

    pub fn stored_points(&self) -> u64 {
        self.lock()
            .and_then(|slot| slot.store.as_ref().map(PreviewStore::stored_points))
            .unwrap_or(0)
    }

    pub fn read_node(&self, key: &str) -> Result<Vec<u8>, PreviewReadError> {
        let slot = self
            .lock()
            .ok_or_else(|| PreviewReadError::Internal("preview store lock poisoned".to_string()))?;
        match slot.store.as_ref() {
            Some(store) => store.read_node(key),
            None => Err(PreviewReadError::Gone),
        }
    }

    pub fn run_publisher(&self, interval: Duration, mut emit: impl FnMut(PreviewUpdate)) {
        let mut last_published: Option<Instant> = None;
        let Some(mut slot) = self.lock() else {
            return;
        };
        loop {
            if self.is_cancelled() {
                return;
            }
            let has_changes = slot.store.as_ref().is_some_and(PreviewStore::has_changes);
            if !has_changes {
                if slot.closed {
                    return;
                }
                slot = match self.wake.wait_timeout(slot, interval) {
                    Ok((slot, _)) => slot,
                    Err(_) => return,
                };
                continue;
            }
            let wait = last_published
                .map(|at| interval.saturating_sub(at.elapsed()))
                .unwrap_or(Duration::ZERO);
            if !wait.is_zero() {
                slot = match self.wake.wait_timeout(slot, wait) {
                    Ok((slot, _)) => slot,
                    Err(_) => return,
                };
                continue;
            }
            let update = slot.store.as_mut().and_then(PreviewStore::publish);
            drop(slot);
            last_published = Some(Instant::now());
            if let Some(update) = update {
                if self.is_cancelled() {
                    return;
                }
                emit(update);
            }
            slot = match self.lock() {
                Some(slot) => slot,
                None => return,
            };
        }
    }
}
