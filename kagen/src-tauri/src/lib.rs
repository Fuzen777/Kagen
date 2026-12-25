mod oauth;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(oauth::SpikeState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![
            oauth::get_spike_info,
            oauth::start_desktop_oauth,
            oauth::prepare_android_oauth,
            oauth::complete_android_oauth,
            oauth::refresh_google_token,
            oauth::list_drive_appdata_readonly,
            oauth::clear_local_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kagen");
}
