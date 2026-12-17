//! Updates from the GitHub releases (plan AL.12): the signed installer of a newer version is
//! fetched, the sessions end as on a normal exit (the next start offers to resume them), then the
//! installer runs and starts the new version. Without a signed release nothing is offered.

use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

/// Ends what runs below the cockpit, as the exit does: the running sessions are noted (resume
/// offer at the next start), the agents' dev servers and the CLIs end.
pub fn end_children(state: &AppState) {
    let running: Vec<String> =
        state.pty.all().iter().filter(|h| !h.exited.load(std::sync::atomic::Ordering::SeqCst)).map(|h| h.id.clone()).collect();
    let _ = crate::store::set_setting(&state.db.0.lock(), "interruptedAtExit", &json!(running));
    crate::devservers::stop_all_sessions(state);
    for h in state.pty.all() {
        h.kill();
    }
}

/// A newer version on GitHub? `auto`: the check on its own (skipped in debug builds, so test
/// instances never go online). Null when there is none.
#[tauri::command]
pub async fn release_update_check(app: AppHandle, auto: Option<bool>) -> AppResult<Value> {
    let current = app.package_info().version.to_string();
    if auto.unwrap_or(false) && cfg!(debug_assertions) {
        return Ok(json!({ "current": current, "update": null }));
    }
    let updater = app.updater().map_err(|e| AppError::other(e.to_string()))?;
    let found = updater.check().await.map_err(|e| AppError::other(e.to_string()))?;
    Ok(json!({
        "current": current,
        "update": found.map(|u| json!({ "version": u.version, "notes": u.body, "date": u.date.map(|d| d.to_string()) })),
    }))
}

/// Fetch the newer version (progress as `release-update-progress`: received / total bytes), end
/// the sessions, install and start it. The cockpit closes during this.
#[tauri::command]
pub async fn release_update_install(app: AppHandle) -> AppResult<()> {
    let h = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || end_children(&h.state::<AppState>()))
        .build()
        .map_err(|e| AppError::other(e.to_string()))?;
    let update = updater.check().await.map_err(|e| AppError::other(e.to_string()))?.ok_or_else(|| AppError::invalid("no newer version"))?;
    let mut got: u64 = 0;
    let em = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                got += chunk as u64;
                let _ = em.emit("release-update-progress", json!({ "got": got, "total": total }));
            },
            || {},
        )
        .await
        .map_err(|e| AppError::other(e.to_string()))?;
    // Windows: the installer starts and the cockpit exits (on_before_exit ends the sessions first)
    update.install(bytes).map_err(|e| AppError::other(e.to_string()))?;
    end_children(&app.state::<AppState>());
    app.restart();
}
