mod oauth;
mod reminders_os;
mod store;

pub use reminders_os::maybe_run_headless_check;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .manage(oauth::SpikeState::default())
        .manage(store::StoreState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder.plugin(tauri_plugin_fuzen_title_bar::init());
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
            store::compute_savings_view,
            store::upsert_savings_adjustment,
            store::delete_savings_adjustment,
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
            store::delete_category,
            store::upsert_template,
            store::delete_template,
            store::save_settings_patch,
            store::save_ui_state_patch,
            store::get_sync_meta,
            store::sync_drive_data,
            store::export_backup_json,
            store::import_backup_json,
            store::reset_all_data,
            store::set_cancel_reminder,
            store::mark_subscription_cancelled,
            store::snooze_cancel_reminder,
            store::dismiss_cancel_reminder,
            reminders_os::sync_reminder_notifications,
            reminders_os::get_reminder_notification_status,
            reminders_os::send_test_reminder_notification,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kagen");
}
