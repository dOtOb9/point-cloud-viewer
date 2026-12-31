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
pub use desktop::*;
#[cfg(mobile)]
pub use mobile::*;

#[cfg(desktop)]
pub mod desktop {
    use std::sync::{Mutex, PoisonError};
    use std::time::Duration;

    use tauri::State;
    use tauri_plugin_updater::{Update, UpdaterExt};

    use super::{AppHandle, Channel, UpdateDownloadProgress};

    const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
    const SILENCE_TIMEOUT: Duration = Duration::from_secs(60);

    struct Installer {
        update: Update,
        bytes: Vec<u8>,
    }

    #[derive(Default)]
    pub struct DownloadedUpdate(Mutex<Option<Installer>>);

    impl DownloadedUpdate {
        fn put(&self, installer: Installer) {
            *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(installer);
        }

        fn take(&self) -> Option<Installer> {
            self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
        }
    }

    #[tauri::command]
    pub async fn download_update(
        app: AppHandle,
        downloaded: State<'_, DownloadedUpdate>,
        on_progress: Channel<UpdateDownloadProgress>,
    ) -> Result<(), String> {
        let installer = download(&app, &on_progress)
            .await
            .inspect_err(log_failure)?;
        downloaded.put(installer);
        Ok(())
    }

    #[tauri::command]
    pub async fn install_downloaded_update(
        downloaded: State<'_, DownloadedUpdate>,
    ) -> Result<(), String> {
        let Installer { update, bytes } = downloaded
            .take()
            .ok_or("更新がまだダウンロードされていません")?;
        log::info!("[pcv] {} へ更新する", update.version);
        update
            .install(bytes)
            .map_err(|e| format!("更新をインストールできませんでした: {e}"))
            .inspect_err(log_failure)
    }

    async fn download(
        app: &AppHandle,
        on_progress: &Channel<UpdateDownloadProgress>,
    ) -> Result<Installer, String> {
        let update = app
            .updater_builder()
            .configure_client(|client| {
                client
                    .connect_timeout(CONNECT_TIMEOUT)
                    .read_timeout(SILENCE_TIMEOUT)
            })
            .build()
            .map_err(|e| format!("更新の設定を読めませんでした: {e}"))?
            .check()
            .await
            .map_err(|e| format!("更新の情報を取れませんでした: {e}"))?
            .ok_or("今のバージョンより新しい更新が見つかりませんでした")?;

        let mut received_bytes = 0;
        let bytes = update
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
        Ok(Installer { update, bytes })
    }

    fn log_failure(message: &String) {
        log::error!("[pcv] {message}");
    }
}

#[cfg(mobile)]
pub mod mobile {
    use super::{AppHandle, Channel, UpdateDownloadProgress};

    const NOT_AVAILABLE: &str = "この端末では、リリースページから更新してください";

    #[tauri::command]
    pub async fn download_update(
        _app: AppHandle,
        _on_progress: Channel<UpdateDownloadProgress>,
    ) -> Result<(), String> {
        Err(NOT_AVAILABLE.into())
    }

    #[tauri::command]
    pub async fn install_downloaded_update() -> Result<(), String> {
        Err(NOT_AVAILABLE.into())
    }
}
