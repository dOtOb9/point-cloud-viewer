use std::sync::Arc;

use copc_core::LasPointRecord;

use super::channel::PreviewChannel;
use super::store::{sample_level, PreviewPoint, PreviewSource, PreviewStore};
use super::PreviewSink;

pub const PREVIEW_PENDING_LIMIT: usize = 64 * 1024;

pub struct PreviewFeed {
    channel: Arc<PreviewChannel>,
    cap: u64,
    coarseness: Option<u32>,
    pending: Vec<PreviewPoint>,
}

impl PreviewFeed {
    pub fn new(channel: Arc<PreviewChannel>, cap: u64) -> PreviewFeed {
        PreviewFeed {
            channel,
            cap,
            coarseness: None,
            pending: Vec::new(),
        }
    }

    pub fn is_receiving(&self) -> bool {
        self.coarseness.is_some()
    }

    pub fn pending_points(&self) -> usize {
        self.pending.len()
    }

    fn flush(&mut self) {
        if self.pending.is_empty() {
            return;
        }
        self.coarseness = self.channel.add(&self.pending);
        self.pending.clear();
    }
}

impl PreviewSink for PreviewFeed {
    fn begin(&mut self, source: &PreviewSource) {
        self.coarseness = None;
        if self.channel.is_cancelled() {
            return;
        }
        if let Some(store) = PreviewStore::new(*source, self.cap) {
            self.coarseness = Some(store.coarseness());
            self.channel.start(store);
        }
    }

    fn accept(&mut self, index: u64, point: &LasPointRecord) {
        let Some(coarseness) = self.coarseness else {
            return;
        };
        if sample_level(index) < coarseness {
            return;
        }
        self.pending.push(PreviewPoint {
            index,
            position: [point.x, point.y, point.z],
            rgb: [point.red, point.green, point.blue],
            intensity: point.intensity,
            classification: point.classification,
        });
        if self.pending.len() >= PREVIEW_PENDING_LIMIT {
            self.flush();
        }
    }

    fn end_of_batch(&mut self) {
        self.flush();
    }
}
