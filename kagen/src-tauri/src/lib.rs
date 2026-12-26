mod oauth;
mod reminders_os;
mod store;

pub use reminders_os::maybe_run_headless_check;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn prepare_desktop_startup() -> bool {
    use std::path::PathBuf;
    use tauri_plugin_fuzen_updater::{
        CopyKind, DEFAULT_PORTABLE_MARKER, PortableSwapConfig, apply_staged_on_startup,
        cleanup_stale_files, detect_copy_kind, handle_startup_args,
    };

    handle_startup_args();
    let Ok(exe_path) = std::env::current_exe() else {
        return false;
    };
    let Some(app_root) = exe_path.parent() else {
        return false;
    };
    let copy_kind = detect_copy_kind(app_root, &[DEFAULT_PORTABLE_MARKER.to_string()]);
    let updates_dir = if copy_kind == CopyKind::Portable {
        app_root.join("data").join("updates")
    } else {
        std::env::var_os("APPDATA")
            .map(|appdata| {
                PathBuf::from(appdata)
                    .join("com.fuzen.kagen")
                    .join("updates")
            })
            .unwrap_or_else(|| app_root.join("updates"))
    };
    let exe_name = exe_path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Kagen.exe");
    cleanup_stale_files(app_root, exe_name, &[]);
    apply_staged_on_startup(
        &updates_dir,
        &exe_path,
        env!("CARGO_PKG_VERSION"),
        copy_kind,
        &PortableSwapConfig::default(),
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store_state = store::StoreState::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let (sync_busy, local_lock) = (
        store_state.sync_in_flight_flag(),
        store_state.local_lock_handle(),
    );

    #[cfg_attr(any(target_os = "android", target_os = "ios"), allow(unused_mut))]
    let mut builder = tauri::Builder::default()
        .manage(oauth::SpikeState::default())
        .manage(store_state)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_fuzen_title_bar::init())
            .plugin(
                tauri_plugin_fuzen_updater::Builder::new()
                    .is_busy(move || sync_busy.load(std::sync::atomic::Ordering::SeqCst))
                    .on_before_exit(move || {
                        let _guard = local_lock.lock();
                    })
                    .build(),
            )
            .setup(|app| {
                use tauri::Manager;
                if let Some(win) = app.get_webview_window("main")
                    && !tauri_plugin_fuzen_updater::restore_window_after_update(&win)
                        .unwrap_or(false)
                {
                    let _ = win.show();
                    let _ = win.set_focus();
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
