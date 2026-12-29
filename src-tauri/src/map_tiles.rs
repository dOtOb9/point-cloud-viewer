use pcv_core::map_tiles::{map_tiles_covering as cover, MapTileCover, MapView};

#[tauri::command]
pub fn map_tiles_covering(view: MapView) -> Result<MapTileCover, String> {
    std::panic::catch_unwind(|| cover(&view))
        .map_err(|_| "地図のタイルの計算で内部エラーが起きました".to_string())
}
