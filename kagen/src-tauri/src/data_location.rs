use serde::Serialize;
use tauri::{AppHandle, State};

use crate::store::StoreState;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::path::{Path, PathBuf};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub const APP_IDENTIFIER: &str = if crate::IS_DEV_BUILD {
    "com.fuzen.kagen.dev"
} else {
    "com.fuzen.kagen"
};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub const KAGEN_DATA_FILE: &str = "kagen-data.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataLocationInfo {
    pub install_status: String,
    pub data_location: String,
    pub data_folder: String,
    pub other_data_folder: String,
    pub can_use_local_data: bool,
}

/// Every Kagen Dev on the PC, portable or installed, keeps its data here, apart from the daily app's.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn real_roaming_app_data_dir() -> PathBuf {
    fuzen_launch::roaming_app_data_dir()
        .ok()
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."))
        .join(APP_IDENTIFIER)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn install_status_wire(status: fuzen_launch::InstallStatus) -> &'static str {
    match status {
        fuzen_launch::InstallStatus::Installed => "installed",
        fuzen_launch::InstallStatus::Portable => "portable",
        fuzen_launch::InstallStatus::OrphanedInstall => "orphanedInstall",
        fuzen_launch::InstallStatus::Other => "other",
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn data_location_wire(location: fuzen_launch::DataLocationKind) -> &'static str {
    match location {
        fuzen_launch::DataLocationKind::Local => "local",
        fuzen_launch::DataLocationKind::AppData => "appdata",
    }
}

/// Option A safe migration for legacy `.portable.txt` / `Portable.txt` markers:
/// if `<app_root>\data\kagen-data.json` does not exist yet while `%APPDATA%\com.fuzen.kagen\kagen-data.json`
/// does, preserve existing AppData (`dataLocation: "appdata"`) inside `.meta.json` and remove the legacy marker.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn migrate_kagen_legacy_marker(
    app_root: &Path,
    roaming_data_dir: &Path,
) -> std::io::Result<bool> {
    migrate_kagen_legacy_marker_with_registry(app_root, roaming_data_dir, |root| {
        fuzen_launch::is_registered_windows_install(root)
    })
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn migrate_kagen_legacy_marker_with_registry(
    app_root: &Path,
    roaming_data_dir: &Path,
    is_registered: impl FnOnce(&Path) -> bool,
) -> std::io::Result<bool> {
    let found_files: Vec<PathBuf> = fuzen_launch::LEGACY_PORTABLE_MARKERS
        .iter()
        .map(|name| app_root.join(name))
        .filter(|path| path.is_file())
        .collect();
    if found_files.is_empty() {
        return Ok(false);
    }

    let existing_meta = fuzen_launch::read_meta(app_root)?;
    let has_data_location = existing_meta
        .as_ref()
        .and_then(|meta| meta.data_location)
        .is_some();

    let local_has_data = app_root
        .join(fuzen_launch::DATA_FOLDER_NAME)
        .join(KAGEN_DATA_FILE)
        .is_file();
    let roaming_has_data = roaming_data_dir.join(KAGEN_DATA_FILE).is_file();

    if !has_data_location && !local_has_data && roaming_has_data {
        let mut meta = existing_meta.unwrap_or_default();
        if meta.install_kind.is_none() {
            meta.install_kind = Some(if is_registered(app_root) {
                fuzen_launch::InstallKind::Installed
            } else {
                fuzen_launch::InstallKind::Portable
            });
        }
        meta.data_location = Some(fuzen_launch::DataLocationKind::AppData);
        fuzen_launch::write_meta_atomic(app_root, &meta)?;
        for marker_file in found_files {
            let _ = std::fs::remove_file(marker_file);
        }
        return Ok(true);
    }

    fuzen_launch::migrate_legacy_portable_markers_with_registry(app_root, is_registered)
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn resolve_desktop_location() -> Option<fuzen_launch::ResolvedLocation> {
    let exe_path = std::env::current_exe().ok()?;
    let app_root = exe_path.parent()?;
    Some(fuzen_launch::resolve_data_location(
        app_root,
        &real_roaming_app_data_dir(),
        &[],
    ))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn resolve_headless_data_dir() -> Option<PathBuf> {
    if crate::IS_DEV_BUILD {
        return Some(real_roaming_app_data_dir());
    }
    resolve_desktop_location()
        .map(|resolved| resolved.data_dir)
        .or_else(|| Some(real_roaming_app_data_dir()))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn configure_portable_if_marked(context: &mut tauri::Context) {
    if crate::IS_DEV_BUILD {
        return;
    }
    let Some(resolved) = resolve_desktop_location() else {
        return;
    };
    if resolved.data_location == fuzen_launch::DataLocationKind::Local {
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(resolved.data_dir),
        );
    }
}

#[tauri::command]
pub fn get_data_location_info() -> Option<DataLocationInfo> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if crate::IS_DEV_BUILD {
            let data_dir = real_roaming_app_data_dir();
            let other_dir = std::env::current_exe()
                .ok()
                .and_then(|exe| {
                    exe.parent()
                        .map(|root| root.join(fuzen_launch::DATA_FOLDER_NAME))
                })
                .unwrap_or_else(|| data_dir.clone());
            return Some(DataLocationInfo {
                install_status: "other".to_owned(),
                data_location: "appdata".to_owned(),
                data_folder: data_dir.display().to_string(),
                other_data_folder: other_dir.display().to_string(),
                can_use_local_data: false,
            });
        }
        let resolved = resolve_desktop_location()?;
        Some(DataLocationInfo {
            install_status: install_status_wire(resolved.install_status).to_owned(),
            data_location: data_location_wire(resolved.data_location).to_owned(),
            data_folder: resolved.data_dir.display().to_string(),
            other_data_folder: resolved.other_data_dir.display().to_string(),
            can_use_local_data: resolved.can_use_local_data,
        })
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        None
    }
}

#[tauri::command]
pub fn open_data_folder(app: AppHandle) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use tauri::Manager;
        use tauri_plugin_opener::OpenerExt;

        let dir = app
            .path()
            .app_data_dir()
            .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;
        std::fs::create_dir_all(&dir)
            .map_err(|err| format!("Failed to create app data directory: {err}"))?;
        app.opener()
            .open_path(dir.display().to_string(), None::<&str>)
            .map_err(|err| err.to_string())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = app;
        Err("Not supported on mobile.".to_owned())
    }
}

#[tauri::command]
pub fn move_data_location(
    app: AppHandle,
    store: State<'_, StoreState>,
    to_local: bool,
) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use std::sync::atomic::Ordering;

        if crate::IS_DEV_BUILD {
            return Err("Moving data beside the app is disabled in Kagen Dev.".to_owned());
        }
        if store.sync_in_flight_flag().load(Ordering::SeqCst) {
            return Err(
                "Wait for Google Drive sync to finish before moving Kagen's data folder."
                    .to_owned(),
            );
        }
        let local_lock = store.local_lock_handle();
        let _guard = local_lock
            .lock()
            .map_err(|_| "Local store lock poisoned".to_owned())?;

        let exe_path = std::env::current_exe().map_err(|err| err.to_string())?;
        let app_root = exe_path
            .parent()
            .ok_or_else(|| "Unable to determine Kagen app folder.".to_owned())?;
        let target_check = if to_local {
            app_root.to_path_buf()
        } else {
            let roaming = real_roaming_app_data_dir();
            roaming.parent().map(Path::to_path_buf).unwrap_or(roaming)
        };
        fuzen_launch::probe_writable(&target_check)
            .map_err(|err| format!("Target folder is not writable: {err}"))?;

        drop(_guard);
        fuzen_launch::restart_to_move(to_local, &[]).map_err(|err| err.to_string())?;
        app.exit(0);
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (app, store, to_local);
        Err("Not supported on mobile.".to_owned())
    }
}

#[cfg(all(test, not(any(target_os = "android", target_os = "ios"))))]
mod tests {
    use super::*;
    use std::fs;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "kagen-data-loc-test-{}-{}",
                std::process::id(),
                uuid::Uuid::new_v4().simple()
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn option_a_preserves_live_roaming_data_when_migrating_legacy_marker() {
        let app_root = TempDir::new();
        let roaming = TempDir::new();
        fs::write(app_root.path().join(".portable.txt"), b"portable").unwrap();
        fs::create_dir_all(app_root.path().join("data").join("updates")).unwrap();
        fs::write(roaming.path().join(KAGEN_DATA_FILE), b"{}").unwrap();

        assert!(
            migrate_kagen_legacy_marker_with_registry(app_root.path(), roaming.path(), |_| false)
                .unwrap()
        );
        assert!(!app_root.path().join(".portable.txt").exists());

        let meta = fuzen_launch::read_meta(app_root.path()).unwrap().unwrap();
        assert_eq!(meta.install_kind, Some(fuzen_launch::InstallKind::Portable));
        assert_eq!(
            meta.data_location,
            Some(fuzen_launch::DataLocationKind::AppData)
        );
    }

    #[test]
    fn fresh_portable_folder_defaults_to_local_data() {
        let app_root = TempDir::new();
        let roaming = TempDir::new();
        fs::write(app_root.path().join(".portable.txt"), b"portable").unwrap();

        assert!(
            migrate_kagen_legacy_marker_with_registry(app_root.path(), roaming.path(), |_| false)
                .unwrap()
        );
        assert!(!app_root.path().join(".portable.txt").exists());

        let meta = fuzen_launch::read_meta(app_root.path()).unwrap().unwrap();
        assert_eq!(meta.install_kind, Some(fuzen_launch::InstallKind::Portable));
        assert_eq!(
            meta.data_location,
            Some(fuzen_launch::DataLocationKind::Local)
        );
    }

    #[test]
    fn existing_local_data_keeps_local_location_even_when_roaming_exists() {
        let app_root = TempDir::new();
        let roaming = TempDir::new();
        fs::write(app_root.path().join(".portable.txt"), b"portable").unwrap();
        fs::create_dir_all(app_root.path().join("data")).unwrap();
        fs::write(app_root.path().join("data").join(KAGEN_DATA_FILE), b"{}").unwrap();
        fs::write(roaming.path().join(KAGEN_DATA_FILE), b"{}").unwrap();

        assert!(
            migrate_kagen_legacy_marker_with_registry(app_root.path(), roaming.path(), |_| false)
                .unwrap()
        );
        assert!(!app_root.path().join(".portable.txt").exists());

        let meta = fuzen_launch::read_meta(app_root.path()).unwrap().unwrap();
        assert_eq!(meta.install_kind, Some(fuzen_launch::InstallKind::Portable));
        assert_eq!(
            meta.data_location,
            Some(fuzen_launch::DataLocationKind::Local)
        );
    }
}
