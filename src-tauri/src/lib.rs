pub mod activity;
pub mod release_update;
pub mod ready;
pub mod dialog;
pub mod clip;
pub mod approvals;
pub mod actors;
pub mod automation;
pub mod cli;
pub mod copilot;
pub mod login_browser;
pub mod commands;
pub mod db;
pub mod detect;
pub mod devservers;
pub mod error;
pub mod extras;
pub mod failure;
pub mod git;
pub mod chatbar;
pub mod hud;
pub mod journal;
pub mod mcp;
pub mod monitor;
pub mod paths;
pub mod procjob;
pub mod remote;
pub mod pty;
pub mod sink;
pub mod store;
pub mod stt;
pub mod tts;
pub mod tts_cloud;
pub mod supertonic;
pub mod secret;
pub mod wake;
pub mod web;
pub mod filepreview;
pub mod testrun;
pub mod slidesrender;
pub mod codemap;
pub mod osint;
pub mod browser;
pub mod browser_ctl;
pub mod update;
pub mod usage;

/// Robs AI Cockpit Pro: assistants, goal supervisor and licensing. Lives in a separate private
/// repository checked out at `pro/` and is only compiled with `--features pro` (see docs/PRO.md).
#[cfg(feature = "pro")]
#[path = "../../pro/src-tauri/mod.rs"]
pub mod pro;

pub const PRO_NOTE: &str = "Goals are part of Robs AI Cockpit Pro (official download, 7-day free trial)";

/// An agent working toward a goal finished a turn: let the supervisor decide what comes next.
pub fn supervise(app: tauri::AppHandle, job: automation::SuperviseJob) {
    #[cfg(feature = "pro")]
    pro::goal::spawn(app, job);
    #[cfg(not(feature = "pro"))]
    {
        let state = app.state::<AppState>();
        monitor::pause_automation(&app, &state.db, &state.runtimes, &job.session_id, &job.automation.id, PRO_NOTE);
    }
}

use std::collections::HashMap;
use std::sync::Arc;

use tauri::{Emitter, Manager};

use commands::AppState;

fn spawn_indexer(app: tauri::AppHandle, db: Arc<db::Db>) {
    std::thread::Builder::new()
        .name("usage-indexer".into())
        .spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(3));
            loop {
                // Bind first: a guard inside an `if let` scrutinee lives for the whole block
                // and index_accounts() locks the DB again (parking_lot is not re-entrant).
                let accounts = store::list_accounts(&db.0.lock());
                if let Ok(accounts) = accounts {
                    let rep = usage::index_accounts(&db, &accounts);
                    if rep.records > 0 || !rep.errors.is_empty() {
                        let _ = app.emit("usage-updated", &rep);
                    }
                }
                activity::prune(&db.0.lock(), db::now_ms());
                // bound first: get_setting and prune each lock the database
                let keep_days = store::get_setting(&db.0.lock(), "journalKeepDays").ok().flatten().and_then(|v| v.as_i64()).unwrap_or(90);
                journal::prune(&db.0.lock(), db::now_ms(), keep_days);
                // Keep the write-ahead log small while the app runs for days.
                let _ = db.0.lock().execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
                let secs = store::get_setting(&db.0.lock(), "indexIntervalSec")
                    .ok()
                    .flatten()
                    .and_then(|v| v.as_u64())
                    .unwrap_or(60)
                    .clamp(15, 3600);
                std::thread::sleep(std::time::Duration::from_secs(secs));
            }
        })
        .expect("spawn indexer");
}

/// Remove per-run directories of sessions that are no longer open, and throw-away login
/// browser profiles, once they are older than a day. Never touches account profiles.
fn cleanup_run_dirs(conn: &rusqlite::Connection) {
    let open: std::collections::HashSet<String> = conn
        .prepare("SELECT id FROM sessions WHERE closed=0")
        .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0))?.collect())
        .unwrap_or_default();
    let day = std::time::Duration::from_secs(24 * 3600);
    let old = |p: &std::path::Path| {
        p.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > day)
    };
    for root in [paths::run_root(), paths::root().join("login-browser")] {
        let Ok(rd) = std::fs::read_dir(&root) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let name = e.file_name().to_string_lossy().into_owned();
            if p.is_dir() && !open.contains(&name) && old(&p) && paths::is_within(&p, &paths::root()) {
                let _ = std::fs::remove_dir_all(&p);
            }
        }
    }
}

/// A message box before the app is up (nothing else can show anything yet).
fn fatal(text: &str) {
    eprintln!("{text}");
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let (t, c) = (wide(text), wide("Robs AI Cockpit"));
        unsafe {
            MessageBoxW(std::ptr::null_mut(), t.as_ptr(), c.as_ptr(), MB_OK | MB_ICONERROR);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let conn = match db::open(&paths::db_path()) {
        Ok(c) => c,
        Err(e) => {
            // A locked or broken database used to end the app without a word.
            fatal(&format!(
                "Robs AI Cockpit kann seine Datenbank nicht öffnen:\n{}\n\n{e}\n\nLäuft das Cockpit schon (Taskleiste, Infobereich)? Sonst den Rechner neu starten und es noch einmal versuchen.",
                paths::db_path().display()
            ));
            std::process::exit(1);
        }
    };
    // Remember what was running before it is marked stopped, so the UI can offer to resume it:
    // the list written at a clean exit, plus whatever the database still shows as live (a crash
    // or a Windows restart never reaches the exit hook). Agents only, in folders that still exist.
    {
        let mut ids: Vec<String> = store::get_setting(&conn, "interruptedAtExit")
            .ok()
            .flatten()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        let live: Vec<String> = conn
            .prepare(
                "SELECT id FROM sessions WHERE status IN ('starting','working','waiting-for-input','idle','rate-limited')
                 ORDER BY COALESCE(started_at, created_at)",
            )
            .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0))?.collect())
            .unwrap_or_default();
        for id in live {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
        ids.retain(|id| {
            conn.query_row("SELECT kind, closed, cwd FROM sessions WHERE id=?1", [id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?))
            })
            .is_ok_and(|(kind, closed, cwd)| kind == "agent" && closed == 0 && std::path::Path::new(&cwd).is_dir())
        });
        let _ = commands::INTERRUPTED.set(ids);
        // One-shot: a later start must not offer the same sessions again.
        let _ = store::set_setting(&conn, "interruptedAtExit", &serde_json::json!([]));
    }
    // Processes do not survive an app restart: anything recorded as live is now stopped.
    conn.execute(
        "UPDATE sessions SET status='stopped', ended_at=COALESCE(ended_at, last_activity_at)
         WHERE status IN ('starting','working','waiting-for-input','idle','rate-limited','error')",
        [],
    )
    .ok();
    // ... and what was on its way to them did not arrive: the journal says so (the chat offers it again)
    let _ = journal::close_open(&conn, db::now_ms());
    conn.execute("DELETE FROM sessions WHERE kind != 'agent'", []).ok();
    cleanup_run_dirs(&conn);
    let db = Arc::new(db::Db::new(conn));
    let pty = Arc::new(pty::PtyManager::default());
    let runtimes: monitor::Runtimes = Arc::new(parking_lot::Mutex::new(HashMap::new()));
    let clis = commands::detect_all(&db);
    let stt = Arc::new(stt::Stt::default());
    let stt_exit = stt.clone();
    let tts = Arc::new(tts::Tts::default());
    let tts_exit = tts.clone();
    let wake = Arc::new(wake::Wake::default());
    let wake_exit = wake.clone();

    let mut builder = tauri::Builder::default();
    // the page in which tools built by agents run: rules of its own, nothing of the app
    #[cfg(feature = "pro")]
    {
        builder = builder.register_uri_scheme_protocol(pro::workshop::SCHEME, |_, _| pro::workshop::page());
    }
    // Must come first: a second start only brings the running window to the front. Two
    // cockpits on one database would run loops twice and fight over the voice shortcuts.
    // A test instance with its own data folder (AI_COCKPIT_HOME) shares nothing and may run beside it.
    if std::env::var_os("AI_COCKPIT_HOME").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            } else {
                // The main window is gone but the process still lives (it should have ended with
                // the window): end it, so the next start works instead of doing nothing.
                app.exit(0);
            }
        }));
    }
    let mut context = tauri::generate_context!();
    if hud::quiet() {
        builder = builder.plugin(tauri::plugin::Builder::<tauri::Wry>::new("quiet").js_init_script(hud::HUSH.to_string()).build());
        for w in &mut context.config_mut().app.windows {
            (w.visible, w.focus, w.skip_taskbar) = (false, false, true);
        }
    }
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // updates from the GitHub releases, signed (AL.12, release_update.rs)
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Only the main window is remembered: hud.rs places the notification window itself, and
        // the presenter and browser windows are opened per use. No VISIBLE/DECORATIONS flags, so
        // a saved state can never start the app hidden or change the window chrome. The plugin
        // drops a saved position that lies on no connected monitor and then keeps the default.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .with_filter(|label| label == "main")
                .build(),
        )
        .setup(move |app| {
            if let (true, Some(w)) = (hud::quiet(), app.get_webview_window("main")) {
                let size = w.outer_size().unwrap_or(tauri::PhysicalSize::new(1480, 920));
                let _ = hud::show_quiet(&w, size.width as i32, size.height as i32);
            }
            let output_tx = commands::spawn_output_emitter(app.handle().clone());
            app.manage(AppState { db: db.clone(), pty: pty.clone(), runtimes: runtimes.clone(), clis: parking_lot::Mutex::new(clis), output_tx, lifecycle: parking_lot::Mutex::new(()), stt: stt.clone(), tts: tts.clone(), wake: wake.clone(), remote: Arc::new(remote::Remote::default()) });
            monitor::spawn_monitor(app.handle().clone(), db.clone(), pty.clone(), runtimes.clone());
            {
                use tauri::Emitter;
                let h = app.handle().clone();
                let audit_db = db.clone();
                approvals::set_emitter(
                    Arc::new(move |e: &str, v: serde_json::Value| {
                        // every settled request in the audit log: what, whose, how decided (plan 1.8)
                        if e == "approval-gone" {
                            let by = v.get("by").and_then(|b| b.as_str()).unwrap_or("cockpit").to_string();
                            let _ = store::audit(&audit_db.0.lock(), &by, "approval", &v);
                        }
                        let _ = h.emit(e, v);
                    }),
                    paths::root().join("approval-rules.json"),
                );
            }
            {
                // an answer from the phone to a question of the team: the cockpit delivers it (Pro)
                use tauri::Emitter;
                let h = app.handle().clone();
                app.state::<AppState>().remote.on_hq_answer(Arc::new(move |id: &str, answer: Option<&str>| {
                    let _ = h.emit("hq-phone-answer", serde_json::json!({ "id": id, "answer": answer }));
                }));
                // messages, photos and speech from the phone
                let (h, stt, heard) = (app.handle().clone(), stt.clone(), db.clone());
                app.state::<AppState>().remote.on_hq_input(
                    Arc::new(move |kind: &str, v| {
                        let _ = h.emit(if kind == "photo" { "hq-phone-photo" } else { "hq-phone-say" }, v);
                    }),
                    Arc::new(move |samples: &[f32]| {
                        let loudest = samples.iter().fold(0f32, |m, x| m.max(x.abs()));
                        stt.recognise(&commands::stt_config(&heard), samples, 16_000, loudest).map(|t| t.text).map_err(|e| e.to_string())
                    }),
                );
            }
            #[cfg(feature = "pro")]
            {
                pro::toolbox::init(db.clone());
                pro::onto::init(db.clone());
                pro::skills::init(db.clone());
                pro::rules::init(db.clone());
                pro::workshop::init(db.clone());
                pro::immune::init(app.handle().clone());
                pro::rooms::init(app.handle().clone(), db.clone());
                pro::find::init();
                pro::company::init(app.handle().clone(), db.clone());
            }
            monitor::spawn_git_watch(app.handle().clone(), db.clone(), runtimes.clone());
            if let Err(e) = hud::create(app.handle()) {
                eprintln!("{e}");
            }
            spawn_indexer(app.handle().clone(), db.clone());
            #[cfg(feature = "pro")]
            pro::license::spawn_refresher(db.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::detect_clis,
            commands::projects_list,
            commands::project_add,
            commands::project_open,
            commands::project_rename,
            commands::project_remove,
            commands::project_set_defaults,
            commands::model_catalog,
            commands::accounts_list,
            commands::account_add,
            commands::account_update,
            commands::account_check_auth,
            commands::account_remove,
            commands::account_login,
            commands::account_status_terminal,
            commands::session_create,
            commands::session_start,
            ready::session_needs,
            ready::session_allow,
            ready::cli_install,
            dialog::session_pick,
            commands::session_stop,
            commands::session_restart,
            commands::sessions_interrupted,
            commands::session_duplicate,
            commands::session_rename,
            commands::session_close,
            devservers::dev_servers,
            devservers::dev_server_stop,
            devservers::dev_server_up,
            devservers::dev_server_open,
            commands::session_reopen,
            commands::session_set_auto_continue,
            commands::session_queue_input,
            commands::journal_messages,
            commands::actors_sync,
            commands::actor_set,
            commands::cards_log,
            commands::card_history,
            commands::session_diagnose,
            commands::session_handoff,
            commands::login_open_private,
            commands::sessions_open,
            commands::history_query,
            commands::pty_attach,
            commands::pty_screen,
            commands::pty_write,
            commands::pty_resize,
            commands::usage_summary,
            commands::usage_heatmap,
            commands::usage_reindex,
            commands::prices_get,
            commands::prices_save,
            commands::quota_overview,
            commands::quota_history,
            commands::tasks_list,
            commands::task_save,
            commands::task_delete,
            commands::layouts_named,
            commands::layout_named_save,
            commands::layout_named_delete,
            commands::activity_stats,
            commands::transcript_search,
            commands::review_get,
            commands::review_commit,
            commands::push_send,
            commands::save_text_file,
            commands::save_office_file,
            commands::task_merge,
            commands::hook_note_set,
            commands::hook_note_clear,
            commands::tests_run,
            commands::pins_list,
            commands::pin_save,
            commands::pin_delete,
            commands::report_save,
            commands::remote_start,
            commands::remote_set_keys,
            commands::remote_stop,
            commands::remote_status,
            commands::remote_share_board,
            commands::remote_share_digest,
            commands::remote_share_hq,
            commands::update_info,
            commands::update_start,
            commands::update_apply,
            release_update::release_update_check,
            commands::bar_clipboard,
            commands::bar_clipboard_image,
            commands::bar_snip,
            commands::bar_paste,
            commands::approvals_pending,
            commands::approval_decide,
            commands::approval_reply,
            commands::approval_rules,
            commands::approval_forget,
            commands::approval_rules_all,
            release_update::release_update_install,
            commands::settings_get,
            commands::settings_set,
            commands::layout_get,
            commands::layout_save,
            commands::security_overview,
            commands::open_known_dir,
            commands::export_settings,
            commands::delete_app_data,
            commands::hud_layout,
            commands::focus_main,
            commands::bar_toggle,
            commands::bar_show,
            commands::bar_hide,
            commands::bar_layout,
            commands::chat_dir,
            commands::activity_recent_files,
            commands::activity_timeline,
            commands::activity_trail,
            commands::file_open,
            commands::file_diff,
            commands::automation_list,
            commands::automation_save,
            commands::automation_control,
            commands::automation_delete,
            commands::templates_list,
            commands::template_save,
            commands::template_delete,
            commands::open_project_page,
            #[cfg(feature = "pro")]
            pro::commands::assistants_list,
            #[cfg(feature = "pro")]
            pro::commands::operator_board_guide,
            #[cfg(feature = "pro")]
            pro::commands::assistant_save,
            #[cfg(feature = "pro")]
            pro::commands::assistant_delete,
            #[cfg(feature = "pro")]
            pro::commands::assistant_launch,
            #[cfg(feature = "pro")]
            pro::commands::assistant_set_model,
            #[cfg(feature = "pro")]
            pro::commands::pro_status,
            #[cfg(feature = "pro")]
            pro::commands::pro_activate,
            #[cfg(feature = "pro")]
            pro::commands::pro_deactivate,
            #[cfg(feature = "pro")]
            pro::commands::pro_refresh,
            #[cfg(feature = "pro")]
            pro::commands::pro_open,
            #[cfg(feature = "pro")]
            pro::company::hq_shift_link,
            #[cfg(feature = "pro")]
            pro::company::hq_shift_end,
            #[cfg(feature = "pro")]
            pro::company::hq_shifts,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_list,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_add,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_answer,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_set_state,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_forward,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_read,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_move,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_hand,
            #[cfg(feature = "pro")]
            pro::company::hq_inbox_settle,
            #[cfg(feature = "pro")]
            pro::company::hq_stats,
            #[cfg(feature = "pro")]
            pro::company::hq_day_add,
            #[cfg(feature = "pro")]
            pro::company::hq_teams,
            #[cfg(feature = "pro")]
            pro::company::hq_team_create,
            #[cfg(feature = "pro")]
            pro::company::hq_team_update,
            #[cfg(feature = "pro")]
            pro::company::hq_team_delete,
            #[cfg(feature = "pro")]
            pro::company::hq_member_set,
            #[cfg(feature = "pro")]
            pro::profile::hq_skills,
            #[cfg(feature = "pro")]
            pro::profile::hq_notes,
            #[cfg(feature = "pro")]
            pro::profile::hq_notes_add,
            #[cfg(feature = "pro")]
            pro::missions::hq_missions,
            #[cfg(feature = "pro")]
            pro::missions::hq_mission_save,
            #[cfg(feature = "pro")]
            pro::missions::hq_mission_delete,
            #[cfg(feature = "pro")]
            pro::missions::hq_mission_shift,
            #[cfg(feature = "pro")]
            pro::presenter::presenter_open,
            #[cfg(feature = "pro")]
            pro::presenter::presenter_close,
            #[cfg(feature = "pro")]
            pro::lens::lens_open,
            #[cfg(feature = "pro")]
            pro::lens::lens_close,
            #[cfg(feature = "pro")]
            pro::screen::screen_pointer,
            #[cfg(feature = "pro")]
            pro::screen::screen_take,
            #[cfg(feature = "pro")]
            pro::screen::screen_frame,
            #[cfg(feature = "pro")]
            pro::screen::screen_picture,
            #[cfg(feature = "pro")]
            pro::screen::screen_shown,
            #[cfg(feature = "pro")]
            pro::screen::screen_drop,
            #[cfg(feature = "pro")]
            pro::screen::screen_save,
            #[cfg(feature = "pro")]
            pro::screen::screen_put,
            #[cfg(feature = "pro")]
            pro::screen::screen_read,
            #[cfg(feature = "pro")]
            pro::screen::screen_where,
            #[cfg(feature = "pro")]
            pro::screen::screen_sweep,
            #[cfg(feature = "pro")]
            pro::presenter::stage_open,
            #[cfg(feature = "pro")]
            pro::presenter::stage_close,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_scan,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_init,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_write,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_read,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_open,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_add,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_import,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_stamp,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_said,
            #[cfg(feature = "pro")]
            pro::knowledge::knowledge_say,
            #[cfg(feature = "pro")]
            pro::packs::pack_write,
            #[cfg(feature = "pro")]
            pro::packs::gift_log,
            #[cfg(feature = "pro")]
            pro::packs::gift_list,
            #[cfg(feature = "pro")]
            pro::immune::immune_state,
            #[cfg(feature = "pro")]
            pro::immune::immune_look,
            #[cfg(feature = "pro")]
            pro::immune::immune_set,
            #[cfg(feature = "pro")]
            pro::immune::immune_add,
            #[cfg(feature = "pro")]
            pro::rooms::rooms_sync,
            #[cfg(feature = "pro")]
            pro::rooms::rooms_state,
            #[cfg(feature = "pro")]
            pro::rooms::room_over,
            #[cfg(feature = "pro")]
            pro::rooms::room_enter,
            #[cfg(feature = "pro")]
            pro::rooms::room_make,
            #[cfg(feature = "pro")]
            pro::rooms::room_memory,
            #[cfg(feature = "pro")]
            pro::rooms::room_remember,
            #[cfg(feature = "pro")]
            pro::rooms::room_refusals,
            #[cfg(feature = "pro")]
            pro::rooms::room_story,
            #[cfg(feature = "pro")]
            pro::rooms::room_note,
            #[cfg(feature = "pro")]
            pro::toolbox::toolbox_state,
            #[cfg(feature = "pro")]
            pro::toolbox::toolbox_switch,
            #[cfg(feature = "pro")]
            pro::skills::skills_state,
            #[cfg(feature = "pro")]
            pro::skills::skill_save,
            #[cfg(feature = "pro")]
            pro::skills::skill_decide,
            #[cfg(feature = "pro")]
            pro::skills::skill_remove,
            #[cfg(feature = "pro")]
            pro::skills::skill_vote,
            #[cfg(feature = "pro")]
            pro::skills::skill_tool,
            #[cfg(feature = "pro")]
            pro::school::school_jobs,
            #[cfg(feature = "pro")]
            pro::school::school_steps,
            #[cfg(feature = "pro")]
            pro::school::school_write,
            #[cfg(feature = "pro")]
            pro::school::school_train,
            #[cfg(feature = "pro")]
            pro::school::school_stop,
            #[cfg(feature = "pro")]
            pro::skills::skill_important,
            #[cfg(feature = "pro")]
            pro::exams::exam_run,
            #[cfg(feature = "pro")]
            pro::exams::exam_auto,
            #[cfg(feature = "pro")]
            pro::exams::exam_tasks,
            #[cfg(feature = "pro")]
            pro::exams::exam_report,
            #[cfg(feature = "pro")]
            pro::rules::rules_state,
            #[cfg(feature = "pro")]
            pro::rules::rule_save,
            #[cfg(feature = "pro")]
            pro::rules::rule_take,
            #[cfg(feature = "pro")]
            pro::rules::rule_fade,
            #[cfg(feature = "pro")]
            pro::rules::rule_remove,
            #[cfg(feature = "pro")]
            pro::rules::rule_try,
            #[cfg(feature = "pro")]
            pro::rules::rules_auto,
            #[cfg(feature = "pro")]
            pro::rules::rule_tasks,
            #[cfg(feature = "pro")]
            pro::rules::rule_tool,
            #[cfg(feature = "pro")]
            pro::workshop::made_state,
            #[cfg(feature = "pro")]
            pro::workshop::made_wish,
            #[cfg(feature = "pro")]
            pro::workshop::made_draft,
            #[cfg(feature = "pro")]
            pro::workshop::made_take,
            #[cfg(feature = "pro")]
            pro::workshop::made_set,
            #[cfg(feature = "pro")]
            pro::workshop::made_remove,
            #[cfg(feature = "pro")]
            pro::workshop::made_ask,
            #[cfg(feature = "pro")]
            pro::workshop::made_tool,
            #[cfg(feature = "pro")]
            pro::workshop::made_used,
            #[cfg(feature = "pro")]
            pro::chains::chain_call,
            #[cfg(feature = "pro")]
            pro::chains::chain_did,
            #[cfg(feature = "pro")]
            pro::chains::chain_keep,
            #[cfg(feature = "pro")]
            pro::chains::chains_state,
            #[cfg(feature = "pro")]
            pro::material::material_text,
            #[cfg(feature = "pro")]
            pro::material::material_find,
            #[cfg(feature = "pro")]
            pro::onto::onto_state,
            #[cfg(feature = "pro")]
            pro::onto::onto_save,
            #[cfg(feature = "pro")]
            pro::onto::onto_version,
            #[cfg(feature = "pro")]
            pro::onto::onto_places,
            #[cfg(feature = "pro")]
            pro::onto::onto_ask,
            #[cfg(feature = "pro")]
            pro::onto::onto_asked,
            #[cfg(feature = "pro")]
            pro::onto::onto_chief,
            #[cfg(feature = "pro")]
            pro::onto::onto_did,
            #[cfg(feature = "pro")]
            pro::find::find_all,
            #[cfg(feature = "pro")]
            pro::ink::ink_text,
            #[cfg(feature = "pro")]
            pro::history::history_add,
            #[cfg(feature = "pro")]
            pro::history::history_list,
            #[cfg(feature = "pro")]
            pro::history::history_at,
            #[cfg(feature = "pro")]
            pro::history::history_who,
            #[cfg(feature = "pro")]
            pro::history::history_forget,
            #[cfg(feature = "pro")]
            pro::find::result_log,
            #[cfg(feature = "pro")]
            pro::doors::door_look,
            #[cfg(feature = "pro")]
            pro::doors::door_hour,
            #[cfg(feature = "pro")]
            pro::doors::door_note,
            #[cfg(feature = "pro")]
            pro::doors::door_settle,
            #[cfg(feature = "pro")]
            pro::doors::door_list,
            commands::stt_status,
            commands::stt_install,
            commands::stt_warmup,
            commands::stt_start,
            commands::stt_stop,
            commands::stt_cancel,
            commands::stt_keep_recent,
            commands::wake_start,
            commands::wake_stop,
            commands::wake_check,
            commands::wake_busy,
            commands::wake_running,
            commands::user_idle_ms,
            commands::link_preview,
            commands::media_fetch,
            commands::image_search,
            commands::open_web_link,
            commands::tts_status,
            commands::board_get,
            commands::board_save,
            commands::board_export,
            commands::board_image,
            commands::board_pdf,
            commands::web_search,
            commands::file_preview,
            commands::project_tests,
            commands::project_build,
            commands::code_scan,
            commands::osint_lookup,
            commands::browser_open,
            commands::browser_snapshot,
            commands::browser_act,
            commands::browser_dock,
            commands::browser_undock,
            commands::browser_url,
            commands::browser_pdf,
            commands::file_stamps,
            commands::pdf_bytes,
            commands::pptx_slides,
            commands::board_list,
            commands::board_delete,
            commands::mcp_register_tools,
            commands::mcp_reply,
            commands::mcp_access,
            commands::tts_install,
            commands::tts_warmup,
            commands::tts_speak,
            commands::tts_cloud_key,
            commands::tts_release,
            commands::session_set_voice_hotkey,
            commands::git_status,
            commands::git_worktrees,
            commands::git_worktree_add,
            commands::git_worktree_fork,
            commands::git_merge_check,
            commands::git_worktree_remove,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(move |app, event| {
            // Closing the main window ends the cockpit. Without this the hidden notification
            // window (and pages opened in their own windows) kept the process alive: invisible,
            // still holding the single-instance lock — a new start did nothing until it was
            // ended in the Task Manager.
            // whatever places a quiet window: back beyond the screens
            if let (true, tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Moved(p), .. }) = (hud::quiet(), &event) {
                if let (true, Some(w)) = (p.x > hud::AWAY / 2, app.get_webview_window(label)) {
                    let _ = w.set_position(tauri::PhysicalPosition::new(hud::AWAY, 0));
                }
            }
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &event {
                if label == "main" {
                    app.exit(0);
                }
            }
            if let tauri::RunEvent::Exit = event {
                // Terminate every child CLI when the cockpit exits.
                let state = app.state::<AppState>();
                // Killing the children makes them report an exit, which would hide that they were
                // running: end_children writes the list first (the next start offers to resume
                // them), ends the dev servers the agents left running (also detached ones and those
                // a store app's python started outside the job object), then the CLIs.
                crate::release_update::end_children(&state);
                stt_exit.shutdown();
                tts_exit.shutdown();
                wake_exit.stop();
            }
        });
}
