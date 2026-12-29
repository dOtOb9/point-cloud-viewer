#[cfg(windows)]
pub fn let_other_threads_run_first() {
    use windows_sys::Win32::System::Threading::{
        GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
    };
    // SAFETY: GetCurrentThread returns a pseudo handle that is always valid for the calling thread.
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL) };
}

#[cfg(not(windows))]
pub fn let_other_threads_run_first() {}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows_sys::Win32::System::Threading::{
        GetCurrentThread, GetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
    };

    #[test]
    fn lowers_only_the_calling_thread() {
        let lowered = std::thread::spawn(|| {
            let_other_threads_run_first();
            current_priority()
        })
        .join()
        .expect("thread");
        assert_eq!(lowered, THREAD_PRIORITY_BELOW_NORMAL);
        assert_ne!(current_priority(), THREAD_PRIORITY_BELOW_NORMAL);
    }

    fn current_priority() -> i32 {
        // SAFETY: GetCurrentThread returns a pseudo handle that is always valid for the calling thread.
        unsafe { GetThreadPriority(GetCurrentThread()) }
    }
}
