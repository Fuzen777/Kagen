//! Fills the desktop window behind the page. The window is transparent, so without a fill the desktop would show through
//! it at startup and while resizing. `tauri-plugin-fuzen-backdrop` shows the effects themselves.

/// Fills the window with the page color, or clears that fill so Mica or Acrylic can show.
#[tauri::command]
pub fn paint_window(window: tauri::WebviewWindow, solid: bool, dark: bool) {
    #[cfg(windows)]
    if solid {
        paint_solid(&window, dark);
    } else {
        clear_paint(&window);
    }
    #[cfg(not(windows))]
    let _ = (window, solid, dark);
}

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
