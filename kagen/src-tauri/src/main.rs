// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = kagen_lib::maybe_run_headless_check() {
        std::process::exit(code);
    }
    kagen_lib::run();
}
