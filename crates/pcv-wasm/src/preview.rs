use std::cell::RefCell;
use std::rc::Rc;

use pcv_core::conversion_preview::{PreviewReadError, PreviewSource, PreviewStore, PreviewUpdate};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::intake::{ConversionIntake, SharedPreviewStore};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PreviewNodeDto {
    pub key: String,
    pub position_key: String,
    pub point_count: u32,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PreviewReplacementDto {
    pub old_key: String,
    pub new_key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ConversionPreviewDto {
    pub conversion_id: f64,
    pub total_points: f64,
    pub has_color: bool,
    pub bounds_min: [f64; 3],
    pub bounds_max: [f64; 3],
    pub nodes: Vec<PreviewNodeDto>,
    pub replacements: Vec<PreviewReplacementDto>,
}

pub fn conversion_preview_dto(conversion_id: f64, update: PreviewUpdate) -> ConversionPreviewDto {
    ConversionPreviewDto {
        conversion_id,
        total_points: update.source.total_points as f64,
        has_color: update.source.has_color,
        bounds_min: update.source.bounds_min,
        bounds_max: update.source.bounds_max,
        nodes: update
            .nodes
            .into_iter()
            .map(|n| PreviewNodeDto {
                key: n.key,
                position_key: n.position_key,
                point_count: n.point_count,
                bounds_min: n.bounds_min,
                bounds_max: n.bounds_max,
            })
            .collect(),
        replacements: update
            .replacements
            .into_iter()
            .map(|r| PreviewReplacementDto {
                old_key: r.old_key,
                new_key: r.new_key,
            })
            .collect(),
    }
}

pub fn node_or_gone(read: Result<Vec<u8>, PreviewReadError>) -> Result<Option<Vec<u8>>, String> {
    match read {
        Ok(bytes) => Ok(Some(bytes)),
        Err(PreviewReadError::Gone) => Ok(None),
        Err(PreviewReadError::InvalidKey(key)) => Err(format!("not a preview node key: {key}")),
        Err(PreviewReadError::Internal(message)) => Err(message),
    }
}

pub struct PreviewHandle {
    conversion_id: f64,
    store: SharedPreviewStore,
}

impl PreviewHandle {
    pub fn new(conversion_id: f64, store: SharedPreviewStore) -> PreviewHandle {
        PreviewHandle {
            conversion_id,
            store,
        }
    }

    pub fn publish(&self) -> Result<Option<ConversionPreviewDto>, String> {
        let mut store = self
            .store
            .try_borrow_mut()
            .map_err(|_| "the preview store is borrowed while it is published".to_string())?;
        Ok(store
            .publish()
            .map(|update| conversion_preview_dto(self.conversion_id, update)))
    }

    pub fn read_node(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
        let store = self
            .store
            .try_borrow()
            .map_err(|_| "the preview store is borrowed while a node is read".to_string())?;
        node_or_gone(store.read_node(key))
    }

    pub fn retained_bytes(&self) -> Result<usize, String> {
        let store = self
            .store
            .try_borrow()
            .map_err(|_| "the preview store is borrowed while it is measured".to_string())?;
        Ok(store.retained_bytes())
    }
}

#[wasm_bindgen]
pub struct WasmPreview {
    handle: PreviewHandle,
}

impl WasmPreview {
    pub(crate) fn new(handle: PreviewHandle) -> WasmPreview {
        WasmPreview { handle }
    }
}

#[wasm_bindgen]
impl WasmPreview {
    #[wasm_bindgen(js_name = publish)]
    pub fn publish(&self) -> Result<JsValue, JsValue> {
        match self.handle.publish().map_err(|e| JsValue::from_str(&e))? {
            None => Ok(JsValue::NULL),
            Some(dto) => {
                serde_wasm_bindgen::to_value(&dto).map_err(|e| JsValue::from_str(&e.to_string()))
            }
        }
    }

    #[wasm_bindgen(js_name = readNode)]
    pub fn read_node(&self, key: &str) -> Result<Option<Vec<u8>>, JsValue> {
        self.handle
            .read_node(key)
            .map_err(|e| JsValue::from_str(&e))
    }

    #[wasm_bindgen(js_name = retainedBytes)]
    pub fn retained_bytes(&self) -> Result<f64, JsValue> {
        self.handle
            .retained_bytes()
            .map(|bytes| bytes as f64)
            .map_err(|e| JsValue::from_str(&e))
    }
}

pub fn start_preview(
    intake: &mut ConversionIntake,
    source: PreviewSource,
    conversion_id: f64,
    cap: u64,
) -> Option<PreviewHandle> {
    let store = Rc::new(RefCell::new(PreviewStore::new(source, cap)?));
    intake.attach_preview(store.clone());
    Some(PreviewHandle::new(conversion_id, store))
}
