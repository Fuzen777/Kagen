mod oauth;
mod store;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .manage(oauth::SpikeState::default())
        .manage(store::StoreState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_fuzen_title_bar::init())
            .setup(|app| {
                use tauri::Manager;
                if let Some(window) = app.get_webview_window("main") {
                    tauri_plugin_fuzen_title_bar::set_caption_color(
                        &window.as_ref().window(),
                        tauri_plugin_fuzen_title_bar::CaptionColor {
                            rgb: Some([0x11, 0x11, 0x11]),
                            dark: true,
                        },
                    );
                }
                Ok(())
            });
    }

    builder
        .invoke_handler(tauri::generate_handler![
            oauth::get_spike_info,
            oauth::start_desktop_oauth,
            oauth::prepare_android_oauth,
            oauth::complete_android_oauth,
            oauth::refresh_google_token,
            oauth::list_drive_appdata_readonly,
            oauth::clear_local_session,
            store::load_kagen_data,
            store::save_kagen_data,
            store::compute_dashboard,
            store::compute_insights_view,
            store::upsert_entry,
            store::delete_entry,
            store::delete_series,
            store::apply_entry_override,
            store::remove_entry_override,
            store::apply_edit_forward,
            store::apply_series_details,
            store::apply_default_start_day,
            store::apply_nudge_period_start,
            store::apply_period_starting_balance,
            store::upsert_category,
            store::reorder_categories,
            store::upsert_template,
            store::delete_template,
            store::save_settings_patch,
            store::save_ui_state_patch,
            store::sync_drive_data,
            store::export_backup_json,
            store::import_backup_json,
            store::reset_all_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kagen");
}
