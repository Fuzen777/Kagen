// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) =
        kagen_lib::maybe_clean_up_before_uninstall().or_else(kagen_lib::maybe_run_headless_check)
    {
        std::process::exit(code);
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if kagen_lib::prepare_desktop_startup() {
        std::process::exit(0);
    }
    kagen_lib::run();
}
