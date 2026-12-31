mod app_update;
mod blocking;
mod conversion;
mod conversion_preview;
mod converted_files;
mod copc_pool;
mod copc_state;
#[cfg(test)]
mod emit_sites_test;
mod export;
mod map_tiles;
mod pinch_zoom;
mod tools;

use conversion::ConversionState;
use conversion_preview::PreviewState;
use copc_state::CopcState;
use tauri::Manager;

#[cfg(target_os = "android")]
const ANDROID_LOG_TAG: &str = "pcv";

fn init_logging() {
    #[cfg(target_os = "android")]
    {
        android_logger::init_once(
            android_logger::Config::default()
                .with_max_level(log::LevelFilter::Info)
                .with_tag(ANDROID_LOG_TAG),
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    }
}

fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        log::error!("[pcv] panic: {info}");
    }));
}

#[cfg(target_os = "android")]
fn setup_android_temp_dir(app: &tauri::App) {
    match app.path().app_cache_dir() {
        Ok(cache_dir) => {
            conversion::redirect_os_temp_dir(&cache_dir);
            log::info!(
                "[pcv] Android: TMPDIRをアプリのキャッシュディレクトリへ向けた: {}",
                cache_dir.display()
            );
        }
        Err(e) => {
            log::error!(
                "[pcv] アプリのキャッシュディレクトリを取得できなかった。変換時の一時ファイルが書き込めない可能性がある: {e}"
            );
        }
    }
}

#[cfg(not(target_os = "android"))]
fn setup_android_temp_dir(_app: &tauri::App) {}

#[tauri::command]
fn report_diagnostic(message: String) {
    println!("[frontend] {message}");
}

#[derive(Debug, PartialEq, Eq)]
struct PcvNodeRequest {
    generation: u64,
    key: pcv_core::NodeKey,
}

fn parse_pcv_path(path: &str) -> Result<PcvNodeRequest, String> {
    let segment = path.strip_prefix('/').unwrap_or(path);
    let decoded = percent_encoding::percent_decode_str(segment).decode_utf8_lossy();

    let Some((generation_str, key_str)) = decoded.split_once('/') else {
        return Err(format!(
            "unknown pcv:// path (expected /<generation>/<level>-<x>-<y>-<z>): {decoded}"
        ));
    };
    let generation = generation_str
        .parse::<u64>()
        .map_err(|_| format!("invalid generation in pcv:// path: {generation_str}"))?;
    let key = key_str
        .parse::<pcv_core::NodeKey>()
        .map_err(|_| format!("unknown pcv:// node key: {key_str}"))?;
    Ok(PcvNodeRequest { generation, key })
}

fn handle_pcv_protocol(
    ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    if let Some(preview_request) = conversion_preview::parse_preview_path(request.uri().path()) {
        handle_preview_node_request(&ctx, preview_request, responder);
        return;
    }
    let PcvNodeRequest { generation, key } = match parse_pcv_path(request.uri().path()) {
        Ok(request) => request,
        Err(message) => {
            responder.respond(bad_request_response(&message));
            return;
        }
    };

    let app_handle = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle.state::<CopcState>();
        let response = match copc_state::read_node_bytes(&state, generation, key) {
            Ok(bytes) => octet_stream_response(bytes),
            Err(copc_state::ReadNodeError::Normal(message)) => {
                log::warn!("[pcv] failed to serve node {key}: {message}");
                bad_request_response(&message)
            }
            Err(copc_state::ReadNodeError::Panicked(message)) => {
                log::error!("[pcv] node {key} read panicked: {message}");
                internal_server_error_response(&message)
            }
            Err(copc_state::ReadNodeError::Stale) => {
                log::debug!(
                    "[pcv] discarding stale request for node {key} (requested generation {generation})"
                );
                stale_generation_response()
            }
        };
        responder.respond(response);
    });
}

fn handle_preview_node_request(
    ctx: &tauri::UriSchemeContext<'_, tauri::Wry>,
    parsed: Result<conversion_preview::PreviewNodeRequest, String>,
    responder: tauri::UriSchemeResponder,
) {
    let request = match parsed {
        Ok(request) => request,
        Err(message) => {
            responder.respond(bad_request_response(&message));
            return;
        }
    };
    let app_handle = ctx.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_handle.state::<PreviewState>();
        let result = read_preview_node_catching_panic(|| {
            state.read_node(request.conversion_id, &request.key)
        });
        responder.respond(preview_node_response(result));
    });
}

fn read_preview_node_catching_panic(
    read: impl FnOnce() -> Result<Vec<u8>, pcv_convert::preview::PreviewReadError>,
) -> Result<Vec<u8>, pcv_convert::preview::PreviewReadError> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(read)).unwrap_or_else(|panic| {
        let message = panic
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| panic.downcast_ref::<String>().cloned())
            .unwrap_or_default();
        log::error!("[pcv] preview node read panicked: {message}");
        Err(pcv_convert::preview::PreviewReadError::Internal(format!(
            "下見のノードの読み出し中に panic が発生した: {message}"
        )))
    })
}

fn preview_node_response(
    result: Result<Vec<u8>, pcv_convert::preview::PreviewReadError>,
) -> tauri::http::Response<Vec<u8>> {
    use pcv_convert::preview::PreviewReadError;
    match result {
        Ok(bytes) => octet_stream_response(bytes),
        Err(PreviewReadError::InvalidKey(key)) => {
            bad_request_response(&format!("unknown pcv:// preview node key: {key}"))
        }
        Err(PreviewReadError::Gone) => stale_generation_response(),
        Err(PreviewReadError::Internal(message)) => internal_server_error_response(&message),
    }
}

fn allow_fetch_from_dev_server_origin(
    response: tauri::http::response::Builder,
) -> tauri::http::response::Builder {
    response.header(tauri::http::header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
}

fn octet_stream_response(body: Vec<u8>) -> tauri::http::Response<Vec<u8>> {
    allow_fetch_from_dev_server_origin(tauri::http::Response::builder())
        .status(tauri::http::StatusCode::OK)
        .header(
            tauri::http::header::CONTENT_TYPE,
            "application/octet-stream",
        )
        .body(body)
        .unwrap()
}

fn bad_request_response(message: &str) -> tauri::http::Response<Vec<u8>> {
    allow_fetch_from_dev_server_origin(tauri::http::Response::builder())
        .status(tauri::http::StatusCode::BAD_REQUEST)
        .header(tauri::http::header::CONTENT_TYPE, "text/plain")
        .body(message.as_bytes().to_vec())
        .unwrap()
}

fn internal_server_error_response(message: &str) -> tauri::http::Response<Vec<u8>> {
    allow_fetch_from_dev_server_origin(tauri::http::Response::builder())
        .status(tauri::http::StatusCode::INTERNAL_SERVER_ERROR)
        .header(tauri::http::header::CONTENT_TYPE, "text/plain")
        .body(message.as_bytes().to_vec())
        .unwrap()
}

fn stale_generation_response() -> tauri::http::Response<Vec<u8>> {
    allow_fetch_from_dev_server_origin(tauri::http::Response::builder())
        .status(tauri::http::StatusCode::CONFLICT)
        .header(tauri::http::header::CONTENT_TYPE, "text/plain")
        .body(b"stale generation (file was switched)".to_vec())
        .unwrap()
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.cleanup_before_exit();
    end_process_without_cpp_destructors();
}

#[cfg(target_os = "android")]
fn end_process_without_cpp_destructors() {
    // SAFETY: _exit takes any status, has no preconditions, and never returns.
    unsafe { libc::_exit(0) }
}

#[cfg(not(target_os = "android"))]
fn end_process_without_cpp_destructors() {
    std::process::exit(0)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_logging();
    install_panic_hook();
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_update::DownloadedUpdate::default());
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(CopcState::default())
        .manage(ConversionState::default())
        .manage(PreviewState::default())
        .manage(tools::RasterPreviewState::default())
        .setup(|app| {
            setup_android_temp_dir(app);
            pinch_zoom::enable(app);
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("pcv", handle_pcv_protocol)
        .invoke_handler(tauri::generate_handler![
            report_diagnostic,
            exit_app,
            app_update::download_update,
            app_update::install_downloaded_update,
            copc_state::open_copc,
            copc_state::close_copc,
            conversion::start_las_conversion,
            conversion::start_multi_las_conversion,
            conversion::cancel_las_conversion,
            converted_files::list_converted_files,
            converted_files::remove_converted_files,
            conversion_preview::discard_preview,
            tools::extract_copc,
            tools::merge_copcs,
            tools::rasterize_copc,
            tools::raster_preview_open,
            tools::raster_preview_render,
            tools::raster_preview_close,
            tools::save_tool_file,
            tools::export_point_cloud,
            tools::save_text_file,
            conversion::supports_custom_temp_dir,
            copc_state::read_section_profile,
            tools::compute_section_line,
            tools::thin_copc,
            tools::filter_copc,
            tools::dtm_copc,
            map_tiles::map_tiles_covering
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use pcv_core::NodeKey;

    #[test]
    fn every_pcv_response_allows_fetch_from_the_dev_server_origin() {
        let responses = [
            octet_stream_response(vec![1, 2, 3]),
            bad_request_response("bad"),
            internal_server_error_response("panic"),
            stale_generation_response(),
        ];
        for response in responses {
            assert_eq!(
                response
                    .headers()
                    .get(tauri::http::header::ACCESS_CONTROL_ALLOW_ORIGIN)
                    .map(|value| value.as_bytes()),
                Some(&b"*"[..])
            );
        }
    }

    #[test]
    fn parses_node_path_unencoded() {
        assert_eq!(
            parse_pcv_path("/0/1-1-1-1"),
            Ok(PcvNodeRequest {
                generation: 0,
                key: NodeKey {
                    level: 1,
                    x: 1,
                    y: 1,
                    z: 1,
                },
            })
        );
    }

    #[test]
    fn parses_node_path_as_sent_by_convert_file_src_on_windows_and_android() {
        assert_eq!(
            parse_pcv_path("/0%2F1-1-1-1"),
            Ok(PcvNodeRequest {
                generation: 0,
                key: NodeKey {
                    level: 1,
                    x: 1,
                    y: 1,
                    z: 1,
                },
            })
        );
    }

    #[test]
    fn generation_with_multiple_digits_and_negative_coordinates_decode_correctly() {
        assert_eq!(
            parse_pcv_path("/42%2F3-0-0-0"),
            Ok(PcvNodeRequest {
                generation: 42,
                key: NodeKey {
                    level: 3,
                    x: 0,
                    y: 0,
                    z: 0,
                },
            })
        );
    }

    #[test]
    fn rejects_legacy_colon_separated_path() {
        assert!(parse_pcv_path("/0%3A1-1-1-1").is_err());
        assert!(parse_pcv_path("/0:1-1-1-1").is_err());
    }

    #[test]
    fn rejects_invalid_generation() {
        let err = parse_pcv_path("/abc/1-1-1-1").unwrap_err();
        assert!(
            err.contains("invalid generation"),
            "unexpected message: {err}"
        );
    }

    #[test]
    fn rejects_invalid_node_key() {
        let err = parse_pcv_path("/0/not-a-key").unwrap_err();
        assert!(
            err.contains("unknown pcv:// node key"),
            "unexpected message: {err}"
        );
    }

    #[test]
    fn the_copc_parser_never_takes_a_preview_path_for_a_node() {
        for path in ["/preview/3/cell-0-0@g1", "/preview%2F3%2Fcell-0-0%40g1"] {
            assert!(parse_pcv_path(path).is_err(), "{path}");
            assert!(
                conversion_preview::parse_preview_path(path).is_some(),
                "{path}"
            );
        }
    }

    #[test]
    fn answers_a_preview_node_read_with_the_status_for_its_result() {
        use pcv_convert::preview::PreviewReadError;
        let status = |result| preview_node_response(result).status().as_u16();
        assert_eq!(status(Ok(vec![1, 2, 3])), 200);
        assert_eq!(status(Err(PreviewReadError::InvalidKey("x".into()))), 400);
        assert_eq!(status(Err(PreviewReadError::Gone)), 409);
        assert_eq!(status(Err(PreviewReadError::Internal("x".into()))), 500);
    }

    #[test]
    fn turns_a_panic_while_reading_a_preview_node_into_an_internal_error() {
        let result = read_preview_node_catching_panic(|| panic!("broken store"));
        assert!(matches!(
            result,
            Err(pcv_convert::preview::PreviewReadError::Internal(ref message)) if message.contains("broken store")
        ));
        assert_eq!(preview_node_response(result).status().as_u16(), 500);
    }

    #[test]
    fn rejects_path_without_separator() {
        for path in ["/not-a-node", "/123"] {
            let err = parse_pcv_path(path).unwrap_err();
            assert!(
                err.contains("unknown pcv:// path"),
                "unexpected message for {path}: {err}"
            );
        }
    }
}
