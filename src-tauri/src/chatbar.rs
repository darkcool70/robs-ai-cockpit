//! Quick-chat bar: a slim chat field that floats over every program, bottom centre above the
//! taskbar (`index.html#bar`). A global shortcut shows and hides it; it can grow into a small
//! floating chat window ("pop out"). The conversation itself lives in the main window
//! (lib/chat.ts) — the bar only sends what is typed and shows what comes back.

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{AppError, AppResult};

pub const LABEL: &str = "bar";
const WIDTH: f64 = 600.0;
const HEIGHT: f64 = 72.0;
/// Gap between the bar and the taskbar (logical px).
const MARGIN: f64 = 14.0;

fn ensure(app: &AppHandle) -> AppResult<WebviewWindow> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html#bar".into()))
        .title("Robs AI Cockpit Chat")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .focused(false)
        .additional_browser_args(crate::hud::BROWSER_ARGS)
        .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
        .build()
        .map_err(|e| AppError::other(format!("could not create the chat bar: {e}")))
}

/// The monitor under the mouse (where the user looks), else the primary one.
fn target_monitor(app: &AppHandle, w: &WebviewWindow) -> Option<tauri::Monitor> {
    app.cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten())
        .or_else(|| w.current_monitor().ok().flatten())
}

/// Bottom centre of a work area for a window of `pw` × `ph` physical pixels. Pure.
pub fn bottom_centre(area_x: i32, area_y: i32, area_w: u32, area_h: u32, pw: i32, ph: i32, margin: i32) -> (i32, i32) {
    let x = area_x + (area_w as i32 - pw) / 2;
    let y = area_y + area_h as i32 - ph - margin;
    (x, y.max(area_y))
}

/// Show the bar: placed bottom centre on the monitor under the mouse when it was hidden.
/// `focus` = the user wants to type now (shortcut, click); otherwise it appears without
/// taking the focus from the program in front (shown at start).
pub fn show(app: &AppHandle, focus: bool) -> AppResult<()> {
    let w = ensure(app)?;
    let visible = w.is_visible().unwrap_or(false);
    if !visible {
        if let Some(m) = target_monitor(app, &w) {
            let scale = m.scale_factor();
            let size = w.outer_size().unwrap_or(PhysicalSize::new((WIDTH * scale) as u32, (HEIGHT * scale) as u32));
            let area = m.work_area();
            let (x, y) = bottom_centre(area.position.x, area.position.y, area.size.width, area.size.height, size.width as i32, size.height as i32, (MARGIN * scale) as i32);
            if focus && !crate::hud::quiet() {
                let _ = w.set_position(PhysicalPosition::new(x, y));
            } else {
                return crate::hud::show_no_activate(&w, x, y, size.width as i32, size.height as i32);
            }
        }
    }
    // the program in front now gets an answer pasted (AL.13)
    if focus {
        crate::clip::note_before();
    }
    w.show().map_err(|e| AppError::other(e.to_string()))?;
    let _ = w.set_always_on_top(true);
    if focus && !crate::hud::quiet() {
        let _ = w.unminimize();
        w.set_focus().map_err(|e| AppError::other(e.to_string()))?;
    }
    Ok(())
}

pub fn hide(app: &AppHandle) -> AppResult<()> {
    if let Some(w) = app.get_webview_window(LABEL) {
        w.hide().map_err(|e| AppError::other(e.to_string()))?;
    }
    Ok(())
}

/// Shown and in front → hide; otherwise show with the focus. Returns whether it is shown now.
pub fn toggle(app: &AppHandle) -> AppResult<bool> {
    if let Some(w) = app.get_webview_window(LABEL) {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            hide(app)?;
            return Ok(false);
        }
    }
    show(app, true)?;
    Ok(true)
}

/// Fit the window to its content (logical px). The bottom centre stays where it is, so a bar
/// the user dragged elsewhere grows from there.
pub fn layout(app: &AppHandle, width: f64, height: f64) -> AppResult<()> {
    let w = app.get_webview_window(LABEL).ok_or_else(|| AppError::other("chat bar missing"))?;
    let scale = w.scale_factor().unwrap_or(1.0);
    let pw = (width.clamp(240.0, 1000.0) * scale).round() as i32;
    let ph = (height.clamp(40.0, 900.0) * scale).round() as i32;
    let pos = w.outer_position().map_err(|e| AppError::other(e.to_string()))?;
    let old = w.outer_size().map_err(|e| AppError::other(e.to_string()))?;
    let cx = pos.x + old.width as i32 / 2;
    let bottom = pos.y + old.height as i32;
    let mut x = cx - pw / 2;
    let mut y = bottom - ph;
    // keep it on its monitor
    if let (false, Ok(Some(m))) = (crate::hud::quiet(), w.current_monitor()) {
        let a = m.work_area();
        x = x.clamp(a.position.x, a.position.x + (a.size.width as i32 - pw).max(0));
        y = y.clamp(a.position.y, a.position.y + (a.size.height as i32 - ph).max(0));
    }
    let _ = w.set_size(PhysicalSize::new(pw as u32, ph as u32));
    let _ = w.set_position(PhysicalPosition::new(x, y));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::bottom_centre;

    #[test]
    fn sits_bottom_centre_above_the_taskbar() {
        // 1920×1040 work area (taskbar 40 px), bar 600×72, margin 14
        assert_eq!(bottom_centre(0, 0, 1920, 1040, 600, 72, 14), (660, 954));
        // second monitor to the left with an offset
        assert_eq!(bottom_centre(-2560, 100, 2560, 1400, 900, 108, 21), (-2560 + 830, 100 + 1400 - 108 - 21));
    }

    #[test]
    fn never_above_the_work_area() {
        assert_eq!(bottom_centre(0, 0, 800, 50, 600, 72, 14).1, 0);
    }
}
