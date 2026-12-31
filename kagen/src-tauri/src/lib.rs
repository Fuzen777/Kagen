mod android_update;
mod backdrop;
mod budget_file;
mod data_location;
mod oauth;
mod reminders_os;
mod store;

/// True in Kagen Dev, which runs beside the daily app with its own data, Drive file and name.
pub const IS_DEV_BUILD: bool = tauri_plugin_fuzen_dev::is_dev_build!();
pub const APP_NAME: &str = if IS_DEV_BUILD { "Kagen Dev" } else { "Kagen" };

pub use reminders_os::{maybe_clean_up_before_uninstall, maybe_run_headless_check};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn prepare_desktop_startup() -> bool {
    use fuzen_launch::{
        DataMoveOptions, DataMoveRequest, DeelevateOptions, DeelevateOutcome,
        move_data_for_restart, try_deelevate_current_process,
    };
    use tauri_plugin_fuzen_updater::{
        DEFAULT_PORTABLE_MARKER, PortableSwapConfig, apply_staged_on_startup, cleanup_stale_files,
        detect_copy_kind, handle_startup_args,
    };

    let deelevate_options = DeelevateOptions::new().with_opt_out_flag("--check-reminders");
    if matches!(
        try_deelevate_current_process(&deelevate_options),
        DeelevateOutcome::Relaunched
    ) {
        return true;
    }

    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let Ok(exe_path) = std::env::current_exe() else {
        return false;
    };
    let Some(app_root) = exe_path.parent() else {
        return false;
    };

    // Kagen Dev keeps its data in one place and never updates itself.
    if IS_DEV_BUILD {
        handle_startup_args();
        return false;
    }

    let roaming_dir = data_location::real_roaming_app_data_dir();
    let _ = data_location::migrate_kagen_legacy_marker(app_root, &roaming_dir);
    if let Some(move_request) = DataMoveRequest::parse_args(&raw_args) {
        let _ = move_data_for_restart(
            app_root,
            &roaming_dir,
            move_request,
            &DataMoveOptions::default(),
        );
    }

    handle_startup_args();

    let updates_dir = data_location::resolve_desktop_location()
        .map(|resolved| resolved.data_dir.join("updates"))
        .unwrap_or_else(|| roaming_dir.join("updates"));
    let copy_kind = detect_copy_kind(app_root, &[DEFAULT_PORTABLE_MARKER.to_string()]);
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

    let mut builder = tauri::Builder::default()
        .manage(oauth::SpikeState::default())
        .manage(store_state)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init());
    if IS_DEV_BUILD {
        builder = builder.plugin(tauri_plugin_fuzen_dev::init());
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = tauri_plugin_fuzen_updater::Builder::new()
            .dev_build(IS_DEV_BUILD)
            .is_busy(move || sync_busy.load(std::sync::atomic::Ordering::SeqCst))
            .on_before_exit(move || {
                let _guard = local_lock.lock();
            })
            .register(
                builder
                    .plugin(tauri_plugin_fuzen_title_bar::init())
                    .plugin(tauri_plugin_fuzen_backdrop::init()),
            )
            .setup(|app| {
                use tauri::Manager;
                let main_window = app.get_webview_window("main");
                #[cfg(windows)]
                if let Some(win) = &main_window {
                    let dark = !matches!(win.theme(), Ok(tauri::Theme::Light));
                    backdrop::paint_solid(win, dark);
                }
                if let Some(win) = main_window
                    && !tauri_plugin_fuzen_updater::restore_window_after_update(&win)
                        .unwrap_or(false)
                {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
                Ok(())
            });
    }

    let builder = builder.invoke_handler(tauri::generate_handler![
        oauth::get_spike_info,
        oauth::start_desktop_oauth,
        oauth::prepare_android_oauth,
        oauth::complete_android_oauth,
        oauth::refresh_google_token,
        oauth::list_drive_appdata_readonly,
        oauth::clear_local_session,
        store::load_kagen_data,
        store::has_budget,
        store::complete_setup,
        store::save_kagen_data,
        store::compute_dashboard,
        store::compute_insights_view,
        store::compute_savings_view,
        store::compute_recurring_rules_view,
        store::compute_entries_history_view,
        store::upsert_savings_adjustment,
        store::delete_savings_adjustment,
        store::upsert_entry,
        store::delete_entry,
        store::delete_series,
        store::list_period_starts,
        store::preview_early_payment,
        store::pay_early_cmd,
        store::confirm_payment_cmd,
        store::compute_stop_options,
        store::stop_entry_cmd,
        store::keep_renewing_cmd,
        store::preview_plan_change,
        store::change_plan_cmd,
        store::undo_plan_change_cmd,
        store::expect_payment_late_cmd,
        store::pause_entry_cmd,
        store::resume_entry_cmd,
        store::apply_entry_override,
        store::remove_entry_override,
        store::apply_edit_forward,
        store::apply_series_details,
        store::apply_default_start_day,
        store::apply_nudge_period_start,
        store::apply_period_starting_balance,
        store::upsert_account_cmd,
        store::delete_account_cmd,
        store::reorder_accounts_cmd,
        store::upsert_category,
        store::reorder_categories,
        store::delete_category,
        store::upsert_family,
        store::delete_family,
        store::reset_families,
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
        data_location::get_data_location_info,
        data_location::open_data_folder,
        data_location::move_data_location,
        android_update::check_android_update,
        backdrop::paint_window,
    ]);

    let mut context = tauri::generate_context!();
    tauri_plugin_fuzen_dev::apply_channel(&mut context, IS_DEV_BUILD);
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    data_location::configure_portable_if_marked(&mut context);

    builder.run(context).expect("error while running Kagen");
}
