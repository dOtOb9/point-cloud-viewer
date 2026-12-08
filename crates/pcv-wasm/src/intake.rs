use std::cell::RefCell;
use std::rc::Rc;
use std::time::Duration;

use copc_core::{deserialize_le, LasPointRecord, StreamingLayout};
use copc_writer::SpillWriter;
use pcv_core::conversion_preview::{sample_level, PreviewPoint, PreviewStore};
use web_time::Instant;

pub type SharedPreviewStore = Rc<RefCell<PreviewStore>>;

pub struct ConversionIntake {
    spill: SpillWriter,
    preview: Option<SharedPreviewStore>,
    points_fed: u64,
    spill_write: Duration,
    preview_intake: Duration,
}

impl ConversionIntake {
    pub fn new(spill: SpillWriter) -> ConversionIntake {
        ConversionIntake {
            spill,
            preview: None,
            points_fed: 0,
            spill_write: Duration::ZERO,
            preview_intake: Duration::ZERO,
        }
    }

    pub fn attach_preview(&mut self, store: SharedPreviewStore) {
        self.preview = Some(store);
    }

    pub fn points_fed(&self) -> u64 {
        self.points_fed
    }

    pub fn spill_write(&self) -> Duration {
        self.spill_write
    }

    pub fn preview_intake(&self) -> Duration {
        self.preview_intake
    }

    pub fn push_records(&mut self, records: &[LasPointRecord]) -> Result<(), String> {
        let first_index = self.points_fed;
        let push_start = Instant::now();
        for record in records {
            self.spill.push(record).map_err(|e| e.to_string())?;
            self.points_fed += 1;
        }
        self.spill_write += push_start.elapsed();

        if let Some(store) = &self.preview {
            let preview_start = Instant::now();
            offer_to_preview(store, first_index, records)?;
            self.preview_intake += preview_start.elapsed();
        }
        Ok(())
    }

    pub fn into_spill(self) -> SpillWriter {
        self.spill
    }
}

pub fn deserialize_records(
    bytes: &[u8],
    layout: &StreamingLayout,
) -> Result<Vec<LasPointRecord>, String> {
    let width = layout.record_width();
    if !bytes.len().is_multiple_of(width) {
        return Err(format!(
            "展開Workerから受け取ったバイト列({} バイト)がrecordWidth({width})の倍数ではない",
            bytes.len()
        ));
    }
    bytes
        .chunks_exact(width)
        .map(|chunk| deserialize_le(chunk, layout).map_err(|e| e.to_string()))
        .collect()
}

fn offer_to_preview(
    store: &SharedPreviewStore,
    first_index: u64,
    records: &[LasPointRecord],
) -> Result<(), String> {
    let mut store = store
        .try_borrow_mut()
        .map_err(|_| "the preview store is borrowed while points are added".to_string())?;
    let coarseness = store.coarseness();
    let kept: Vec<PreviewPoint> = (first_index..)
        .zip(records)
        .filter(|(index, _)| sample_level(*index) >= coarseness)
        .map(|(index, record)| PreviewPoint::of_record(index, record))
        .collect();
    if !kept.is_empty() {
        store.add(&kept);
    }
    Ok(())
}
