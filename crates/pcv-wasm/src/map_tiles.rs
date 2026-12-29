use pcv_core::map_tiles::{map_tiles_covering as cover, MapView};
use wasm_bindgen::prelude::*;

use crate::to_js_error;

#[wasm_bindgen(js_name = mapTilesCovering)]
pub fn map_tiles_covering(view: JsValue) -> Result<JsValue, JsValue> {
    let view: MapView = serde_wasm_bindgen::from_value(view).map_err(to_js_error)?;
    serde_wasm_bindgen::to_value(&cover(&view)).map_err(to_js_error)
}
