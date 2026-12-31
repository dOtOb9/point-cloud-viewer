use serde::Serialize;
use tauri::ipc::Channel;
use tauri::AppHandle;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDownloadProgress {
    received_bytes: u64,
    total_bytes: Option<u64>,
}

#[cfg(desktop)]
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    on_progress: Channel<UpdateDownloadProgress>,
) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;

    let updater = app
        .updater()
        .map_err(|e| format!("更新の設定を読めませんでした: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("更新の情報を取れませんでした: {e}"))?
        .ok_or("今のバージョンより新しい更新が見つかりませんでした")?;

    let mut received_bytes = 0;
    let installer = update
        .download(
            |chunk_bytes, total_bytes| {
                received_bytes += chunk_bytes as u64;
                let progress = UpdateDownloadProgress {
                    received_bytes,
                    total_bytes,
                };
                if let Err(e) = on_progress.send(progress) {
                    log::warn!("[pcv] 更新の進み具合を画面に送れませんでした: {e}");
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("更新をダウンロードできませんでした: {e}"))?;

    log::info!("[pcv] {} へ更新する", update.version);
    update
        .install(installer)
        .map_err(|e| format!("更新をインストールできませんでした: {e}"))
}

#[cfg(mobile)]
#[tauri::command]
pub async fn install_update(
    _app: AppHandle,
    _on_progress: Channel<UpdateDownloadProgress>,
) -> Result<(), String> {
    Err("この端末では、リリースページから更新してください".into())
}
