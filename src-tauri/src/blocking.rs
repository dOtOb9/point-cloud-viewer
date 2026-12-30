use crate::conversion::panic_message;

pub async fn run_blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let joined = tauri::async_runtime::spawn_blocking(move || {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).unwrap_or_else(|panic| {
            let message = panic_message(panic.as_ref());
            log::error!("[command] panicked: {message}");
            Err(format!("内部エラー(panic): {message}"))
        })
    })
    .await;
    joined.unwrap_or_else(|e| Err(format!("処理を実行できなかった: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_blocking_works_off_the_calling_thread_and_returns_the_result() {
        let caller = std::thread::current().id();
        let worker =
            tauri::async_runtime::block_on(run_blocking(|| Ok(std::thread::current().id())));
        assert_ne!(worker, Ok(caller));
    }

    #[test]
    fn run_blocking_turns_a_panic_into_an_error() {
        let result: Result<(), String> =
            tauri::async_runtime::block_on(run_blocking(|| panic!("boom")));
        assert_eq!(result, Err("内部エラー(panic): boom".to_string()));
    }
}
