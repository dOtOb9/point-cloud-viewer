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

    pub fn holds_store(&self) -> bool {
        self.lock().is_some_and(|slot| slot.store.is_some())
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

    pub fn run_publisher(
        &self,
        interval: Duration,
        mut emit: impl FnMut(PreviewUpdate),
    ) -> Duration {
        let mut last_published: Option<Instant> = None;
        let mut publishing = Duration::ZERO;
        let Some(mut slot) = self.lock() else {
            return publishing;
        };
        loop {
            let step = next_publisher_step(PublisherView {
                cancelled: self.is_cancelled(),
                closed: slot.closed,
                has_changes: slot.store.as_ref().is_some_and(PreviewStore::has_changes),
                since_last_publish: last_published.map(|at| at.elapsed()),
                interval,
            });
            let wait = match step {
                PublisherStep::Stop => return publishing,
                PublisherStep::Wait(wait) => wait,
                PublisherStep::Publish => {
                    let started = Instant::now();
                    let update = slot.store.as_mut().and_then(PreviewStore::publish);
                    publishing += started.elapsed();
                    drop(slot);
                    last_published = Some(Instant::now());
                    if let Some(update) = update {
                        emit(update);
                    }
                    slot = match self.lock() {
                        Some(slot) => slot,
                        None => return publishing,
                    };
                    continue;
                }
            };
            slot = match self.wake.wait_timeout(slot, wait) {
                Ok((slot, _)) => slot,
                Err(_) => return publishing,
            };
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PublisherView {
    pub cancelled: bool,
    pub closed: bool,
    pub has_changes: bool,
    pub since_last_publish: Option<Duration>,
    pub interval: Duration,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PublisherStep {
    Publish,
    Wait(Duration),
    Stop,
}

pub fn next_publisher_step(view: PublisherView) -> PublisherStep {
    if view.cancelled {
        return PublisherStep::Stop;
    }
    if !view.has_changes {
        return if view.closed {
            PublisherStep::Stop
        } else {
            PublisherStep::Wait(view.interval)
        };
    }
    if view.closed {
        return PublisherStep::Publish;
    }
    match view.since_last_publish {
        None => PublisherStep::Publish,
        Some(since) if since >= view.interval => PublisherStep::Publish,
        Some(since) => PublisherStep::Wait(view.interval - since),
    }
}
