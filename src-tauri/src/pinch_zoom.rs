#[cfg(windows)]
pub fn enable(app: &tauri::App) {
    use tauri::Manager;

    for (label, window) in app.webview_windows() {
        let requested = window.with_webview(|webview| match enable_on_webview2(&webview) {
            Ok(settings) => log::info!(
                "[pcv] WebView2 zoom settings: IsPinchZoomEnabled={}, IsZoomControlEnabled={}",
                settings.pinch_zoom,
                settings.zoom_control
            ),
            Err(e) => log::warn!("[pcv] could not enable pinch zoom: {e}"),
        });
        if let Err(e) = requested {
            log::warn!("[pcv] could not reach the webview of window {label}: {e}");
        }
    }
}

#[cfg(not(windows))]
pub fn enable(_app: &tauri::App) {}

#[cfg(windows)]
struct ZoomSettings {
    pinch_zoom: bool,
    zoom_control: bool,
}

#[cfg(windows)]
fn enable_on_webview2(
    webview: &tauri::webview::PlatformWebview,
) -> windows_core::Result<ZoomSettings> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings5;
    use windows_core::{Interface, BOOL};

    let mut pinch_zoom = BOOL::default();
    let mut zoom_control = BOOL::default();
    // SAFETY: with_webview runs this on the thread that owns the controller, and the out pointers are live locals.
    unsafe {
        let settings = webview.controller().CoreWebView2()?.Settings()?;
        let settings5: ICoreWebView2Settings5 = settings.cast()?;
        settings5.SetIsPinchZoomEnabled(true)?;
        settings5.IsPinchZoomEnabled(&mut pinch_zoom)?;
        settings.IsZoomControlEnabled(&mut zoom_control)?;
    }
    Ok(ZoomSettings {
        pinch_zoom: pinch_zoom.as_bool(),
        zoom_control: zoom_control.as_bool(),
    })
}
