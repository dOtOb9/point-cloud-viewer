#[path = "../tests/sample/mod.rs"]
mod sample;

use pcv_gpkg::write_geopackage;
use wasm_bindgen::prelude::{wasm_bindgen, JsError};

#[wasm_bindgen]
pub fn write_sample_geopackage() -> Result<Vec<u8>, JsError> {
    write_geopackage(&sample::measurements(), Some(&sample::crs()))
        .map_err(|error| JsError::new(&error.to_string()))
}
