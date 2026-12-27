//! Applies the Windows window materials (Mica, Acrylic) behind the desktop window.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WindowBackdrop {
    Mica,
    Acrylic,
    #[default]
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WindowBackdropSupport {
    pub mica: bool,
    pub acrylic: bool,
}

/// The material currently shown, including the solid fallback.
#[derive(Default)]
pub struct BackdropState(#[cfg(windows)] std::sync::Mutex<WindowBackdrop>);

#[cfg(any(windows, test))]
fn support_for_build(build: u32) -> WindowBackdropSupport {
    WindowBackdropSupport {
        mica: build >= 22000,
        acrylic: build >= 17763,
    }
}

#[tauri::command]
pub fn get_window_backdrop_support() -> WindowBackdropSupport {
    #[cfg(windows)]
    {
        support_for_build(windows_version::OsVersion::current().build)
    }
    #[cfg(not(windows))]
    {
        WindowBackdropSupport {
            mica: false,
            acrylic: false,
        }
    }
}

/// Shows the requested material and returns the one that is really shown.
#[cfg(windows)]
#[tauri::command]
pub fn set_window_backdrop(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, BackdropState>,
    mode: WindowBackdrop,
    dark: bool,
) -> WindowBackdrop {
    let mut current = state
        .0
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if *current != mode {
        let _ = match *current {
            WindowBackdrop::Mica => window_vibrancy::clear_mica(&window),
            WindowBackdrop::Acrylic => window_vibrancy::clear_acrylic(&window),
            WindowBackdrop::Off => Ok(()),
        };
    }

    // Mica is applied again on a theme change, since that call also sets its light or dark tint. The title bar
    // plugin keeps the same flag in sync for Acrylic.
    let applied = match mode {
        WindowBackdrop::Mica => window_vibrancy::apply_mica(&window, Some(dark)).is_ok(),
        WindowBackdrop::Acrylic if *current == mode => true,
        WindowBackdrop::Acrylic => window_vibrancy::apply_acrylic(&window, None).is_ok(),
        WindowBackdrop::Off => true,
    };
    *current = if applied { mode } else { WindowBackdrop::Off };

    if *current == WindowBackdrop::Off {
        paint_solid(&window, dark);
    } else {
        clear_paint(&window);
    }
    *current
}

#[cfg(not(windows))]
#[tauri::command]
pub fn set_window_backdrop(mode: WindowBackdrop, dark: bool) -> WindowBackdrop {
    let _ = (mode, dark);
    WindowBackdrop::Off
}

/// Fills the transparent window with the page color, so nothing shows through it at startup or while resizing.
#[cfg(windows)]
pub fn paint_solid(window: &tauri::WebviewWindow, dark: bool) {
    // `--kg-page` in index.css.
    let color = if dark {
        tauri::window::Color(0x11, 0x11, 0x11, 0xff)
    } else {
        tauri::window::Color(0xf3, 0xf3, 0xf3, 0xff)
    };
    let _ = window.set_background_color(Some(color));
}

#[cfg(windows)]
fn clear_paint(window: &tauri::WebviewWindow) {
    let webview: &tauri::Webview = window.as_ref();
    let _ = webview.window().set_background_color(None);
    let _ = webview.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn support_follows_the_windows_build() {
        let none = support_for_build(17134);
        assert!(!none.mica && !none.acrylic);
        let windows_10 = support_for_build(19045);
        assert!(!windows_10.mica && windows_10.acrylic);
        let windows_11 = support_for_build(22000);
        assert!(windows_11.mica && windows_11.acrylic);
    }

    #[test]
    fn modes_use_the_names_the_frontend_sends() {
        for (mode, name) in [
            (WindowBackdrop::Mica, r#""mica""#),
            (WindowBackdrop::Acrylic, r#""acrylic""#),
            (WindowBackdrop::Off, r#""off""#),
        ] {
            assert_eq!(serde_json::to_string(&mode).unwrap(), name);
            assert_eq!(serde_json::from_str::<WindowBackdrop>(name).unwrap(), mode);
        }
        assert_eq!(WindowBackdrop::default(), WindowBackdrop::Off);
    }
}
