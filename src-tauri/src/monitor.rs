//! Per-session runtime tracking: derives status from provider-supplied signals.
//!
//! * Claude: documented hooks + statusLine (via `sink`), written to `run/<id>/`.
//! * Codex: the session's own rollout log (`task_started` / `task_complete`, `token_count`).
//! * Fallback: PTY output activity (clearly heuristic).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use parking_lot::Mutex;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::cli::{same_path, Provider};
use crate::db::{now_ms, Db};
use crate::detect::Signal;
use crate::pty::PtyManager;
use crate::store;
use crate::usage::{self, codex};

#[derive(Debug, Clone, Default)]
pub struct StatusInputs {
    pub running: bool,
    pub exited: bool,
    pub exit_code: Option<i64>,
    pub stopped_by_user: bool,
    pub now: i64,
    pub started_ms: i64,
    pub last_output_ms: i64,
    pub last_input_ms: i64,
    /// Whether this session is expected to deliver provider state (hooks / rollout).
    pub provider_signals: bool,
    /// Latest provider state: (working?, timestamp).
    pub provider_state: Option<(bool, i64)>,
    pub detection: Option<(Signal, i64)>,
    /// Kind of the error that ended the last turn, as the provider reported it (failure.rs);
    /// cleared by the provider when the next turn starts.
    pub turn_error: Option<String>,
    /// The provider's hooks cannot report a failed turn (Claude Code without the `StopFailure`
    /// hook): an error line on screen then counts when it appeared after this time — the last
    /// hook showing the turn went on or ended normally.
    pub screen_failure_after: Option<i64>,
    /// The CLI has not said yet that its session began (Claude's SessionStart hook): it starts, or
    /// shows a dialog, or hangs — it must not look ready.
    pub not_started: bool,
}

pub fn compute_status(i: &StatusInputs) -> (&'static str, Option<String>) {
    if i.exited {
        let ok = i.stopped_by_user || i.exit_code == Some(0);
        return (if ok { "stopped" } else { "failed" }, None);
    }
    if !i.running {
        return ("stopped", None);
    }
    // A failed turn is not a finished one: nothing must treat it as done (review, "fertig").
    if let Some(kind) = &i.turn_error {
        return if kind == "limit" {
            ("rate-limited", Some("Usage limit reached".into()))
        } else {
            ("error", Some(crate::failure::label(kind).into()))
        };
    }
    let mut attention = None;
    if let Some((sig, t)) = &i.detection {
        let fresh = *t >= i.last_input_ms;
        match sig {
            // Only without provider turn signals: with them, the provider reports the error itself
            // (an "API Error" line inside a tool's output must not fail a turn that goes on).
            // Hooks without StopFailure: the line counts unless a later hook shows the turn went on.
            Signal::TurnFailed if fresh && (i.provider_state.is_none() || i.screen_failure_after.is_some_and(|w| *t > w)) => return ("error", Some(crate::failure::label("unknown").into())),
            Signal::RateLimited if fresh => return ("rate-limited", Some("Usage limit reached".into())),
            Signal::AuthRequired if fresh => {
                return ("waiting-for-input", Some("Authentication required".into()))
            }
            Signal::ApproachingLimit if i.now - t < 30 * 60_000 => {
                attention = Some("Approaching usage limit".into())
            }
            _ => {}
        }
    }
    let recent_output = i.last_output_ms > 0 && i.now - i.last_output_ms < 2500;
    let status = match i.provider_state {
        Some((true, _)) => "working",
        Some((false, t)) => {
            // User answered after the provider went idle and output is streaming again.
            if i.last_input_ms > t && i.last_output_ms > i.last_input_ms + 300 && recent_output {
                "working"
            } else {
                "waiting-for-input"
            }
        }
        None => {
            if i.not_started || (i.last_output_ms == 0 && i.now - i.started_ms < 20_000) {
                "starting"
            } else if i.provider_signals || i.last_input_ms == 0 {
                "idle"
            } else if recent_output && i.last_output_ms > i.last_input_ms + 400 {
                "working"
            } else {
                "waiting-for-input"
            }
        }
    };
    (status, attention)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeView {
    pub id: String,
    pub status: String,
    pub attention: Option<String>,
    pub model: Option<String>,
    pub provider_session_id: Option<String>,
    pub transcript_path: Option<String>,
    pub running: bool,
    pub pid: Option<u32>,
    pub context_percent: Option<f64>,
    /// Continue automatically once the usage limit resets.
    pub auto_continue: bool,
    /// When the next automatic "continue" is due (epoch ms).
    pub auto_continue_at: Option<i64>,
    /// Human readable state of the auto-continue scheduler.
    pub auto_continue_note: Option<String>,
    /// Official login URL printed by a login terminal (open in a private window).
    pub login_url: Option<String>,
    /// Text queued for delivery once the CLI is ready for input.
    pub pending_input: bool,
    /// That text (its start), so the chat can show what is still on its way.
    pub pending_text: Option<String>,
    /// The messages on their way (journal.rs): queued, typed or arrived, not answered yet.
    pub inflight: Vec<crate::journal::Inflight>,
    /// What the agent is doing right now ("Editing store.ts", "Running npm test").
    pub current_activity: Option<String>,
    /// What it said so far in the running turn (a sentence before a tool call) — spoken at once.
    pub interim: Option<String>,
    /// The agent's last answer (excerpt), shown in notifications and the overview.
    pub last_message: Option<String>,
    /// The last prompt of this session (excerpt).
    pub last_prompt: Option<String>,
    pub turn_started_at: Option<i64>,
    pub turn_ended_at: Option<i64>,
    /// Files changed in the current / last turn.
    pub turn_files: u32,
    /// Permission request or other notice from the CLI ("Claude needs your permission…").
    pub notice: Option<String>,
    /// A list to choose from on its screen, answered in the cockpit (dialog.rs).
    pub dialog: Option<crate::dialog::Dialog>,
    /// Loop / prompt queue attached to this session.
    pub automation: Option<AutomationView>,
    pub git_branch: Option<String>,
    /// Uncommitted files in the working directory's repository.
    pub git_changed: Option<usize>,
    /// The error that ended the last turn (status "error", or "rate-limited" for a limit).
    pub error: Option<crate::failure::TurnError>,
    /// What the session cost so far (Claude's status line, USD; plan 2.1).
    pub cost_usd: Option<f64>,
    /// Its task list (TodoWrite): done of total, and the one it works on (plan 2.1).
    pub todos: Option<TodoView>,
    /// Helpers (subagents) at work for it right now (plan AB.5).
    pub helpers: Vec<HelperView>,
    /// How many helpers finished since the session started.
    pub helpers_done: u32,
    /// The last time the CLI summed the conversation up to make room (plan 4.6).
    pub compact: Option<CompactView>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompactView {
    pub at: i64,
    /// "auto": the conversation was full; "manual": /compact
    pub trigger: String,
    /// when it was over; None: right now
    pub done: Option<i64>,
    /// how often since the session was started here
    pub times: u32,
    /// what is left of the conversation, in the CLI's words (only with details)
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HelperView {
    pub id: String,
    /// its kind: "helper" (the cockpit's), "Explore", …
    pub kind: String,
    /// known with its first tool call, from Claude Code 2.1.345 on
    pub model: Option<String>,
    pub since: i64,
    pub now: Option<String>,
}

/// A helper nobody heard of for this long is over (its stop got lost).
const HELPER_STALE_MS: i64 = 30 * 60_000;

/// An event about or from inside a helper: who works, on what. True: nothing else to do with it
/// (the session's own state – busy, todo list, activity – must not follow its helpers).
fn helper_event(rt: &mut Runtime, v: &Value, event: &str, ts: i64) -> bool {
    let text = |k: &str| v.get(k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(str::to_string);
    if event == "SessionStart" || event == "SessionEnd" {
        rt.view.helpers.clear();
    }
    let Some(id) = text("agent_id") else { return matches!(event, "SubagentStart" | "SubagentStop") };
    match event {
        "SubagentStart" => {
            let Some(kind) = text("agent_type") else { return true };
            rt.view.helpers.retain(|h| h.id != id && ts - h.since < HELPER_STALE_MS);
            rt.view.helpers.push(HelperView { id, kind, model: text("model"), since: ts, now: None });
            true
        }
        "SubagentStop" => {
            // the CLI's own side questions stop without ever having started: not counted
            let before = rt.view.helpers.len();
            rt.view.helpers.retain(|h| h.id != id);
            rt.view.helpers_done += (before - rt.view.helpers.len()) as u32;
            true
        }
        "PreToolUse" | "PostToolUse" => {
            let label = v.get("tool_name").and_then(|x| x.as_str()).map(|t| crate::activity::describe_claude_tool(t, v.get("tool_input").unwrap_or(&Value::Null)));
            if let Some(h) = rt.view.helpers.iter_mut().find(|h| h.id == id) {
                h.model = text("model").or(h.model.take());
                if let Some((l, _)) = &label {
                    h.now = Some(l.clone());
                }
            }
            if event == "PostToolUse" {
                // a permission it asked for was answered; what it changed belongs to the session's work
                rt.view.notice = None;
                if let Some((l, Some(f))) = label {
                    rt.view.turn_files += 1;
                    rt.new_activity.push(crate::activity::Activity::new(ts, "file", l, Some(f)));
                }
            }
            true
        }
        _ => false,
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TodoView {
    pub done: u32,
    pub total: u32,
    pub now: Option<String>,
}

/// The task list of a TodoWrite call (its sanitized `todos`, sink.rs), or None.
fn todos_of(v: &Value) -> Option<TodoView> {
    let t = v.get("todos")?;
    Some(TodoView {
        done: t.get("done").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
        total: t.get("total").and_then(|x| x.as_u64()).unwrap_or(0) as u32,
        now: t.get("now").and_then(|x| x.as_str()).map(str::to_string),
    })
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationView {
    pub id: String,
    pub name: String,
    pub mode: String,
    pub state: String,
    pub sent: i64,
    pub total: Option<i64>,
    pub note: Option<String>,
    /// Mode "goal": supervisor's progress estimate, 0–100.
    pub progress: Option<i64>,
}

impl AutomationView {
    pub fn of(a: &crate::automation::Automation) -> Self {
        AutomationView {
            id: a.id.clone(),
            name: a.name.clone(),
            mode: a.mode.clone(),
            state: a.state.clone(),
            sent: a.sent(),
            total: a.total(),
            note: a.note.clone(),
            progress: a.progress,
        }
    }
}

/// Auto-continue scheduler state (one per runtime).
#[derive(Debug, Clone, Default)]
pub struct AutoContinue {
    pub due: Option<i64>,
    pub attempts: u32,
    /// Delivered at; used to verify that the CLI actually started working again.
    pub delivered_at: Option<i64>,
    pub verified_retry: bool,
}

pub const AUTO_CONTINUE_DEFAULT_MESSAGE: &str = "continue";
pub const AUTO_CONTINUE_MAX_ATTEMPTS: u32 = 12;

pub struct Runtime {
    pub id: String,
    pub provider: Provider,
    pub kind: String,
    pub account_id: Option<String>,
    pub config_dir: Option<String>,
    pub cwd: String,
    pub run_dir: PathBuf,
    pub started_ms: i64,
    pub hooks: bool,
    pub stopped_by_user: bool,
    pub known_psid: Option<String>,
    pub pending_input: Option<String>,
    /// The way of every message sent here (journal.rs); the tick stores its rows.
    pub ways: crate::journal::Ways,
    /// A restart is under way: nothing more is typed into the old process, and its end does not
    /// drop what waits (it goes to the new one).
    pub carry_queue: bool,
    /// the view was changed outside the tick (queued text): the next tick reports it
    pub view_changed: bool,
    pub ac: AutoContinue,
    /// New activity not yet stored / emitted (drained by the monitor tick).
    pub new_activity: Vec<crate::activity::Activity>,
    pub automation: Option<crate::automation::Automation>,
    /// Claude: SessionStart hook seen (the REPL is past onboarding/trust dialogs).
    session_started: bool,
    /// The user has allowed every folder of this session (ready.rs): should the CLI ask all the same, yes.
    pub folders_ok: bool,
    /// When that yes was given last, and how often.
    folder_yes: (i64, u8),
    hook_offset: u64,
    last_hook: Option<(bool, i64)>,
    /// Claude: the `StopFailure` hook is registered for this run (sink::supports_stop_failure).
    /// Without it a failed turn sends no hook, so the error line on screen has to tell.
    pub stop_failure: bool,
    /// Claude: time of the last hook showing the turn went on or ended normally
    /// (prompt, tool use, Stop) — an error line on screen before it is not the turn's end.
    turn_hook_ms: i64,
    statusline_mtime: i64,
    rollout: Option<PathBuf>,
    rollout_offset: u64,
    rollout_state: codex::FileState,
    rollout_last: Option<(bool, i64)>,
    last_search: i64,
    /// Copilot: the last answer that requested no tools (its turn's final words), until the turn ends.
    copilot_answer: Option<String>,
    pub view: RuntimeView,
    last_db_touch: i64,
    /// the cost the journal knows
    cost_logged: Option<f64>,
    /// Detection time of the last limit message recorded as a quota snapshot.
    limit_recorded: Option<i64>,
    /// Text typed by the cockpit that still has to be confirmed as submitted.
    submit_check: Option<SubmitCheck>,
    /// A goal supervisor is evaluating the last answer (background CLI call).
    pub supervising: bool,
    /// The provider reported that an error ended the last turn (Codex rollout, Claude
    /// StopFailure); cleared when the provider starts the next turn.
    pub turn_error: Option<crate::failure::TurnError>,
    /// The last thing the CLI reported (a Claude hook, else the activity it stood for) and when.
    last_signal: Option<(String, i64)>,
    /// Entered, but its process is not up yet: the tick leaves it alone. Else it could write „not running“ in
    /// that moment, and the first message right after a start was refused.
    pub spawning: bool,
}

/// The facts behind „Warum wartet das?“ (plan step 0.12): what the cockpit knows about one
/// session right now. The chat (Pro) says from them why it waits, and copies them as a report.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub now: i64,
    pub provider: String,
    pub kind: String,
    pub status: String,
    pub running: bool,
    pub exit_code: Option<i64>,
    pub started_at: i64,
    /// Claude with hooks: whether it said its session began (before that it starts or hangs)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_started: Option<bool>,
    /// whether the CLI reports its turns itself (else the screen tells)
    pub signals: bool,
    pub last_signal: Option<String>,
    pub last_signal_at: Option<i64>,
    pub last_output_at: Option<i64>,
    pub last_input_at: Option<i64>,
    /// characters waiting to be typed
    pub pending_chars: usize,
    /// typed, but the CLI has not been seen taking it yet
    pub unsent: bool,
    pub notice: Option<String>,
    pub attention: Option<String>,
    pub activity: Option<String>,
    pub turn_started_at: Option<i64>,
    pub turn_ended_at: Option<i64>,
    pub auto_continue_at: Option<i64>,
    pub model: Option<String>,
    pub inflight: Vec<crate::journal::Inflight>,
    /// the last lines of its terminal (only when asked for)
    pub screen: Vec<String>,
    pub cli_version: Option<String>,
}

/// Typed text only counts as sent once the CLI starts working on it. If it still sits in the
/// input box a few seconds later (the Enter was taken as part of a paste), press Enter again.
#[derive(Debug, Clone)]
struct SubmitCheck {
    /// When the Enter was pressed (epoch ms).
    at: i64,
    /// Start of the text, whitespace-normalised, to find it on screen.
    probe: String,
    tries: u8,
}

/// A CLI that has not reported its session after this long needs a look (a dialog nobody
/// answered, or it hangs); its notice says so.
const START_GRACE_MS: i64 = 30_000;
pub const NOT_STARTED_NOTICE: &str = "Not started yet: it takes longer than usual";
/// How much of a queued text the view shows.
const PENDING_TEXT_MAX: usize = 20_000;

const SUBMIT_GRACE_MS: i64 = 3_000;
const SUBMIT_MAX_TRIES: u8 = 3;
pub const NOT_SUBMITTED_NOTICE: &str = "Your text is in the input box but was not sent";

impl Runtime {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        id: &str,
        provider: Provider,
        kind: &str,
        account_id: Option<String>,
        config_dir: Option<String>,
        cwd: &str,
        run_dir: PathBuf,
        hooks: bool,
        known_psid: Option<String>,
        model: Option<String>,
    ) -> Self {
        Runtime {
            id: id.into(),
            provider,
            kind: kind.into(),
            account_id,
            config_dir,
            cwd: cwd.into(),
            run_dir,
            started_ms: now_ms(),
            spawning: true,
            hooks,
            stopped_by_user: false,
            known_psid: known_psid.clone(),
            pending_input: None,
            ways: crate::journal::Ways::default(),
            carry_queue: false,
            view_changed: false,
            ac: AutoContinue::default(),
            new_activity: Vec::new(),
            automation: None,
            session_started: false,
            hook_offset: 0,
            last_hook: None,
            stop_failure: false,
            turn_hook_ms: 0,
            statusline_mtime: 0,
            rollout: None,
            rollout_offset: 0,
            rollout_state: codex::FileState::default(),
            rollout_last: None,
            last_search: 0,
            copilot_answer: None,
            view: RuntimeView {
                id: id.into(),
                status: "starting".into(),
                attention: None,
                model,
                provider_session_id: known_psid,
                transcript_path: None,
                running: true,
                pid: None,
                context_percent: None,
                auto_continue: false,
                auto_continue_at: None,
                auto_continue_note: None,
                login_url: None,
                pending_input: false,
                pending_text: None,
                inflight: Vec::new(),
                current_activity: None,
                interim: None,
                last_message: None,
                last_prompt: None,
                turn_started_at: None,
                turn_ended_at: None,
                turn_files: 0,
                notice: None,
                dialog: None,
                automation: None,
                git_branch: None,
                git_changed: None,
                error: None,
                cost_usd: None,
                todos: None,
                helpers: Vec::new(),
                helpers_done: 0,
                compact: None,
            },
            last_db_touch: 0,
            cost_logged: None,
            limit_recorded: None,
            submit_check: None,
            folders_ok: false,
            folder_yes: (0, 0),
            supervising: false,
            turn_error: None,
            last_signal: None,
        }
    }

    /// Queue text for delivery (after what is queued already); its way goes into the journal, under the id returned.
    pub fn queue(&mut self, text: String) -> String {
        let id = self.ways.queued(&self.id, &text, now_ms());
        self.pending_input = Some(match self.pending_input.take() {
            Some(prev) => format!("{prev}\n\n{text}"),
            None => text,
        });
        self.show_pending();
        self.view_changed = true;
        id
    }

    /// After a restart: what the old process had on its way (`take_queue`) waits for this one, in front.
    pub fn restore_queue(&mut self, text: Option<String>, mut ways: crate::journal::Ways) {
        ways.inflight.append(&mut self.ways.inflight);
        ways.out.append(&mut self.ways.out);
        self.ways = ways;
        if let Some(t) = text {
            self.pending_input = Some(match self.pending_input.take() {
                Some(p) => format!("{t}\n\n{p}"),
                None => t,
            });
        }
        self.show_pending();
        self.view_changed = true;
    }

    fn show_pending(&mut self) {
        self.view.pending_input = self.pending_input.is_some();
        self.view.pending_text = self.pending_input.as_ref().map(|t| t.chars().take(PENDING_TEXT_MAX).collect());
        if self.view.inflight != self.ways.inflight {
            self.view.inflight = self.ways.inflight.clone();
        }
    }

    /// Claude tells when its session began (hooks); until then it starts, waits at a dialog or hangs.
    /// The user picked an answer: its card goes at once, the next look at the screen decides.
    pub fn dialog_answered(&mut self) {
        self.view.dialog = None;
        if self.view.notice.as_deref() == Some(DIALOG_NOTICE) {
            self.view.notice = None;
        }
        self.view_changed = true;
    }

    fn not_started(&self) -> bool {
        self.kind == "agent" && self.provider == Provider::Claude && self.hooks && !self.session_started
    }

    /// See `StatusInputs::screen_failure_after`: only a Claude agent whose hooks run without
    /// StopFailure (an older CLI) relies on the error line on screen.
    pub fn screen_failure_after(&self) -> Option<i64> {
        (self.provider == Provider::Claude && self.kind == "agent" && self.hooks && !self.stop_failure).then_some(self.turn_hook_ms)
    }

    /// Whether the provider reports turns itself: Claude's hooks, Codex's rollout, Copilot's
    /// event log once it was found (before that, and for Antigravity / custom CLIs, the screen).
    /// See `Diagnosis`; `screen_lines`: how many of the terminal's last lines it carries.
    pub fn diagnosis(&self, h: Option<&crate::pty::PtyHandle>, now: i64, screen_lines: usize) -> Diagnosis {
        let at = |v: i64| (v > 0).then_some(v);
        let screen = match h.filter(|_| screen_lines > 0) {
            Some(h) => {
                let text = h.screen_text();
                let lines: Vec<String> = text.lines().map(|l| l.trim_end().to_string()).filter(|l| !l.trim().is_empty()).collect();
                lines[lines.len().saturating_sub(screen_lines)..].to_vec()
            }
            None => Vec::new(),
        };
        Diagnosis {
            now,
            provider: self.provider.as_str().into(),
            kind: self.kind.clone(),
            status: self.view.status.clone(),
            running: self.view.running,
            exit_code: h.and_then(|h| *h.exit_code.lock()),
            started_at: self.started_ms,
            session_started: (self.kind == "agent" && self.provider == Provider::Claude && self.hooks).then_some(self.session_started),
            signals: self.provider_signals(),
            last_signal: self.last_signal.as_ref().map(|(n, _)| n.clone()),
            last_signal_at: self.last_signal.as_ref().map(|(_, t)| *t),
            last_output_at: h.and_then(|h| at(h.last_output_ms.load(Ordering::Relaxed))),
            last_input_at: h.and_then(|h| at(h.last_input_ms.load(Ordering::Relaxed))),
            pending_chars: self.pending_input.as_ref().map(|t| t.chars().count()).unwrap_or(0),
            unsent: self.submit_check.is_some(),
            notice: self.view.notice.clone(),
            attention: self.view.attention.clone(),
            activity: self.view.current_activity.clone(),
            turn_started_at: self.view.turn_started_at,
            turn_ended_at: self.view.turn_ended_at,
            auto_continue_at: self.view.auto_continue_at,
            model: self.view.model.clone(),
            inflight: self.ways.inflight.clone(),
            screen,
            cli_version: None,
        }
    }

    pub fn provider_signals(&self) -> bool {
        match self.provider {
            Provider::Claude => self.hooks,
            Provider::Codex => true,
            Provider::Copilot => self.rollout.is_some(),
            Provider::Antigravity | Provider::Custom => false,
        }
    }
}

pub type Runtimes = Arc<Mutex<HashMap<String, Runtime>>>;

fn file_mtime(p: &Path) -> i64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Claude: consume new hook events and the latest statusLine snapshot.
fn poll_claude(rt: &mut Runtime, db: &Db) {
    let events = rt.run_dir.join("events.jsonl");
    if let Ok((text, off)) = usage::read_new_lines(&events, rt.hook_offset) {
        rt.hook_offset = off;
        for line in text.lines() {
            let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
            let ts = v.get("ts").and_then(|x| x.as_i64()).unwrap_or_else(now_ms);
            let event = v.get("hook_event_name").and_then(|x| x.as_str()).unwrap_or("");
            if !event.is_empty() {
                rt.last_signal = Some((event.to_string(), ts));
            }
            if helper_event(rt, &v, event, ts) {
                rt.session_started = true;
                continue;
            }
            match event {
                // a question or a plan: from here on it waits for the user, like a permission request (plan 5.5)
                "PreToolUse" if v.get("tool_name").and_then(|x| x.as_str()).is_some_and(crate::approvals::asks_user) => rt.last_hook = Some((false, ts)),
                "UserPromptSubmit" | "PreToolUse" | "PostToolUse" => rt.last_hook = Some((true, ts)),
                "Stop" | "StopFailure" | "Notification" | "SessionEnd" | "PermissionRequest" => rt.last_hook = Some((false, ts)),
                "SessionStart" => rt.session_started = true,
                _ => {}
            }
            // any other hook proves the session runs too (a missing SessionStart must not leave it
            // "not started" while it works)
            if matches!(event, "UserPromptSubmit" | "PreToolUse" | "PostToolUse" | "Stop" | "StopFailure" | "Notification" | "PermissionRequest") {
                rt.session_started = true;
            }
            // a new turn (or a normal end) means the last error is over; StopFailure sets one
            if matches!(event, "UserPromptSubmit" | "PreToolUse" | "PostToolUse" | "Stop") {
                rt.turn_error = None;
                rt.turn_hook_ms = rt.turn_hook_ms.max(ts);
            }
            if event == "StopFailure" {
                // proof the CLI reports failed turns itself
                rt.stop_failure = true;
            }
            if let Some(sid) = v.get("session_id").and_then(|x| x.as_str()) {
                rt.view.provider_session_id = Some(sid.to_string());
            }
            if let Some(tp) = v.get("transcript_path").and_then(|x| x.as_str()) {
                rt.view.transcript_path = Some(tp.to_string());
            }
            claude_activity(rt, &v, event, ts);
        }
    }
    let sl = rt.run_dir.join("statusline.json");
    let m = file_mtime(&sl);
    if m > rt.statusline_mtime {
        rt.statusline_mtime = m;
        if let Some(v) = std::fs::read_to_string(&sl).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
            if let Some(model) = v.pointer("/model/id").and_then(|x| x.as_str()) {
                rt.view.model = Some(model.to_string());
            }
            if let Some(sid) = v.get("session_id").and_then(|x| x.as_str()) {
                rt.view.provider_session_id = Some(sid.to_string());
            }
            if let Some(tp) = v.get("transcript_path").and_then(|x| x.as_str()) {
                rt.view.transcript_path = Some(tp.to_string());
            }
            rt.view.context_percent = v.pointer("/context_window/used_percentage").and_then(|x| x.as_f64());
            if let Some(c) = v.pointer("/cost/total_cost_usd").and_then(|x| x.as_f64()) {
                rt.view.cost_usd = Some(c);
            }
            if let (Some(acc), Some(rl)) = (&rt.account_id, v.get("rate_limits")) {
                let captured = v.get("ts").and_then(|x| x.as_i64()).unwrap_or(m);
                let conn = db.0.lock();
                for name in ["five_hour", "seven_day"] {
                    if let Some(pct) = rl.pointer(&format!("/{name}/used_percentage")).and_then(|x| x.as_f64()) {
                        let resets_at = rl.pointer(&format!("/{name}/resets_at")).and_then(|x| x.as_i64());
                        let w = codex::RateWindow {
                            name: name.into(),
                            used_percent: pct.clamp(0.0, 100.0),
                            window_minutes: Some(if name == "five_hour" { 300 } else { 10080 }),
                            resets_at,
                        };
                        let _ = usage::insert_quota(&conn, acc, "claude", &w, "claude-statusline", captured);
                    }
                }
            }
        }
    }
}

/// How much of the last answer the live view keeps (the hook delivers at most 24 000 characters).
const FULL_ANSWER_CHARS: usize = 24_000;

fn start_turn(rt: &mut Runtime, ts: i64) {
    // (what was typed and arrived: the prompt the CLI reported says it, with its words — or, for
    // CLIs that report none, the tick)
    rt.view.interim = None;
    rt.view.turn_started_at = Some(ts);
    rt.view.turn_ended_at = None;
    rt.view.turn_files = 0;
    rt.view.notice = None;
    if rt.view.current_activity.is_none() {
        rt.view.current_activity = Some("Thinking…".into());
    }
}

/// Fold one activity into the live view and queue it for storage.
fn apply_activity(rt: &mut Runtime, a: crate::activity::Activity) {
    // (Claude's hooks name themselves: poll_claude notes them)
    if !(rt.provider == Provider::Claude && rt.hooks) {
        rt.last_signal = Some((a.kind.clone(), a.ts));
    }
    match a.kind.as_str() {
        "prompt" => {
            rt.ways.turn_started(&rt.id, Some(&a.text), a.ts);
            rt.view.last_prompt = Some(a.text.clone());
            start_turn(rt, a.ts);
            rt.view.current_activity = Some("Thinking…".into());
        }
        "tool" => rt.view.current_activity = Some(a.text.clone()),
        "file" => {
            rt.view.turn_files += 1;
            rt.view.current_activity = Some(a.text.clone());
        }
        "interim" => {
            // what it says while it works: shown live, spoken in conversations, not in the timeline
            rt.view.interim = Some(a.text.clone());
            return;
        }
        "done" => {
            rt.ways.turn_ended(&rt.id, a.ts);
            rt.view.current_activity = None;
            rt.view.interim = None;
            rt.view.turn_ended_at = Some(a.ts);
            rt.view.notice = None;
            if !a.text.is_empty() {
                rt.view.last_message = Some(a.text.clone());
            }
        }
        _ => {}
    }
    // Reads and searches would drown the timeline: kept as "look", for the agent's trail only (plan 2.2)
    let noisy = a.kind == "tool" && (a.text.starts_with("Reading ") || a.text.starts_with("Searching ") || a.text == "Updating the todo list");
    rt.new_activity.push(if noisy { crate::activity::Activity { kind: "look".into(), ..a } } else { a });
}

fn claude_activity(rt: &mut Runtime, v: &Value, event: &str, ts: i64) {
    use crate::activity::{describe_claude_tool, excerpt, Activity};
    match event {
        "UserPromptSubmit" => {
            let p = v
                .get("prompt")
                .and_then(|x| x.as_str())
                .map(crate::activity::prompt_excerpt)
                .unwrap_or_else(|| "Prompt submitted".into());
            apply_activity(rt, Activity::new(ts, "prompt", p, None));
        }
        "PreToolUse" => {
            let tool = v.get("tool_name").and_then(|x| x.as_str()).unwrap_or("tool");
            if let Some(t) = todos_of(v) {
                rt.view.todos = Some(t);
            }
            let (label, _) = describe_claude_tool(tool, v.get("tool_input").unwrap_or(&Value::Null));
            // a question or a plan of its own: it waits for the user from here on (plan 5.5)
            rt.view.notice = match tool {
                "AskUserQuestion" => Some("Claude has a question for you".into()),
                "ExitPlanMode" => Some("Claude has a plan for you to approve".into()),
                _ => None,
            };
            // M17: a sentence it wrote before this tool is in the transcript now
            let transcript = v.get("transcript_path").and_then(|x| x.as_str()).map(str::to_string).or_else(|| rt.view.transcript_path.clone());
            if let Some(said) = transcript.and_then(|t| crate::activity::claude_interim(Path::new(&t))) {
                if rt.view.interim.as_deref() != Some(said.as_str()) {
                    rt.view.interim = Some(said);
                }
            }
            let is_edit = matches!(tool, "Edit" | "MultiEdit" | "Write" | "NotebookEdit");
            if is_edit {
                rt.view.current_activity = Some(label);
            } else {
                // what it read is part of what it knows (plan 4.6)
                let read = (tool == "Read").then(|| v.pointer("/tool_input/file_path").and_then(|x| x.as_str()).map(str::to_string)).flatten();
                apply_activity(rt, Activity::new(ts, "tool", label, read));
            }
        }
        "PostToolUse" => {
            // The tool ran, so a permission request for it was answered.
            rt.view.notice = None;
            let tool = v.get("tool_name").and_then(|x| x.as_str()).unwrap_or("tool");
            let (label, file) = describe_claude_tool(tool, v.get("tool_input").unwrap_or(&Value::Null));
            if let Some(f) = file {
                apply_activity(rt, Activity::new(ts, "file", label, Some(f)));
            }
        }
        "PreCompact" => {
            let times = rt.view.compact.as_ref().map_or(0, |c| c.times) + 1;
            let trigger = v.get("trigger").and_then(|x| x.as_str()).unwrap_or("auto").to_string();
            rt.view.compact = Some(CompactView { at: ts, trigger, done: None, times, summary: None });
        }
        "PostCompact" => {
            let c = rt.view.compact.get_or_insert_with(|| CompactView { at: ts, trigger: "auto".into(), done: None, times: 1, summary: None });
            c.done = Some(ts);
            c.summary = v.get("compact_summary").and_then(|x| x.as_str()).filter(|s| !s.trim().is_empty()).map(str::to_string);
            // the old number no longer holds; the status line brings the new one
            rt.view.context_percent = None;
            rt.new_activity.push(Activity::new(ts, "compact", "Conversation summed up", None));
        }
        "PermissionRequest" => {
            // the hook bus: the approval is asked before its dialog shows – in the words of the
            // Notification that follows, so everything that knows that one knows this (no timeline
            // entry here: the Notification brings it)
            let tool = v.get("tool_name").and_then(|x| x.as_str()).unwrap_or("a tool");
            rt.view.notice = Some(format!("Claude needs your permission to use {tool}"));
        }
        "Notification" => {
            // "Claude is waiting for your input" (idle reminder) repeats the done signal;
            // only permission requests and similar need a separate "needs you" notice.
            let idle = v.get("notification_type").and_then(|x| x.as_str()) == Some("idle_prompt")
                || v.get("message").and_then(|x| x.as_str()).is_some_and(|m| m.to_lowercase().contains("waiting for your input"));
            if idle {
                return;
            }
            if let Some(m) = v.get("message").and_then(|x| x.as_str()) {
                rt.view.notice = Some(excerpt(m, 160));
                rt.new_activity.push(Activity::new(ts, "input", excerpt(m, 160), None));
            }
        }
        "Stop" => {
            let msg = v
                .get("last_assistant_message")
                .and_then(|x| x.as_str())
                .map(str::to_string)
                .or_else(|| rt.view.transcript_path.as_deref().and_then(|t| crate::activity::claude_last_message(Path::new(t))))
                .unwrap_or_default();
            apply_activity(rt, Activity::new(ts, "done", crate::activity::excerpt_lines(&msg, crate::activity::ANSWER_CHARS), None));
            // The live view keeps the whole answer (an operator's action block for a big board is
            // longer than the timeline excerpt); the timeline stores the excerpt.
            if !msg.trim().is_empty() {
                rt.view.last_message = Some(msg.chars().take(FULL_ANSWER_CHARS).collect());
            }
        }
        "StopFailure" => {
            // An API error ended the turn: over, but not done (no answer, no review).
            let fallback = rt.view.transcript_path.as_deref().and_then(|t| crate::activity::claude_last_message(Path::new(t)));
            let e = crate::failure::claude_stop_failure(v, fallback, ts);
            end_failed_turn(rt, e);
        }
        _ => {}
    }
}

/// A turn ended in an error: the live view shows it ended, the timeline gets the error.
fn end_failed_turn(rt: &mut Runtime, e: crate::failure::TurnError) {
    rt.ways.turn_failed(&rt.id, e.at, &e.kind);
    rt.view.current_activity = None;
    rt.view.interim = None;
    rt.view.notice = None;
    rt.view.turn_ended_at = Some(e.at);
    rt.new_activity.push(crate::activity::Activity::new(e.at, "error", format!("{}: {}", crate::failure::label(&e.kind), e.message), None));
    rt.turn_error = Some(e);
}

/// Codex: locate this session's rollout file, then tail it.
fn poll_codex(rt: &mut Runtime, db: &Db, claimed: &[PathBuf]) {
    let now = now_ms();
    if rt.rollout.is_none() {
        if now - rt.last_search < 2000 {
            return;
        }
        rt.last_search = now;
        let home = rt.config_dir.clone().map(PathBuf::from).unwrap_or_else(|| crate::paths::default_config_dir("codex"));
        rt.rollout = find_rollout(&home, &rt.cwd, rt.started_ms, rt.known_psid.as_deref(), claimed);
        if let Some(p) = &rt.rollout {
            // For a resumed session, skip history: only new lines matter for live status.
            if rt.known_psid.is_some() {
                rt.rollout_offset = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
                if let Ok(first) = std::fs::read_to_string(p).map(|s| s.lines().next().unwrap_or("").to_string()) {
                    if let Some((id, cwd, _)) = codex::read_meta(&first) {
                        rt.rollout_state.session_id = Some(id);
                        rt.rollout_state.cwd = cwd;
                    }
                }
            }
        }
    }
    let Some(path) = rt.rollout.clone() else { return };
    rt.view.transcript_path = Some(path.to_string_lossy().into_owned());
    if let Ok((text, off)) = usage::read_new_lines(&path, rt.rollout_offset) {
        rt.rollout_offset = off;
        let mut latest_rl = None;
        for line in text.lines() {
            if let Some(rl) = codex::rate_limits_of(line) {
                latest_rl = Some(rl);
            }
            match codex::parse_line(line, &mut rt.rollout_state) {
                Some(codex::Event::TaskStarted(t)) => {
                    rt.rollout_last = Some((true, t));
                    rt.turn_error = None;
                    start_turn(rt, now_ms());
                }
                Some(codex::Event::TaskComplete(t)) => rt.rollout_last = Some((false, t)),
                _ => {}
            }
            // the turn ended in an error (task_complete.error): failed, not done
            if let Some(raw) = crate::failure::codex_turn_error(line) {
                end_failed_turn(rt, crate::failure::TurnError::new(&raw, None, now_ms()));
                continue;
            }
            let cwd = rt.rollout_state.cwd.clone().unwrap_or_else(|| rt.cwd.clone());
            for a in crate::activity::codex_activity(line, now_ms(), Some(&cwd)) {
                apply_activity(rt, a);
            }
        }
        if let Some(sid) = &rt.rollout_state.session_id {
            rt.view.provider_session_id = Some(sid.clone());
        }
        if let Some(m) = &rt.rollout_state.model {
            rt.view.model = Some(m.clone());
        }
        if let (Some(acc), Some((ts, windows))) = (&rt.account_id, latest_rl) {
            let conn = db.0.lock();
            for w in &windows {
                let _ = usage::insert_quota(&conn, acc, "codex", w, "codex-rollout", ts);
            }
        }
    }
}

pub fn find_rollout(home: &Path, cwd: &str, started_ms: i64, psid: Option<&str>, claimed: &[PathBuf]) -> Option<PathBuf> {
    let today = chrono::Local::now();
    let mut best: Option<(i64, PathBuf)> = None;
    for d in [today, today - chrono::Duration::days(1)] {
        let dir = home.join("sessions").join(d.format("%Y/%m/%d").to_string());
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            if !name.starts_with("rollout-") || claimed.contains(&p) {
                continue;
            }
            if let Some(id) = psid {
                if name.contains(id) {
                    return Some(p);
                }
                continue;
            }
            let m = file_mtime(&p);
            if m < started_ms - 5_000 {
                continue;
            }
            let first = std::fs::File::open(&p).ok().and_then(|f| {
                use std::io::BufRead;
                std::io::BufReader::new(f).lines().next()?.ok()
            });
            let Some((_, meta_cwd, meta_ts)) = first.as_deref().and_then(codex::read_meta) else { continue };
            if meta_ts.map(|t| t < started_ms - 10_000).unwrap_or(false) {
                continue;
            }
            if meta_cwd.map(|c| same_path(Path::new(&c), Path::new(cwd))).unwrap_or(false) {
                let t = meta_ts.unwrap_or(m);
                if best.as_ref().map(|(bt, _)| t < *bt).unwrap_or(true) {
                    best = Some((t, p));
                }
            }
        }
    }
    best.map(|b| b.1)
}

/// Copilot: locate this session's event log (`session-state/<id>/events.jsonl`), then tail it.
/// Until it is found the session runs on screen heuristics like a custom CLI.
fn poll_copilot(rt: &mut Runtime, claimed: &[PathBuf]) {
    use crate::activity::{excerpt, excerpt_lines, Activity, ANSWER_CHARS};
    use crate::copilot::Event;
    let now = now_ms();
    if rt.rollout.is_none() {
        if now - rt.last_search < 2000 {
            return;
        }
        rt.last_search = now;
        let home = rt.config_dir.clone().map(PathBuf::from).unwrap_or_else(|| crate::paths::default_config_dir("copilot"));
        if let Some((id, log)) = crate::copilot::find_session(&home, &rt.cwd, rt.started_ms, rt.known_psid.as_deref(), claimed) {
            // a resumed conversation: only new lines matter for the live view
            if rt.known_psid.is_some() {
                rt.rollout_offset = std::fs::metadata(&log).map(|m| m.len()).unwrap_or(0);
            }
            rt.view.provider_session_id = Some(id);
            rt.rollout = Some(log);
        }
    }
    let Some(path) = rt.rollout.clone() else { return };
    rt.view.transcript_path = Some(path.to_string_lossy().into_owned());
    let Ok((text, off)) = usage::read_new_lines(&path, rt.rollout_offset) else { return };
    rt.rollout_offset = off;
    for line in text.lines() {
        let Some((ev, ts)) = crate::copilot::parse_line(line) else { continue };
        let ts = ts.unwrap_or_else(now_ms);
        match ev {
            Event::Prompt(p) => {
                rt.rollout_last = Some((true, ts));
                rt.turn_error = None;
                rt.copilot_answer = None;
                apply_activity(rt, Activity::new(ts, "prompt", crate::activity::prompt_excerpt(&p), None));
            }
            Event::Working => {
                rt.rollout_last = Some((true, ts));
                rt.turn_error = None;
                if rt.view.turn_started_at.is_none() || rt.view.turn_ended_at.is_some() {
                    start_turn(rt, ts);
                }
            }
            Event::Tool { label, file } => {
                rt.rollout_last = Some((true, ts));
                rt.view.notice = None;
                match file {
                    Some(f) => apply_activity(rt, Activity::new(ts, "file", label, Some(f))),
                    None => apply_activity(rt, Activity::new(ts, "tool", label, None)),
                }
            }
            Event::Message { text, final_answer } => {
                if final_answer && !text.is_empty() {
                    rt.copilot_answer = Some(text);
                } else if !text.is_empty() {
                    // a sentence before a tool call: shown live (and spoken in conversations)
                    rt.view.interim = Some(excerpt(&text, 400));
                }
            }
            // a model call ended with a final answer, or the loop ended: the turn is over
            Event::TurnEnd if rt.copilot_answer.is_none() => {}
            Event::TurnEnd | Event::Idle => {
                if rt.rollout_last.is_some_and(|(w, _)| !w) && rt.view.turn_ended_at.is_some() {
                    continue; // already ended (turn_end, then idle)
                }
                rt.rollout_last = Some((false, ts));
                let msg = rt.copilot_answer.take().unwrap_or_default();
                apply_activity(rt, Activity::new(ts, "done", excerpt_lines(&msg, ANSWER_CHARS), None));
                if !msg.trim().is_empty() {
                    rt.view.last_message = Some(msg.chars().take(FULL_ANSWER_CHARS).collect());
                }
            }
            Event::Error { message, status } => {
                rt.rollout_last = Some((false, ts));
                rt.copilot_answer = None;
                let raw = match status {
                    Some(s) if !message.contains(&s.to_string()) => format!("{message} ({s})"),
                    _ => message,
                };
                end_failed_turn(rt, crate::failure::TurnError::new(&raw, None, ts));
            }
            Event::Context(pct) => rt.view.context_percent = Some(pct),
        }
    }
}

static TRUST_PROMPT: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r"(?i)(trust (the files|this folder|the contents|this directory)|one you trust|allow codex to work|sign in with (chatgpt|device code)|provide your own api key|select login method|choose the text style|press enter to continue|finish signing in|log in to|login method|update now \(runs)|keep browser tools off|sign in with google|paste the authori[sz]ation code").unwrap()
});

/// Claude Code's one-time "Claude in Chrome extension detected" question. The cockpit answers it
/// with the default — browser tools stay off (`/chrome` turns them on) — so a queued task is
/// not typed into the dialog and lost. Only the dialog's own option line counts: the phrase in an
/// agent's output (a grep, a file it read) must not make the cockpit press Esc into a busy session.
static BROWSER_PROMPT: once_cell::sync::Lazy<regex::Regex> =
    once_cell::sync::Lazy::new(|| regex::Regex::new(r"(?im)^[ \t]*(?:│[ \t]*)?(?:[❯›>][ \t]*)?(?:\d+[.)][ \t]*)?No, keep browser tools off\b").unwrap());

pub const DIALOG_NOTICE: &str = "It asks something before it can go on";

/// What the CLIs show once their input box is ready (footer / empty-composer placeholder).
static READY_HINT: once_cell::sync::Lazy<regex::Regex> = once_cell::sync::Lazy::new(|| {
    regex::Regex::new(r"(?i)(for shortcuts|context left|ask codex to do anything|ask a follow-up|shift\+tab to cycle|plan mode on|accept edits on|bypass permissions on|auto mode on)").unwrap()
});

/// Whether the CLI can take typed input now: output settled, and no onboarding / trust /
/// login dialog on the visible screen (typing there would answer the dialog instead).
pub fn ready_for_input(provider: Provider, hooks: bool, session_started: bool, started_ms: i64, last_output_ms: i64, now: i64, screen: &str) -> bool {
    if last_output_ms == 0 || now - last_output_ms < 1500 || now - started_ms < 3000 {
        return false;
    }
    // Claude says when its session began. Hooks that never report (switched off by a policy, a
    // broken hook command) must not keep a message back forever: then its input box is the proof.
    if provider == Provider::Claude && hooks && !session_started && (now - started_ms < START_GRACE_MS || !READY_HINT.is_match(screen)) {
        return false;
    }
    // Nothing rendered yet (e.g. the terminal has not answered the console's startup query).
    if screen.trim().is_empty() || TRUST_PROMPT.is_match(screen) || crate::dialog::read(screen).is_some() {
        return false;
    }
    // Claude with hooks already proved readiness via SessionStart; otherwise the input box
    // itself must be visible (Codex may sit silently while it installs its daemon).
    // Custom CLIs, Copilot and Antigravity have no footer we can rely on across versions:
    // settled output without a dialog is the best signal.
    (provider == Provider::Claude && hooks)
        || matches!(provider, Provider::Custom | Provider::Copilot | Provider::Antigravity)
        || READY_HINT.is_match(screen)
}

/// When to continue after a usage limit: the reset printed by the CLI, else the latest
/// quota snapshot of an exhausted window, else a retry interval. Adds a small grace period.
pub fn resolve_reset(detected_ms: Option<i64>, quota_resets_ms: Option<i64>, now: i64, retry_min: i64) -> (i64, &'static str) {
    const GRACE: i64 = 90_000;
    match (detected_ms, quota_resets_ms) {
        (Some(t), _) if t > now - 60_000 => (t.max(now) + GRACE, "reset time printed by the CLI"),
        (_, Some(t)) if t > now => (t + GRACE, "reset time from quota data"),
        _ => (now + retry_min.clamp(1, 240) * 60_000, "no reset time known; retrying periodically"),
    }
}

fn exhausted_window_reset(db: &Db, account: &str, now: i64) -> Option<i64> {
    let c = db.0.lock();
    c.query_row(
        "SELECT MAX(q.resets_at) FROM quota_snapshots q
         JOIN (SELECT window, MAX(captured_at) m FROM quota_snapshots WHERE account_id=?1 GROUP BY window) l
           ON l.window=q.window AND l.m=q.captured_at
         WHERE q.account_id=?1 AND q.used_percent >= 98 AND q.resets_at IS NOT NULL",
        [account],
        |r| r.get::<_, Option<i64>>(0),
    )
    .ok()
    .flatten()
    .map(|s| s * 1000)
    .filter(|t| *t > now)
}

fn setting_i64(db: &Db, key: &str, default: i64) -> i64 {
    store::get_setting(&db.0.lock(), key).ok().flatten().and_then(|v| v.as_i64()).unwrap_or(default)
}

fn setting_string(db: &Db, key: &str) -> Option<String> {
    store::get_setting(&db.0.lock(), key).ok().flatten().and_then(|v| v.as_str().map(str::to_string)).filter(|s| !s.trim().is_empty())
}

/// How long to wait between the text and its Enter. The CLIs treat fast input as a paste and
/// ignore (or insert) an Enter that arrives while they are still processing it.
pub fn submit_delay_ms(text: &str) -> u64 {
    (450 + text.chars().count() as u64 / 4).min(1_800)
}

/// Keys per write and the pause between writes when a message is typed into Claude Code.
const TYPE_CHUNK: usize = 64;
const TYPE_PAUSE_MS: u64 = 8;

/// A message as Claude Code keystrokes. Claude Code wraps a *paste* (bracketed, or a big burst)
/// in `<pasted_content>`, and the model then treats it as foreign text, not as the user's request
/// — so the cockpit types it instead: line breaks as Alt+Enter, tabs as spaces, no other control
/// keys, and a leading `!` (bash mode), `?` (help) or `#` (memory) kept literal by a space in
/// front. A leading `/` stays a slash command only when the first word is one (`/compact`,
/// `/review fix it`) — a path or other text starting with `/` is kept literal too, so a composed
/// message never opens the command menu. A line ending in an `@` word gets a space after it, so
/// the file-autocomplete menu is closed before the line break or the Enter (which would pick a
/// suggestion instead of sending).
pub fn claude_keys(text: &str) -> Vec<String> {
    let text = text.replace("\r\n", "\n").replace('\t', "  ");
    let mut keys: Vec<String> = Vec::with_capacity(text.len() + 2);
    let first = text.lines().next().unwrap_or("");
    if text.starts_with(['!', '?', '#']) || (text.starts_with('/') && !is_slash_command(first)) {
        keys.push(" ".into());
    }
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            keys.push("\x1b\r".into());
        }
        keys.extend(line.chars().filter(|c| !c.is_control()).map(|c| c.to_string()));
        if line.split_whitespace().last().is_some_and(|w| w.contains('@')) {
            keys.push(" ".into());
        }
    }
    keys
}

/// `/name` or `/name args` (name: letters, digits, `-`, `_`, `:`) — what a user types to run a
/// Claude Code slash command; `/src/a.ts …` or `/ ` is not one.
fn is_slash_command(first_line: &str) -> bool {
    let word = first_line.split_whitespace().next().unwrap_or("");
    let mut name = word.strip_prefix('/').unwrap_or("").chars();
    name.next().is_some_and(|c| c.is_ascii_alphabetic()) && name.all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | ':'))
}

/// How long typing this message takes (see `deliver_input`).
pub fn typing_ms(text: &str, provider: Provider) -> u64 {
    if provider != Provider::Claude {
        return 0;
    }
    (claude_keys(text).len().div_ceil(TYPE_CHUNK) as u64) * TYPE_PAUSE_MS
}

/// Type text into a CLI followed by Enter. Claude Code gets it typed in small bursts (see
/// `claude_keys`); Codex a bracketed paste (one atomic paste, never mistaken for typed keys);
/// other CLIs plain keystrokes.
pub fn deliver_input(h: &crate::pty::PtyHandle, text: &str, provider: Provider) -> crate::error::AppResult<()> {
    let text = text.replace("\r\n", "\n");
    if provider == Provider::Claude {
        for chunk in claude_keys(&text).chunks(TYPE_CHUNK) {
            h.write(chunk.concat().as_bytes())?;
            std::thread::sleep(std::time::Duration::from_millis(TYPE_PAUSE_MS));
        }
    } else if provider != Provider::Custom || text.contains('\n') {
        h.write(format!("\x1b[200~{text}\x1b[201~").as_bytes())?;
    } else {
        h.write(text.as_bytes())?;
    }
    std::thread::sleep(std::time::Duration::from_millis(submit_delay_ms(&text)));
    h.write(b"\r")?;
    if provider == Provider::Codex && text.chars().count() > 200 {
        // Codex reads keys that arrive in a burst as a paste: an Enter right after a long text
        // can become a line break. A second Enter submits it (on an empty prompt it does nothing).
        std::thread::sleep(std::time::Duration::from_millis(900));
        h.write(b"\r")?;
    }
    Ok(())
}

fn squash(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// The first words of a prompt, as they would appear in the CLI's input box.
pub fn submit_probe(text: &str) -> String {
    let first = text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
    squash(first).chars().take(32).collect()
}

/// Whether typed text still sits in the input area (the last lines of the screen).
pub fn still_in_input(screen: &str, probe: &str) -> bool {
    if probe.chars().count() < 6 {
        return false;
    }
    let lines: Vec<&str> = screen.lines().filter(|l| !l.trim().is_empty()).collect();
    let tail = lines[lines.len().saturating_sub(12)..].join(" ");
    squash(&tail).contains(probe)
}

/// File changes for CLIs without per-file events (Codex, Claude without hooks): poll git in
/// each working directory and attribute new changes to the sessions working there.
pub fn spawn_git_watch(app: AppHandle, db: Arc<Db>, runtimes: Runtimes) {
    std::thread::Builder::new()
        .name("activity-git".into())
        .spawn(move || {
            let mut watch = crate::activity::GitWatch::default();
            loop {
                std::thread::sleep(std::time::Duration::from_secs(6));
                // (id, cwd, working?, needs file attribution?) of running agents.
                let all: Vec<(String, String, bool, bool)> = runtimes
                    .lock()
                    .values()
                    .filter(|r| r.kind == "agent" && r.view.running)
                    .map(|r| (r.id.clone(), r.cwd.clone(), r.view.status == "working", r.provider == Provider::Codex || !r.hooks))
                    .collect();
                let targets: Vec<(String, String, bool)> = all.iter().filter(|t| t.3).map(|t| (t.0.clone(), t.1.clone(), t.2)).collect();
                let mut dirs: Vec<String> = all.iter().map(|t| t.1.clone()).collect();
                dirs.sort();
                dirs.dedup();
                let mut found: Vec<(String, crate::activity::Activity)> = Vec::new();
                let mut summary: Vec<(String, Option<String>, Option<usize>)> = Vec::new();
                for dir in &dirs {
                    let dir = dir.as_str();
                    let changes = watch.changes(Path::new(dir));
                    let branch = watch.dirty.contains_key(Path::new(dir)).then(|| crate::activity::git_branch(Path::new(dir))).flatten();
                    summary.push((dir.to_string(), branch, watch.dirty.get(Path::new(dir)).copied()));
                    let changes: Vec<_> = if targets.iter().any(|t| t.1 == dir) { changes } else { vec![] };
                    if changes.is_empty() {
                        continue;
                    }
                    let here: Vec<&(String, String, bool)> = targets.iter().filter(|t| t.1 == dir).collect();
                    let working: Vec<&&(String, String, bool)> = here.iter().filter(|t| t.2).collect();
                    // Only attribute when an agent is working; otherwise it was probably the user.
                    let owners: Vec<String> = if working.is_empty() { vec![] } else { working.iter().map(|t| t.0.clone()).collect() };
                    for (file, ts) in changes {
                        let f = file.to_string_lossy().into_owned();
                        let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                        for id in &owners {
                            found.push((id.clone(), crate::activity::Activity::new(ts, "file", format!("Changed {name}"), Some(f.clone()))));
                        }
                    }
                }
                // Branch + uncommitted count for every running agent (overview cards).
                let mut git_views = Vec::new();
                {
                    let mut rts = runtimes.lock();
                    for rt in rts.values_mut().filter(|r| r.kind == "agent" && r.view.running) {
                        if let Some((_, b, n)) = summary.iter().find(|s| s.0 == rt.cwd) {
                            if rt.view.git_branch != *b || rt.view.git_changed != *n {
                                rt.view.git_branch = b.clone();
                                rt.view.git_changed = *n;
                                git_views.push(rt.view.clone());
                            }
                        }
                    }
                }
                for v in git_views {
                    let _ = app.emit("session-runtime", &v);
                }
                if found.is_empty() {
                    continue;
                }
                let mut stored = Vec::new();
                {
                    let conn = db.0.lock();
                    for (id, a) in found {
                        // Skip what the rollout already reported for this session.
                        let dup = conn
                            .query_row(
                                "SELECT 1 FROM activity WHERE session_id=?1 AND kind='file' AND lower(file)=lower(?2) AND ts > ?3",
                                rusqlite::params![id, a.file, a.ts - 60_000],
                                |_| Ok(()),
                            )
                            .is_ok();
                        if !dup && crate::activity::insert(&conn, &id, &a).is_ok() {
                            stored.push((id, a));
                        }
                    }
                }
                {
                    let mut rts = runtimes.lock();
                    for (id, _) in &stored {
                        if let Some(rt) = rts.get_mut(id) {
                            rt.view.turn_files += 1;
                        }
                    }
                }
                for (id, a) in stored {
                    let _ = app.emit("session-activity", serde_json::json!({ "id": id, "activity": a }));
                }
            }
        })
        .expect("spawn git watch");
}

/// Quota window from a CLI's limit message: which window (weekly vs. 5-hour) and when it
/// resets. None without a readable reset time (a guess would be worse than no data).
pub fn limit_window(text: &str, now: chrono::DateTime<chrono::Local>) -> Option<crate::usage::codex::RateWindow> {
    let resets = crate::detect::reset_at_ms(text, now)?;
    let weekly = text.to_lowercase().contains("week");
    Some(crate::usage::codex::RateWindow {
        name: if weekly { "seven_day" } else { "five_hour" }.into(),
        used_percent: 100.0,
        window_minutes: Some(if weekly { 10_080 } else { 300 }),
        resets_at: Some(resets / 1000),
    })
}

/// Turns for CLIs without hooks/logs (custom tools, Claude without hooks): input starts a turn,
/// output after it followed by 2.5 s of quiet ends it. Quick answers never look "working" to
/// the status heuristic, but still get a turn end the UI can rely on.
pub fn heuristic_turns(view: &mut RuntimeView, in_ms: i64, out_ms: i64, now: i64) {
    if in_ms > 0 && view.turn_started_at.is_none_or(|t| in_ms > t) && view.turn_ended_at.is_none_or(|e| in_ms > e) {
        view.turn_started_at = Some(in_ms);
        view.turn_ended_at = None;
    }
    if let (Some(start), None) = (view.turn_started_at, view.turn_ended_at) {
        if out_ms > start && now - out_ms >= 2500 {
            view.turn_ended_at = Some(out_ms);
        }
    }
}

/// The error a session shows: the provider's report, else (status "error" from the screen) the
/// error block on screen.
fn turn_error_view(provider: Option<&crate::failure::TurnError>, status: &str, detection: Option<&(Signal, i64)>, h: Option<&crate::pty::PtyHandle>) -> Option<crate::failure::TurnError> {
    match status {
        "error" | "rate-limited" if provider.is_some() => provider.cloned(),
        "error" => {
            let (_, t) = detection.filter(|(s, _)| *s == Signal::TurnFailed)?;
            let line = h?.detection.lock().as_ref().map(|(d, _)| d.text.clone())?;
            let text = crate::failure::block_on_screen(&h?.screen_text(), &line).unwrap_or(line);
            Some(crate::failure::TurnError::new(&text, None, *t))
        }
        _ => None,
    }
}

/// Set when a hook event came in over the hook bus (`mcp.rs` `/hook`): the next tick runs now.
static WAKE: (std::sync::Mutex<bool>, std::sync::Condvar) = (std::sync::Mutex::new(false), std::sync::Condvar::new());

/// A hook event is waiting: tick now, not at the next full second (plan 0.6, hook bus).
pub fn wake() {
    let (flag, cv) = &WAKE;
    *flag.lock().unwrap_or_else(|e| e.into_inner()) = true;
    cv.notify_one();
}

/// Wait until the next tick is due: a second after the last one, or at once when woken.
fn wait_for_tick() {
    let (flag, cv) = &WAKE;
    let guard = flag.lock().unwrap_or_else(|e| e.into_inner());
    let (mut woken, _) = cv.wait_timeout_while(guard, std::time::Duration::from_millis(1000), |w| !*w).unwrap_or_else(|e| e.into_inner());
    *woken = false;
}

/// Background loop: one tick per second, and at once when a hook event came in.
pub fn spawn_monitor(app: AppHandle, db: Arc<Db>, pty: Arc<PtyManager>, runtimes: Runtimes) {
    std::thread::Builder::new()
        .name("session-monitor".into())
        .spawn(move || loop {
            wait_for_tick();
            tick(&app, &db, &pty, &runtimes);
        })
        .expect("spawn monitor");
}

pub fn tick(app: &AppHandle, db: &Db, pty: &PtyManager, runtimes: &Runtimes) {
    let began = std::time::Instant::now();
    let mut to_emit: Vec<RuntimeView> = Vec::new();
    let mut deliveries: Vec<(Arc<crate::pty::PtyHandle>, String, Provider)> = Vec::new();
    let mut enters: Vec<Arc<crate::pty::PtyHandle>> = Vec::new();
    let mut escapes: Vec<Arc<crate::pty::PtyHandle>> = Vec::new();
    let mut picks: Vec<(Arc<crate::pty::PtyHandle>, crate::dialog::Dialog, usize)> = Vec::new();
    let mut resume_requests: Vec<(String, String)> = Vec::new();
    let mut new_activity: Vec<(String, crate::activity::Activity)> = Vec::new();
    let mut automation_saves: Vec<crate::automation::Automation> = Vec::new();
    let mut supervise: Vec<crate::automation::SuperviseJob> = Vec::new();
    let mut journal_rows: Vec<crate::journal::Row> = Vec::new();
    let mut rts = runtimes.lock();
    let mut claimed: Vec<PathBuf> = rts.values().filter_map(|r| r.rollout.clone()).collect();
    let now = now_ms();
    // Oldest session first: Codex agents started together in one folder claim their rollout
    // logs in start order, and a log found in this tick is taken before the next one looks.
    let mut order: Vec<&mut Runtime> = rts.values_mut().collect();
    order.sort_by_key(|r| r.started_ms);
    for rt in order {
        if rt.spawning {
            continue;
        }
        let handle = pty.get(&rt.id);
        let (running, exited, code, out_ms, in_ms, detection, pid) = match &handle {
            Some(h) => (
                !h.exited.load(Ordering::SeqCst),
                h.exited.load(Ordering::SeqCst),
                *h.exit_code.lock(),
                h.last_output_ms.load(Ordering::Relaxed),
                h.last_input_ms.load(Ordering::Relaxed),
                h.detection.lock().as_ref().map(|(d, t)| (d.signal.clone(), *t)),
                h.pid,
            ),
            None => (false, false, None, 0, 0, None, None),
        };
        // Snapshot before polling so model / id discoveries count as changes and get persisted.
        let prev = rt.view.clone();
        if running && rt.kind == "agent" {
            match rt.provider {
                Provider::Claude if rt.hooks => poll_claude(rt, db),
                Provider::Codex | Provider::Copilot => {
                    if rt.provider == Provider::Codex {
                        poll_codex(rt, db, &claimed);
                    } else {
                        poll_copilot(rt, &claimed);
                    }
                    if let Some(p) = rt.rollout.as_ref().filter(|p| !claimed.contains(p)) {
                        claimed.push(p.clone());
                    }
                }
                _ => {}
            }
        }
        let provider_state = match rt.provider {
            Provider::Claude => rt.last_hook,
            Provider::Codex | Provider::Copilot => rt.rollout_last,
            Provider::Antigravity | Provider::Custom => None,
        };
        let signals = rt.provider_signals();
        let inputs = StatusInputs {
            running,
            exited,
            exit_code: code,
            stopped_by_user: rt.stopped_by_user,
            now,
            started_ms: rt.started_ms,
            last_output_ms: out_ms,
            last_input_ms: in_ms,
            provider_signals: rt.kind == "agent" && signals,
            provider_state,
            // an error line in a plain terminal is just output
            detection: detection.filter(|(s, _)| rt.kind == "agent" || *s != Signal::TurnFailed),
            turn_error: rt.turn_error.as_ref().map(|e| e.kind.clone()),
            screen_failure_after: rt.screen_failure_after(),
            not_started: rt.not_started(),
        };
        let (status, mut attention) = compute_status(&inputs);
        if rt.kind == "agent" && !inputs.provider_signals && running {
            heuristic_turns(&mut rt.view, in_ms, out_ms, now);
        }
        rt.view.error = turn_error_view(rt.turn_error.as_ref(), status, inputs.detection.as_ref(), handle.as_deref());
        if let (Some(e), "error") = (&rt.view.error, status) {
            attention = Some(crate::failure::label(&e.kind).into());
        }
        rt.view.status = status.to_string();
        rt.view.attention = attention;
        rt.view.running = running;
        rt.view.pid = pid;

        // --- limit message → quota snapshot ----------------------------------------
        // While an account is limited the CLI sends no quota data (Claude's statusLine only
        // runs with answers), so the overview would show stale numbers. The printed
        // "limit reached · resets 12pm" becomes a 100 % snapshot with that reset time.
        if status == "rate-limited" && rt.kind == "agent" {
            if let (Some(acc), Some((text, t))) = (rt.account_id.clone(), handle.as_ref().and_then(|h| h.detection.lock().as_ref().map(|(d, t)| (d.text.clone(), *t)))) {
                if rt.limit_recorded != Some(t) {
                    rt.limit_recorded = Some(t);
                    if let Some(w) = limit_window(&text, chrono::Local::now()) {
                        let _ = crate::usage::insert_quota(&db.0.lock(), &acc, rt.provider.as_str(), &w, "cli-limit", now);
                    }
                }
            }
        }

        // --- auto-continue after a usage limit -------------------------------------
        if rt.kind == "agent" && rt.view.auto_continue {
            let limited = status == "rate-limited";
            if limited && rt.ac.due.is_none() {
                let text = handle.as_ref().and_then(|h| h.detection.lock().as_ref().map(|(d, _)| d.text.clone()));
                let detected = text.as_deref().and_then(|t| crate::detect::reset_at_ms(t, chrono::Local::now()));
                let quota = rt.account_id.as_deref().and_then(|a| exhausted_window_reset(db, a, now));
                let (due, why) = resolve_reset(detected, quota, now, setting_i64(db, "autoContinueRetryMin", 15));
                if rt.ac.attempts >= AUTO_CONTINUE_MAX_ATTEMPTS {
                    rt.view.auto_continue = false;
                    rt.view.auto_continue_note = Some(format!("Stopped after {} attempts", rt.ac.attempts));
                } else {
                    rt.ac.due = Some(due);
                    rt.ac.delivered_at = None;
                    rt.view.auto_continue_note = Some(why.to_string());
                }
            } else if !limited && running && rt.ac.due.is_some() && rt.ac.delivered_at.is_none() && status != "starting" {
                // Someone answered in the terminal before the scheduled time: they took over.
                if detection_ts(&handle).map(|t| in_ms > t).unwrap_or(false) {
                    rt.ac.due = None;
                    rt.view.auto_continue_note = Some("Cancelled: you continued manually".into());
                }
            }
            if rt.ac.due.is_some_and(|d| now >= d) {
                rt.ac.due = None;
                rt.ac.attempts += 1;
                let msg = setting_string(db, "autoContinueMessage").unwrap_or_else(|| AUTO_CONTINUE_DEFAULT_MESSAGE.into());
                if running {
                    // what you queued meanwhile is never replaced: it continues the work as well
                    if rt.pending_input.is_none() {
                        rt.pending_input = Some(msg);
                    }
                    rt.ac.delivered_at = Some(now);
                    rt.ac.verified_retry = false;
                    rt.view.auto_continue_note = Some(format!("Continuing (attempt {})", rt.ac.attempts));
                } else {
                    resume_requests.push((rt.id.clone(), msg));
                    rt.view.auto_continue_note = Some("Restarting session to continue".into());
                }
            }
            // Verify: the CLI should start working shortly after the continue message.
            if let Some(at) = rt.ac.delivered_at {
                let worked = matches!(provider_state, Some((true, t)) if t >= at) || status == "working";
                if worked {
                    rt.ac.delivered_at = None;
                    rt.ac.attempts = 0;
                    rt.view.auto_continue_note = Some("Continued automatically".into());
                } else if rt.pending_input.is_none() && now - at > 45_000 && status != "rate-limited" {
                    if !rt.ac.verified_retry && running {
                        // A menu may have taken the first Enter; try once more.
                        rt.ac.verified_retry = true;
                        rt.ac.delivered_at = Some(now);
                        rt.pending_input = Some(setting_string(db, "autoContinueMessage").unwrap_or_else(|| AUTO_CONTINUE_DEFAULT_MESSAGE.into()));
                    } else {
                        rt.ac.delivered_at = None;
                    }
                }
            }
            rt.view.auto_continue_at = rt.ac.due;
        }

        // --- loops / prompt queues -------------------------------------------------------
        if rt.kind == "agent" {
            if let Some(mut a) = rt.automation.take() {
                use crate::automation::{decide, Ctx, Decision};
                let screen = handle.as_ref().map(|h| h.screen_text()).unwrap_or_default();
                let ready = running
                    && rt.pending_input.is_none()
                    && ready_for_input(rt.provider, rt.hooks, rt.session_started, rt.started_ms, out_ms, now, &screen);
                let ctx = Ctx {
                    now,
                    running,
                    status,
                    ready,
                    provider_signals: signals,
                    turn_ended_at: rt.view.turn_ended_at,
                    last_message: rt.view.last_message.as_deref(),
                    supervising: rt.supervising,
                    started_at: rt.started_ms,
                };
                let before = (a.state.clone(), a.step, a.iteration, a.note.clone(), a.pending.clone());
                match decide(&a, &ctx) {
                    Decision::Wait(note) => a.note = note,
                    Decision::Supervise => {
                        rt.supervising = true;
                        a.note = Some("Reviewing the answer…".into());
                        supervise.push(crate::automation::SuperviseJob {
                            session_id: rt.id.clone(),
                            automation: a.clone(),
                            answer: rt.view.last_message.clone().unwrap_or_default(),
                            account_id: rt.account_id.clone(),
                            transcript: (rt.provider == Provider::Claude).then(|| rt.view.transcript_path.clone()).flatten(),
                        });
                    }
                    Decision::Send { text, step, iteration } => {
                        a.pending = None;
                        rt.pending_input = Some(text);
                        a.step = step;
                        a.iteration = iteration;
                        a.last_sent_at = Some(now);
                        let total = a.total().map(|t| format!("/{t}")).unwrap_or_default();
                        a.note = Some(format!("Sent prompt {}{total}", a.sent()));
                        rt.new_activity.push(crate::activity::Activity::new(now, "loop", format!("{}: prompt {}{total}", a.name, a.sent()), None));
                    }
                    Decision::Finish(reason) => {
                        a.state = "done".into();
                        rt.new_activity.push(crate::activity::Activity::new(now, "loop", format!("{}: {reason}", a.name), None));
                        a.note = Some(reason);
                    }
                }
                if before != (a.state.clone(), a.step, a.iteration, a.note.clone(), a.pending.clone()) {
                    automation_saves.push(a.clone());
                }
                rt.view.automation = Some(AutomationView::of(&a));
                if a.state == "running" {
                    rt.automation = Some(a);
                }
            }
        }

        // --- a question on its screen (a list to choose from) ---------------------------
        if rt.kind == "agent" {
            let d = handle.as_ref().filter(|_| running && out_ms > 0 && now - out_ms > 700).map(|h| crate::dialog::read(&h.screen_text()));
            match (d, &handle) {
                // its browser tools stay off, queued text or not
                (Some(Some(d)), Some(h)) if rt.provider == Provider::Claude && d.options.iter().any(|o| o.starts_with("No, keep browser tools off")) => {
                    if now - out_ms > 800 && !rt.pending_input.as_ref().is_some_and(|_| !rt.carry_queue) {
                        escapes.push(h.clone());
                    }
                }
                (Some(Some(d)), Some(h)) => {
                    // allowed by the user in the cockpit, asked all the same: the same answer. Only while it
                    // starts – later such words on the screen may come from anywhere.
                    let starting = if rt.provider == Provider::Claude && rt.hooks { !rt.session_started } else { now - rt.started_ms < 60_000 };
                    let yes = crate::dialog::yes_to_folder(&d).filter(|_| starting && rt.folders_ok && rt.folder_yes.1 < 6);
                    if let Some(n) = yes {
                        if now - rt.folder_yes.0 > 2_500 {
                            rt.folder_yes = (now, rt.folder_yes.1 + 1);
                            picks.push((h.clone(), d, n));
                        }
                    } else if now - out_ms > 1_200 && now - rt.started_ms > 2_500 {
                        if rt.view.notice.is_none() || rt.view.notice.as_deref() == Some(NOT_STARTED_NOTICE) {
                            rt.view.notice = Some(DIALOG_NOTICE.into());
                        }
                        rt.view.dialog = Some(d);
                    }
                }
                // (still drawing: what was there stays until it is read again)
                (None, Some(_)) if running => {}
                _ => {
                    rt.view.dialog = None;
                    if rt.view.notice.as_deref() == Some(DIALOG_NOTICE) {
                        rt.view.notice = None;
                    }
                }
            }
        }
        // --- a start that does not come through -----------------------------------------
        // (said, never waited out in silence: what is queued for it would seem to vanish)
        if running && rt.not_started() && rt.view.dialog.is_none() && now - rt.started_ms > START_GRACE_MS {
            if rt.view.notice.is_none() {
                rt.view.notice = Some(NOT_STARTED_NOTICE.into());
            }
        } else if rt.view.notice.as_deref() == Some(NOT_STARTED_NOTICE) {
            rt.view.notice = None;
        }
        // --- queued input (initial task, auto-continue, broadcast) --------------------
        // (during a restart nothing more goes into the old process: it is for the new one)
        // (nor on top of typed text the CLI has not taken yet: it would be lost with it)
        if running && rt.pending_input.is_some() && !rt.carry_queue && rt.submit_check.is_none() {
            if let Some(h) = &handle {
                let screen = h.screen_text();
                if ready_for_input(rt.provider, rt.hooks, rt.session_started, rt.started_ms, out_ms, now, &screen) {
                    if let Some(text) = rt.pending_input.take() {
                        rt.submit_check = Some(SubmitCheck { at: now + (typing_ms(&text, rt.provider) + submit_delay_ms(&text)) as i64, probe: submit_probe(&text), tries: 0 });
                        rt.ways.typed(&rt.id, &text, now);
                        deliveries.push((h.clone(), text, rt.provider));
                    }
                    if matches!(rt.view.notice.as_deref(), Some(DIALOG_NOTICE) | Some(NOT_STARTED_NOTICE)) {
                        rt.view.notice = None;
                    }
                } else if rt.provider == Provider::Claude && BROWSER_PROMPT.is_match(&screen) && now - out_ms > 800 {
                    escapes.push(h.clone());
                }
            }
        } else if exited && !rt.carry_queue {
            // Only a finished process drops queued text. (Between registering the runtime
            // and spawning, there is briefly no process yet — that must not lose the task.)
            // The journal says what it took along.
            rt.pending_input = None;
            rt.ways.dropped(&rt.id, now, "exit");
        }
        // a dialog of a process that is gone cannot be answered any more ("No, exit" was taken)
        if exited && rt.view.notice.as_deref() == Some(DIALOG_NOTICE) {
            rt.view.notice = None;
        }
        // --- the journal for CLIs that report no prompt: a turn that began after the typing
        // took what was typed, its end answered it (precise CLIs said so already)
        if !rt.provider_signals() {
            if let Some(t) = rt.view.turn_started_at.filter(|&t| rt.ways.typed_until(t)) {
                rt.ways.turn_started(&rt.id, None, t);
            }
            if let Some(t) = rt.view.turn_ended_at.filter(|&t| status != "working" && rt.ways.arrived_until(t)) {
                rt.ways.turn_ended(&rt.id, t);
            }
        }
        // --- what it has cost, once its turn is over (the status line comes a moment later)
        if let Some(usd) = rt.view.cost_usd.filter(|&c| status != "working" && c > 0.0 && rt.cost_logged != Some(c)) {
            rt.cost_logged = Some(usd);
            journal_rows.push(crate::journal::cost_row(&rt.id, usd, now));
        }
        // --- confirm that typed text was really submitted -----------------------------
        if let Some(chk) = rt.submit_check.clone() {
            let started = matches!(provider_state, Some((true, t)) if t >= chk.at - 2_000)
                || rt.view.turn_started_at.is_some_and(|t| t >= chk.at - 2_000)
                || status == "working";
            if !running || started || handle.is_none() {
                rt.submit_check = None;
            } else if now - chk.at >= SUBMIT_GRACE_MS {
                let h = handle.as_ref().expect("checked above");
                if !still_in_input(&h.screen_text(), &chk.probe) {
                    rt.submit_check = None;
                } else if chk.tries + 1 >= SUBMIT_MAX_TRIES {
                    rt.submit_check = None;
                    rt.view.notice = Some(NOT_SUBMITTED_NOTICE.into());
                } else {
                    enters.push(h.clone());
                    rt.submit_check = Some(SubmitCheck { at: now, tries: chk.tries + 1, ..chk });
                }
            }
        }
        rt.show_pending();
        let changed = std::mem::take(&mut rt.view_changed)
            || prev.status != rt.view.status
            || prev.attention != rt.view.attention
            || prev.dialog != rt.view.dialog
            || prev.model != rt.view.model
            || prev.provider_session_id != rt.view.provider_session_id
            || prev.transcript_path != rt.view.transcript_path
            || prev.running != rt.view.running
            || prev.context_percent != rt.view.context_percent
            || prev.auto_continue != rt.view.auto_continue
            || prev.auto_continue_at != rt.view.auto_continue_at
            || prev.auto_continue_note != rt.view.auto_continue_note
            || prev.login_url != rt.view.login_url
            || prev.pending_text != rt.view.pending_text
            || prev.inflight != rt.view.inflight
            || prev.current_activity != rt.view.current_activity
            || prev.interim != rt.view.interim
            || prev.last_message != rt.view.last_message
            || prev.turn_files != rt.view.turn_files
            || prev.notice != rt.view.notice
            || prev.turn_started_at != rt.view.turn_started_at
            || prev.automation != rt.view.automation
            || prev.git_branch != rt.view.git_branch
            || prev.git_changed != rt.view.git_changed
            || prev.error != rt.view.error
            || prev.cost_usd != rt.view.cost_usd
            || prev.helpers != rt.view.helpers
            || prev.helpers_done != rt.view.helpers_done
            || prev.compact != rt.view.compact
            || prev.context_percent.map(f64::round) != rt.view.context_percent.map(f64::round)
            || prev.todos != rt.view.todos;
        let active = out_ms > rt.last_db_touch;
        if changed || (active && now - rt.last_db_touch > 30_000) {
            rt.last_db_touch = now;
            let conn = db.0.lock();
            if running {
                let _ = store::set_session_status(&conn, &rt.id, status);
            }
            if prev.model != rt.view.model {
                let _ = store::set_session_field(&conn, &rt.id, "model", rt.view.model.as_deref());
            }
            if prev.provider_session_id != rt.view.provider_session_id && rt.kind == "agent" {
                let _ = store::set_session_field(&conn, &rt.id, "provider_session_id", rt.view.provider_session_id.as_deref());
            }
            if prev.transcript_path != rt.view.transcript_path {
                let _ = store::set_session_field(&conn, &rt.id, "transcript_path", rt.view.transcript_path.as_deref());
            }
        }
        if changed {
            to_emit.push(rt.view.clone());
        }
        for a in rt.new_activity.drain(..) {
            new_activity.push((rt.id.clone(), a));
        }
        journal_rows.append(&mut rt.ways.out);
    }
    drop(rts);
    let looped = began.elapsed().as_millis();
    store_journal(db, &mut journal_rows);
    // diagnosis (plan 0.6): with COCKPIT_TICK_LOG=<file> every tick writes how long it took
    if let Ok(p) = std::env::var("COCKPIT_TICK_LOG") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
            let _ = writeln!(f, "{} loop={} journal={} emits={}", now_ms(), looped, began.elapsed().as_millis() - looped, to_emit.len());
        }
    }
    // Never emit (or block on PTY writes) while holding the runtimes lock.
    for v in to_emit {
        let _ = app.emit("session-runtime", &v);
    }
    if !automation_saves.is_empty() {
        let conn = db.0.lock();
        let applied: Vec<_> = automation_saves.into_iter().filter(|a| crate::automation::save_progress(&conn, a).unwrap_or(false)).collect();
        drop(conn);
        for a in applied {
            let _ = app.emit("automation-changed", &a);
        }
    }
    if !new_activity.is_empty() {
        let conn = db.0.lock();
        for (id, a) in &new_activity {
            let _ = crate::activity::insert(&conn, id, a);
        }
        drop(conn);
        // (looks stay out of the live list: the trail reads them from the table)
        for (id, a) in new_activity.into_iter().filter(|(_, a)| a.kind != "look") {
            let _ = app.emit("session-activity", serde_json::json!({ "id": id, "activity": a }));
        }
    }
    for (id, message) in resume_requests {
        let _ = app.emit("session-auto-resume", serde_json::json!({ "id": id, "message": message }));
    }
    for (h, text, provider) in deliveries {
        std::thread::spawn(move || {
            let _ = deliver_input(&h, &text, provider);
        });
    }
    for job in supervise {
        crate::supervise(app.clone(), job);
    }
    for (h, d, n) in picks {
        std::thread::spawn(move || {
            let _ = crate::dialog::press(&h, &d, n);
        });
    }
    for h in escapes {
        let _ = h.write(b"\x1b");
    }
    for h in enters {
        let _ = h.write(b"\r");
    }
}

/// Write journal rows (in their order) and empty the list.
pub fn store_journal(db: &Db, rows: &mut Vec<crate::journal::Row>) {
    if rows.is_empty() {
        return;
    }
    let conn = db.0.lock();
    for r in rows.drain(..) {
        let _ = crate::journal::insert(&conn, &r);
    }
}

/// Before a restart, once the old process has ended: its last hooks are read (did it take what
/// was typed last?), then what is still on its way is handed over — the queued text, and in
/// front of it what was typed but did not arrive (typed again). See `Runtime::restore_queue`.
pub fn take_queue(rt: &mut Runtime, db: &Db) -> (Option<String>, crate::journal::Ways) {
    if rt.kind == "agent" && rt.provider == Provider::Claude && rt.hooks {
        poll_claude(rt, db);
    }
    let transcript = rt.view.transcript_path.clone();
    let again = rt.ways.restart(&rt.id, now_ms(), transcript.as_deref().map(Path::new));
    let queued = rt.pending_input.take();
    rt.carry_queue = false;
    rt.show_pending();
    let text = match (again, queued) {
        (Some(a), Some(q)) => Some(format!("{a}\n\n{q}")),
        (a, q) => a.or(q),
    };
    (text, std::mem::take(&mut rt.ways))
}

/// End a running goal or loop with a note (runtime, database and UI), e.g. when its supervisor
/// is not available. Does nothing if the user paused or changed it meanwhile.
pub fn pause_automation(app: &AppHandle, db: &Db, runtimes: &Runtimes, session_id: &str, automation_id: &str, note: &str) {
    let saved = {
        let mut rts = runtimes.lock();
        let Some(rt) = rts.get_mut(session_id) else { return };
        rt.supervising = false;
        let Some(mut a) = rt.automation.take().filter(|a| a.id == automation_id && a.state == "running") else { return };
        a.state = "paused".into();
        a.note = Some(note.to_string());
        rt.view.automation = Some(AutomationView::of(&a));
        (a, rt.view.clone())
    };
    let ok = crate::automation::save_progress(&db.0.lock(), &saved.0).unwrap_or(false);
    if ok {
        let _ = app.emit("automation-changed", &saved.0);
    }
    let _ = app.emit("session-runtime", &saved.1);
}

fn detection_ts(h: &Option<Arc<crate::pty::PtyHandle>>) -> Option<i64> {
    h.as_ref().and_then(|h| h.detection.lock().as_ref().map(|(_, t)| *t))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statusline_uses_model_id_instead_of_display_name() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("test", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        std::fs::write(dir.path().join("statusline.json"), r#"{"model":{"id":"claude-opus-test","display_name":"Opus Test"}}"#).unwrap();
        poll_claude(&mut rt, &db);
        assert_eq!(rt.view.model.as_deref(), Some("claude-opus-test"));
    }

    #[test]
    fn helpers_are_seen_and_do_not_change_the_sessions_own_state() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("s", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        let mut all = String::new();
        let mut feed = |rt: &mut Runtime, lines: &[&str]| {
            all.push_str(&(lines.join("\n") + "\n"));
            std::fs::write(dir.path().join("events.jsonl"), &all).unwrap();
            poll_claude(rt, &db);
        };
        feed(&mut rt, &[
            r#"{"hook_event_name":"UserPromptSubmit","prompt":"Go","ts":1}"#,
            r#"{"hook_event_name":"PreToolUse","tool_name":"TodoWrite","todos":{"done":1,"total":4},"ts":2}"#,
            r#"{"hook_event_name":"SubagentStart","agent_id":"h1","agent_type":"helper","ts":3}"#,
            r#"{"hook_event_name":"SubagentStart","agent_id":"h2","agent_type":"Explore","ts":4}"#,
            r#"{"hook_event_name":"PreToolUse","agent_id":"h1","agent_type":"helper","model":"claude-haiku-4-5","tool_name":"Bash","tool_input":{"command":"npm test"},"todos":{"done":0,"total":9},"ts":5}"#,
            r#"{"hook_event_name":"PostToolUse","agent_id":"h1","agent_type":"helper","tool_name":"Edit","tool_input":{"file_path":"C:/w/a.ts"},"ts":6}"#,
        ]);
        assert_eq!(rt.view.helpers.iter().map(|h| (h.kind.as_str(), h.model.as_deref())).collect::<Vec<_>>(), vec![("helper", Some("claude-haiku-4-5")), ("Explore", None)]);
        assert_eq!(rt.view.todos.as_ref().map(|t| t.total), Some(4), "the helper's list is not the session's");
        assert_eq!((rt.view.turn_files, rt.view.helpers[0].now.as_deref()), (1, Some("Editing a.ts")));
        // the session's turn is over while a helper goes on in the background: it stays over
        feed(&mut rt, &[
            r#"{"hook_event_name":"SubagentStop","agent_id":"h1","agent_type":"helper","ts":7}"#,
            r#"{"hook_event_name":"SubagentStop","agent_id":"side","agent_type":"","ts":8}"#,
            r#"{"hook_event_name":"Stop","last_assistant_message":"Done","ts":9}"#,
            r#"{"hook_event_name":"PreToolUse","agent_id":"h2","tool_name":"Read","tool_input":{"file_path":"C:/w/b.ts"},"ts":10}"#,
        ]);
        assert_eq!((rt.view.helpers.len(), rt.view.helpers_done), (1, 1));
        assert_eq!(rt.last_hook, Some((false, 9)));
        // the CLI sums up: known before it is done; the turn's state is untouched, the old fill is gone
        rt.view.context_percent = Some(92.0);
        feed(&mut rt, &[r#"{"hook_event_name":"PreToolUse","tool_name":"Read","tool_input":{"file_path":"C:/w/plan.md"},"ts":11}"#, r#"{"hook_event_name":"PreCompact","trigger":"auto","ts":12}"#]);
        assert_eq!(rt.new_activity.iter().rev().find(|a| a.kind == "look").and_then(|a| a.file.as_deref()), Some("C:/w/plan.md"));
        let c = rt.view.compact.clone().unwrap();
        assert_eq!((c.at, c.trigger.as_str(), c.done, c.times, rt.view.context_percent), (12, "auto", None, 1, Some(92.0)));
        feed(&mut rt, &[r#"{"hook_event_name":"PostCompact","trigger":"auto","compact_summary":"What is left","ts":13}"#, r#"{"hook_event_name":"Stop","last_assistant_message":"Done","ts":14}"#]);
        let c = rt.view.compact.clone().unwrap();
        assert_eq!((c.done, c.summary.as_deref(), rt.view.context_percent), (Some(13), Some("What is left"), None));
        assert!(rt.new_activity.iter().any(|a| a.kind == "compact"));
        assert_eq!(rt.view.current_activity, None);
        feed(&mut rt, &[r#"{"hook_event_name":"SessionStart","ts":11}"#]);
        assert!(rt.view.helpers.is_empty());
    }

    #[test]
    fn claude_hooks_feed_the_live_activity_view() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("s", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        let transcript = dir.path().join("t.jsonl");
        std::fs::write(&transcript, r#"{"type":"assistant","message":{"content":[{"type":"text","text":"All 12 tests pass now."}]}}"#).unwrap();
        let tp = transcript.to_string_lossy().replace('\\', "/");
        let lines = [
            r#"{"hook_event_name":"UserPromptSubmit","prompt":"Fix the failing test","ts":1}"#.to_string(),
            r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"npm test"},"ts":2}"#.to_string(),
            r#"{"hook_event_name":"PostToolUse","tool_name":"Edit","tool_input":{"file_path":"C:/w/src/a.ts"},"ts":3}"#.to_string(),
        ];
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n").unwrap();
        poll_claude(&mut rt, &db);
        assert_eq!(rt.view.last_prompt.as_deref(), Some("Fix the failing test"));
        assert_eq!(rt.view.current_activity.as_deref(), Some("Editing a.ts"));
        assert_eq!(rt.view.turn_files, 1);
        let stop = format!(r#"{{"hook_event_name":"Stop","transcript_path":"{tp}","ts":4}}"#);
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n" + &stop + "\n").unwrap();
        poll_claude(&mut rt, &db);
        assert_eq!(rt.view.current_activity, None);
        assert_eq!(rt.view.last_message.as_deref(), Some("All 12 tests pass now."));
        let kinds: Vec<&str> = rt.new_activity.iter().map(|a| a.kind.as_str()).collect();
        assert_eq!(kinds, vec!["prompt", "tool", "file", "done"]);
        // Idle reminder is not a "needs you" notice; a permission request is.
        claude_activity(&mut rt, &serde_json::json!({"message": "Claude is waiting for your input", "notification_type": "idle_prompt"}), "Notification", 5);
        assert_eq!(rt.view.notice, None);
        claude_activity(&mut rt, &serde_json::json!({"message": "Claude needs your permission to use Bash"}), "Notification", 6);
        assert_eq!(rt.view.notice.as_deref(), Some("Claude needs your permission to use Bash"));
        // Approved: the tool ran, the request is gone.
        claude_activity(&mut rt, &serde_json::json!({"tool_name": "Bash", "tool_input": {"command": "npm test"}}), "PostToolUse", 7);
        assert_eq!(rt.view.notice, None);
        // Pasted prompts are shown without the CLI's paste markers.
        claude_activity(&mut rt, &serde_json::json!({"prompt": "<pasted_content id=\"a1\">GOAL: ship it</pasted_content>"}), "UserPromptSubmit", 8);
        assert_eq!(rt.view.last_prompt.as_deref(), Some("GOAL: ship it"));
        // A long answer (an operator building a big board) stays whole in the live view; the
        // timeline keeps an excerpt.
        let long = format!("Ich baue das Board.\n```cockpit-actions\n[{}]\n```", "{\"op\":\"add\"},".repeat(900));
        claude_activity(&mut rt, &serde_json::json!({ "last_assistant_message": long }), "Stop", 9);
        assert_eq!(rt.view.last_message.as_deref(), Some(long.as_str()));
        assert!(rt.new_activity.last().unwrap().text.chars().count() <= crate::activity::ANSWER_CHARS + 2);
    }

    #[test]
    fn limit_messages_become_full_quota_windows() {
        use chrono::TimeZone;
        let now = chrono::Local.with_ymd_and_hms(2026, 9, 28, 9, 30, 0).unwrap();
        let w = limit_window("You've hit your limit · resets 12pm (Europe/Berlin)", now).unwrap();
        assert_eq!((w.name.as_str(), w.used_percent, w.window_minutes), ("five_hour", 100.0, Some(300)));
        assert_eq!(w.resets_at, Some(chrono::Local.with_ymd_and_hms(2026, 9, 28, 12, 0, 0).unwrap().timestamp()));
        assert_eq!(limit_window("Weekly limit reached · resets Oct 2, 11am", now).unwrap().name, "seven_day");
        assert!(limit_window("Usage limit reached", now).is_none(), "no reset time, no guess");
    }

    #[test]
    fn heuristic_turns_start_on_input_and_end_after_quiet_output() {
        let dir = tempfile::tempdir().unwrap();
        let rt = Runtime::new("c", Provider::Custom, "agent", None, None, "/w", dir.path().into(), false, None, None);
        let mut v = rt.view.clone();
        heuristic_turns(&mut v, 10_000, 9_000, 10_500);
        assert_eq!((v.turn_started_at, v.turn_ended_at), (Some(10_000), None));
        heuristic_turns(&mut v, 10_000, 10_200, 11_000); // answered, not quiet yet
        assert_eq!(v.turn_ended_at, None);
        heuristic_turns(&mut v, 10_000, 10_200, 12_800);
        assert_eq!(v.turn_ended_at, Some(10_200));
        heuristic_turns(&mut v, 10_000, 10_200, 20_000); // nothing new: stays ended
        assert_eq!((v.turn_started_at, v.turn_ended_at), (Some(10_000), Some(10_200)));
        heuristic_turns(&mut v, 30_000, 10_200, 30_100); // next input
        assert_eq!((v.turn_started_at, v.turn_ended_at), (Some(30_000), None));
    }

    #[test]
    fn reset_resolution_prefers_cli_then_quota_then_retry() {
        let now = 1_000_000_000;
        assert_eq!(resolve_reset(Some(now + 3_600_000), Some(now + 60_000), now, 15).0, now + 3_600_000 + 90_000);
        assert_eq!(resolve_reset(None, Some(now + 60_000), now, 15).0, now + 60_000 + 90_000);
        assert_eq!(resolve_reset(Some(now - 3_600_000), None, now, 15).0, now + 15 * 60_000, "stale printed time is ignored");
        assert_eq!(resolve_reset(None, Some(now - 1), now, 0).0, now + 60_000, "retry is clamped to >= 1 min");
    }

    #[test]
    fn input_waits_for_quiet_output_and_no_dialogs() {
        let now = 100_000;
        let ok = |p, hooks, started, out: i64, screen: &str| ready_for_input(p, hooks, started, 90_000, out, now, screen);
        assert!(ok(Provider::Codex, false, false, 97_000, "› Ask Codex to do anything"));
        assert!(ok(Provider::Codex, false, false, 97_000, "› fix it\n  100% context left · ? for shortcuts"));
        assert!(!ok(Provider::Codex, false, false, 97_000, "Installing daemon from CLI version 0.157.1 ..."), "silent startup is not ready");
        assert!(ok(Provider::Claude, false, false, 97_000, ">\n  ? for shortcuts"), "Claude without hooks: footer");
        assert!(!ok(Provider::Codex, false, false, 99_500, "› Ask Codex to do anything"), "output still streaming");
        assert!(!ok(Provider::Codex, false, false, 0, ""), "nothing rendered yet");
        assert!(!ok(Provider::Codex, false, false, 97_000, "  \n "), "blank screen");
        assert!(!ok(Provider::Claude, true, false, 97_000, "> "), "Claude: wait for SessionStart hook");
        assert!(ok(Provider::Claude, true, true, 97_000, "> Try \"fix lint errors\""));
        assert!(!ok(Provider::Claude, true, true, 97_000, "Do you trust the files in this folder?\r\n❯ 1. Yes, proceed"));
        assert!(!ok(Provider::Codex, false, false, 97_000, "Do you trust the contents of this directory?"));
        assert!(!ok(Provider::Codex, false, false, 97_000, "> 1. Sign in with ChatGPT\n  2. Sign in with Device Code"));
        // Enter on Codex's update prompt would run `npm install -g`: never type into it.
        assert!(!ok(Provider::Codex, false, false, 97_000, "› Ask Codex to do anything\n  Update available · 0.157.1 → 0.159.2\n› 1. Update now (runs `npm install -g @openai/codex`)\n  2. Skip"));
    }

    #[test]
    fn typed_text_is_found_in_the_input_box_only() {
        let probe = submit_probe("  Review src/server.js for bugs and missing input validation.
Then run npm test.");
        assert_eq!(probe, "review src/server.js for bugs an");
        let codex = "header

› Review src/server.js for bugs and missing input
  validation. Then run npm test.

  gpt-6 medium · C:/demo";
        assert!(still_in_input(codex, &probe), "wrapped text in the composer");
        assert!(!still_in_input("› Ask Codex to do anything", &probe));
        assert!(!still_in_input("anything", "ok"), "too short to be sure");
        assert!(BROWSER_PROMPT.is_match("  ❯ No, keep browser tools off\n    Yes, use my browser"));
        assert!(BROWSER_PROMPT.is_match(" Claude in Chrome extension detected\n   1. Yes, use my browser\n │ ❯ 2. No, keep browser tools off (recommended)"));
        // the phrase in an agent's output (a grep through this very file) is not the dialog: no Esc
        for out in [
            "⏺ Search(pattern: \"keep browser tools off\")\n  ⎿  src-tauri/src/monitor.rs:645: regex::Regex::new(r\"(?i)keep browser tools off\")",
            "  645→    once_cell::sync::Lazy::new(|| regex::Regex::new(\"No, keep browser tools off\"));",
            "The dialog offers „No, keep browser tools off“ as its default.",
        ] {
            assert!(!BROWSER_PROMPT.is_match(out), "{out}");
        }
        assert!(!ready_for_input(Provider::Codex, false, true, 0, 1, 10_000, "Claude in Chrome extension detected ❯ No, keep browser tools off · for shortcuts"));
        assert!(submit_delay_ms("hi") >= 450 && submit_delay_ms(&"x".repeat(50_000)) == 1_800);
        // Claude Code gets the message typed: line breaks as Alt+Enter, no paste markers
        let keys = claude_keys("Mach das.\r\nZweite\tZeile\u{7}");
        assert_eq!(keys.concat(), "Mach das.\x1b\rZweite  Zeile");
        assert_eq!(claude_keys("!wichtig")[0], " ");
        // composed text never opens Claude Code's menus; a typed slash command still runs
        assert_eq!(claude_keys("# Aufgabe\nBaue X")[0], " ", "no memory mode for a heading");
        assert_eq!(claude_keys("/src/main.ts wirft einen Fehler")[0], " ", "a path is no command");
        assert_eq!(claude_keys("/compact").concat(), "/compact");
        assert_eq!(claude_keys("/review bitte gründlich").concat(), "/review bitte gründlich");
        assert_eq!(claude_keys("Schau dir @src/main.ts").concat(), "Schau dir @src/main.ts ", "autocomplete closed before Enter");
        assert_eq!(claude_keys("Mail an a@b.de\nDanke").concat(), "Mail an a@b.de \x1b\rDanke");
        assert_eq!(claude_keys("Mail @ 9 Uhr").concat(), "Mail @ 9 Uhr");
        assert_eq!(typing_ms(&"x".repeat(130), Provider::Claude), 3 * TYPE_PAUSE_MS);
        assert_eq!(typing_ms("x", Provider::Codex), 0);
    }

    fn base() -> StatusInputs {
        StatusInputs { running: true, now: 100_000, started_ms: 90_000, ..Default::default() }
    }

    #[test]
    fn exit_states() {
        let mut i = base();
        i.exited = true;
        i.exit_code = Some(0);
        assert_eq!(compute_status(&i).0, "stopped");
        i.exit_code = Some(1);
        assert_eq!(compute_status(&i).0, "failed");
        i.stopped_by_user = true;
        assert_eq!(compute_status(&i).0, "stopped");
    }

    #[test]
    fn starting_then_idle() {
        let mut i = base();
        assert_eq!(compute_status(&i).0, "starting");
        i.last_output_ms = 95_000;
        i.provider_signals = true;
        assert_eq!(compute_status(&i).0, "idle");
    }

    #[test]
    fn a_cli_that_never_reported_its_session_does_not_look_ready() {
        // it hung at its start: no output, no hook, long past the start
        let mut i = StatusInputs { provider_signals: true, not_started: true, started_ms: 10_000, ..base() };
        assert_eq!(compute_status(&i).0, "starting");
        // a dialog on its screen: still starting
        i.last_output_ms = 20_000;
        assert_eq!(compute_status(&i).0, "starting");
        i.not_started = false;
        assert_eq!(compute_status(&i).0, "idle");
        // without hooks the screen is all there is
        let rt = Runtime::new("o", Provider::Claude, "agent", None, None, "/w", "/r".into(), false, None, None);
        assert!(!rt.not_started());
        let mut rt = Runtime::new("o", Provider::Claude, "agent", None, None, "/w", "/r".into(), true, None, None);
        assert!(rt.not_started());
        rt.queue("first".into());
        rt.queue("second".into());
        assert_eq!(rt.view.pending_text.as_deref(), Some("first\n\nsecond"));
        assert!(rt.view.pending_input);
        assert!(rt.view_changed, "the next tick tells the window, whoever queued it");
        assert_eq!(rt.view.inflight.len(), 2, "each message has its own way");
    }

    #[test]
    fn the_journal_follows_a_message_through_the_hooks() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("j", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        rt.queue("Mach ein Diagramm\n\n[📡 Cockpit 04.12. · board “Plan”\nAgents: none\n]".into());
        assert_eq!(rt.view.inflight[0].state, crate::journal::QUEUED);
        assert_eq!(rt.view.inflight[0].text, "Mach ein Diagramm");
        // the tick typed it, the CLI reports the prompt and then its answer
        let text = rt.pending_input.take().unwrap();
        let t = now_ms();
        rt.ways.typed("j", &text, t - 1000);
        let events = [
            serde_json::json!({ "hook_event_name": "UserPromptSubmit", "prompt": text, "ts": t }),
            serde_json::json!({ "hook_event_name": "Stop", "last_assistant_message": "Hier ist es.", "ts": t + 5 }),
        ];
        std::fs::write(dir.path().join("events.jsonl"), events.iter().map(|e| format!("{e}\n")).collect::<String>()).unwrap();
        poll_claude(&mut rt, &db);
        assert!(rt.ways.inflight.is_empty(), "answered: it leaves the live view");
        let steps: Vec<&str> = rt.ways.out.iter().map(|r| r.state).collect();
        assert_eq!(steps, vec!["queued", "typed", "arrived", "answered"]);
        assert_eq!(rt.ways.out[2].body["by"], "prompt");
    }

    #[test]
    fn the_diagnosis_names_the_last_hook_and_what_waits() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("d", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        let d = rt.diagnosis(None, 5, 10);
        assert_eq!((d.session_started, d.last_signal.as_deref(), d.signals, d.screen.len()), (Some(false), None, true, 0));
        rt.queue("Wie spät ist es?".into());
        let events = [
            serde_json::json!({ "hook_event_name": "SessionStart", "ts": 10 }),
            serde_json::json!({ "hook_event_name": "Notification", "message": "Claude needs your permission to use WebSearch", "ts": 20 }),
        ];
        std::fs::write(dir.path().join("events.jsonl"), events.iter().map(|e| format!("{e}
")).collect::<String>()).unwrap();
        poll_claude(&mut rt, &db);
        let d = rt.diagnosis(None, 30, 0);
        assert_eq!(d.session_started, Some(true));
        assert_eq!((d.last_signal.as_deref(), d.last_signal_at), (Some("Notification"), Some(20)));
        assert_eq!(d.notice.as_deref(), Some("Claude needs your permission to use WebSearch"));
        assert_eq!((d.pending_chars, d.inflight.len(), d.unsent), ("Wie spät ist es?".chars().count(), 1, false));
        // a Codex session names the activity it reported
        let mut cx = Runtime::new("c", Provider::Codex, "agent", None, None, "/w", dir.path().into(), false, None, None);
        apply_activity(&mut cx, crate::activity::Activity::new(40, "prompt", "hallo".to_string(), None::<String>));
        assert_eq!(cx.diagnosis(None, 41, 0).last_signal.as_deref(), Some("prompt"));
    }

    #[test]
    fn a_restart_hands_over_what_waits_and_types_again_what_did_not_arrive() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut old = Runtime::new("r", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        old.queue("erste".into());
        let typed = old.pending_input.take().unwrap();
        old.ways.typed("r", &typed, now_ms());
        old.queue("zweite".into());
        old.carry_queue = true;
        let (text, ways) = take_queue(&mut old, &db);
        assert_eq!(text.as_deref(), Some("erste\n\nzweite"), "what did not arrive goes first");
        assert!(!old.carry_queue && old.ways.inflight.is_empty());
        let mut new = Runtime::new("r", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        new.restore_queue(text, ways);
        assert_eq!(new.pending_input.as_deref(), Some("erste\n\nzweite"));
        assert_eq!(new.view.inflight.len(), 2);
        assert!(new.view.inflight.iter().all(|m| m.state == crate::journal::QUEUED));
        assert!(new.ways.out.iter().any(|r| r.body.get("again").is_some()), "the journal says it is typed again");
    }

    #[test]
    fn a_failed_turn_leaves_the_message_failed_not_answered() {
        let dir = tempfile::tempdir().unwrap();
        let mut rt = Runtime::new("f", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        rt.queue("Frage".into());
        let text = rt.pending_input.take().unwrap();
        let t = now_ms();
        rt.ways.typed("f", &text, t);
        apply_activity(&mut rt, crate::activity::Activity::new(t + 10, "prompt", "Frage", None));
        end_failed_turn(&mut rt, crate::failure::TurnError::new("rate limit reached", None, t + 20));
        assert!(rt.ways.inflight.is_empty());
        assert_eq!(rt.ways.out.last().map(|r| r.state), Some(crate::journal::FAILED));
    }

    #[test]
    fn hooks_that_never_report_do_not_keep_a_message_back_forever() {
        let ready = |since: i64, screen: &str| ready_for_input(Provider::Claude, true, false, 100_000 - since, 90_000, 100_000, screen);
        assert!(!ready(20_000, "> \n  ? for shortcuts"), "its session may still report");
        assert!(ready(31_000, "> \n  ? for shortcuts"), "the input box is there");
        assert!(!ready(31_000, "Do you trust the files in this folder?"), "a dialog is for the user");
        assert!(!ready(31_000, "\n"), "nothing on the screen");
    }

    #[test]
    fn provider_state_drives_status() {
        let mut i = base();
        i.last_output_ms = 99_000;
        i.provider_signals = true;
        i.provider_state = Some((true, 98_000));
        assert_eq!(compute_status(&i).0, "working");
        i.provider_state = Some((false, 98_000));
        assert_eq!(compute_status(&i).0, "waiting-for-input");
        // User approves a permission prompt and output resumes.
        i.last_input_ms = 98_500;
        i.last_output_ms = 99_500;
        assert_eq!(compute_status(&i).0, "working");
    }

    #[test]
    fn rate_limit_detection_is_cleared_by_new_input() {
        let mut i = base();
        i.last_output_ms = 99_000;
        i.last_input_ms = 97_000;
        i.detection = Some((Signal::RateLimited, 98_000));
        assert_eq!(compute_status(&i), ("rate-limited", Some("Usage limit reached".into())));
        i.last_input_ms = 99_500;
        assert_ne!(compute_status(&i).0, "rate-limited");
    }

    #[test]
    fn heuristic_fallback_without_provider_signals() {
        let mut i = base();
        i.last_input_ms = 97_000;
        i.last_output_ms = 99_000;
        assert_eq!(compute_status(&i).0, "working");
        i.last_output_ms = 97_100; // just the echo of typed input
        assert_eq!(compute_status(&i).0, "waiting-for-input");
    }

    #[test]
    fn find_rollout_matches_cwd_and_start_time() {
        let dir = tempfile::tempdir().unwrap();
        let day = dir.path().join("sessions").join(chrono::Local::now().format("%Y/%m/%d").to_string());
        std::fs::create_dir_all(&day).unwrap();
        let start = now_ms();
        let ts = chrono::Utc::now().to_rfc3339();
        let meta = |cwd: &str| format!(r#"{{"timestamp":"{ts}","type":"session_meta","payload":{{"id":"x","cwd":"{cwd}"}}}}"#);
        std::fs::write(day.join("rollout-a-other.jsonl"), meta("C:/other") + "\n").unwrap();
        std::fs::write(day.join("rollout-b-mine.jsonl"), meta("C:/Work/App") + "\n").unwrap();
        let found = find_rollout(dir.path(), r"c:\work\app", start, None, &[]).unwrap();
        assert!(found.ends_with("rollout-b-mine.jsonl"));
        assert!(find_rollout(dir.path(), r"c:\work\app", start, None, &[found.clone()]).is_none(), "claimed files skipped");
        let by_id = find_rollout(dir.path(), "C:/zzz", start, Some("a-other"), &[]).unwrap();
        assert!(by_id.ends_with("rollout-a-other.jsonl"));
    }

    #[test]
    fn failed_turn_is_an_error_not_a_finished_turn() {
        let mut i = base();
        i.last_output_ms = 99_000;
        i.provider_signals = true;
        i.provider_state = Some((false, 98_000));
        i.turn_error = Some("model".into());
        assert_eq!(compute_status(&i), ("error", Some("Model not available".into())));
        i.turn_error = Some("limit".into());
        assert_eq!(compute_status(&i).0, "rate-limited", "a limit keeps its own recovery (auto-continue, failover)");
        i.turn_error = None;
        assert_eq!(compute_status(&i).0, "waiting-for-input");
        // the screen alone decides only without provider turn signals
        let mut s = base();
        s.last_input_ms = 95_000;
        s.last_output_ms = 97_000;
        s.detection = Some((Signal::TurnFailed, 96_000));
        assert_eq!(compute_status(&s).0, "error");
        s.provider_state = Some((false, 96_500));
        assert_ne!(compute_status(&s).0, "error", "with hooks / rollout the provider reports the error");
        s.provider_state = None;
        s.last_input_ms = 98_000;
        assert_ne!(compute_status(&s).0, "error", "typed again: the old error is over");
    }

    #[test]
    fn codex_rollout_error_fails_the_turn_until_the_next_one_starts() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("x", Provider::Codex, "agent", None, None, "/w", dir.path().into(), false, None, None);
        let log = dir.path().join("rollout.jsonl");
        // real lines from a Codex 0.16x rollout (trimmed)
        let started = r#"{"timestamp":"2026-10-06T08:10:48.043Z","type":"event_msg","payload":{"type":"task_started","turn_id":"t1"}}"#;
        let failed = r#"{"timestamp":"2026-10-06T08:10:49.547Z","ordinal":8,"type":"event_msg","payload":{"type":"task_complete","turn_id":"t1","last_agent_message":null,"error":{"message":"{\"type\":\"error\",\"status\":400,\"error\":{\"type\":\"invalid_request_error\",\"message\":\"The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.\"}}","codex_error_info":"other"},"duration_ms":1651}}"#;
        std::fs::write(&log, format!("{started}\n{failed}\n")).unwrap();
        rt.rollout = Some(log.clone());
        poll_codex(&mut rt, &db, &[]);
        let e = rt.turn_error.clone().expect("failed turn");
        assert_eq!(e.kind, "model");
        assert!(e.message.contains("gpt-6.1-sol"));
        assert_eq!(rt.rollout_last.map(|x| x.0), Some(false));
        assert!(rt.view.turn_ended_at.is_some() && rt.view.current_activity.is_none());
        assert_eq!(rt.new_activity.last().map(|a| a.kind.as_str()), Some("error"));
        assert!(!rt.new_activity.iter().any(|a| a.kind == "done"), "no 'done' for a failed turn");
        let mut i = base();
        i.provider_signals = true;
        i.provider_state = rt.rollout_last;
        i.turn_error = rt.turn_error.as_ref().map(|e| e.kind.clone());
        assert_eq!(compute_status(&i).0, "error");
        // the user (or the operator) sends a new prompt: a new turn starts, the error is over
        std::fs::write(&log, format!("{started}\n{failed}\n{}\n", started.replace("t1", "t2").replace("48.043", "59.000"))).unwrap();
        poll_codex(&mut rt, &db, &[]);
        assert!(rt.turn_error.is_none());
    }

    #[test]
    fn claude_stop_failure_hook_fails_the_turn() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("c", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        let lines = [
            r#"{"hook_event_name":"UserPromptSubmit","prompt":"Fix it","ts":1}"#,
            r#"{"hook_event_name":"StopFailure","error":"overloaded","last_assistant_message":"API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment.","ts":2}"#,
        ];
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n").unwrap();
        poll_claude(&mut rt, &db);
        assert_eq!(rt.last_hook, Some((false, 2)));
        assert_eq!(rt.turn_error.as_ref().map(|e| e.kind.as_str()), Some("server"));
        assert_eq!(rt.view.turn_ended_at, Some(2));
        assert_eq!(rt.view.last_message, None, "the error is not an answer");
        let next = r#"{"hook_event_name":"UserPromptSubmit","prompt":"try again","ts":3}"#;
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n" + next + "\n").unwrap();
        poll_claude(&mut rt, &db);
        assert!(rt.turn_error.is_none());
        assert!(rt.stop_failure, "a StopFailure seen proves the CLI reports failed turns");
    }

    #[test]
    fn copilot_event_log_drives_turns_answers_and_failures() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("copilot-home");
        let sess = home.join("session-state").join("5f2c-sess");
        std::fs::create_dir_all(&sess).unwrap();
        let mut rt = Runtime::new("cp", Provider::Copilot, "agent", None, Some(home.to_string_lossy().into_owned()), "C:/Work/App", dir.path().into(), false, None, None);
        assert!(!rt.provider_signals(), "screen heuristics until the log is found");
        let ts = chrono::Utc::now().to_rfc3339();
        let lines = [
            format!(r#"{{"type":"session.start","data":{{"context":{{"cwd":"C:/Work/App"}}}},"timestamp":"{ts}"}}"#),
            r#"{"type":"user.message","data":{"content":"Fix the failing test"},"timestamp":"2026-10-10T08:00:00.000Z"}"#.into(),
            r#"{"type":"assistant.turn_start","data":{},"timestamp":"2026-10-10T08:00:01.000Z"}"#.into(),
            r#"{"type":"assistant.message","data":{"content":"Ich starte die Tests.","toolRequests":[{"name":"bash"}]},"timestamp":"2026-10-10T08:00:02.000Z"}"#.into(),
            r#"{"type":"tool.execution_start","data":{"toolName":"bash","arguments":{"command":"npm test"}},"timestamp":"2026-10-10T08:00:03.000Z"}"#.into(),
            r#"{"type":"assistant.turn_end","data":{},"timestamp":"2026-10-10T08:00:04.000Z"}"#.into(),
        ];
        let log = sess.join("events.jsonl");
        std::fs::write(&log, lines.join("\n") + "\n").unwrap();
        poll_copilot(&mut rt, &[]);
        assert!(rt.provider_signals());
        assert_eq!(rt.view.provider_session_id.as_deref(), Some("5f2c-sess"));
        assert_eq!(rt.rollout_last.map(|x| x.0), Some(true), "a turn_end after a tool call is not the end");
        assert_eq!(rt.view.current_activity.as_deref(), Some("Running npm test"));
        assert_eq!(rt.view.interim.as_deref(), Some("Ich starte die Tests."));
        let more = [
            r#"{"type":"assistant.turn_start","data":{},"timestamp":"2026-10-10T08:00:05.000Z"}"#,
            r#"{"type":"session.usage_info","data":{"tokenLimit":100000,"currentTokens":20000,"messagesLength":5}}"#,
            r#"{"type":"assistant.message","data":{"content":"Alle 12 Tests grün.","toolRequests":[]},"timestamp":"2026-10-10T08:00:06.000Z"}"#,
            r#"{"type":"assistant.turn_end","data":{},"timestamp":"2026-10-10T08:00:07.000Z"}"#,
            r#"{"type":"session.idle","data":{},"timestamp":"2026-10-10T08:00:07.100Z"}"#,
        ];
        std::fs::write(&log, lines.join("\n") + "\n" + &more.join("\n") + "\n").unwrap();
        poll_copilot(&mut rt, &[]);
        assert_eq!(rt.rollout_last.map(|x| x.0), Some(false));
        assert_eq!(rt.view.last_message.as_deref(), Some("Alle 12 Tests grün."));
        assert_eq!(rt.view.context_percent, Some(20.0));
        assert_eq!(rt.new_activity.iter().filter(|a| a.kind == "done").count(), 1, "turn_end + idle: one done");
        // the free allowance is used up: a limit, not a finished turn (failover can move the work)
        let limit = r#"{"type":"session.error","data":{"errorType":"rate_limit","message":"You've reached your rate limit","statusCode":429},"timestamp":"2026-10-10T08:01:00.000Z"}"#;
        std::fs::write(&log, lines.join("\n") + "\n" + &more.join("\n") + "\n" + limit + "\n").unwrap();
        poll_copilot(&mut rt, &[]);
        assert_eq!(rt.turn_error.as_ref().map(|e| e.kind.as_str()), Some("limit"));
        let i = StatusInputs { provider_signals: true, provider_state: rt.rollout_last, turn_error: rt.turn_error.as_ref().map(|e| e.kind.clone()), last_output_ms: 99_000, ..base() };
        assert_eq!(compute_status(&i).0, "rate-limited");
    }

    #[test]
    fn free_tier_clis_take_input_once_output_settles_without_a_dialog() {
        let ok = |p, screen: &str| ready_for_input(p, false, false, 90_000, 97_000, 100_000, screen);
        assert!(ok(Provider::Copilot, "> \n  Enter @ to mention files"));
        assert!(ok(Provider::Antigravity, "> "));
        assert!(!ok(Provider::Copilot, "Do you trust the files in this folder?\n❯ 1. Yes"));
        assert!(!ok(Provider::Antigravity, "Do you trust the contents of this project?\n  Yes, I trust this folder"));
        assert!(!ok(Provider::Antigravity, "Welcome to Antigravity\n  1. Sign in with Google\n  2. Use a Google Cloud project"));
    }

    #[test]
    fn claude_without_stop_failure_hook_reads_the_failed_turn_off_the_screen() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::new(crate::db::open_in_memory().unwrap());
        let mut rt = Runtime::new("o", Provider::Claude, "agent", None, None, "/w", dir.path().into(), true, None, None);
        // an older CLI: the API error ends the turn without a hook; only the idle notice follows
        let lines = [
            r#"{"hook_event_name":"UserPromptSubmit","prompt":"Fix it","ts":95000}"#,
            r#"{"hook_event_name":"PreToolUse","tool_name":"Bash","ts":96000}"#,
            r#"{"hook_event_name":"Notification","notification_type":"idle_prompt","ts":99000}"#,
        ];
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n").unwrap();
        poll_claude(&mut rt, &db);
        let inputs = |rt: &Runtime| StatusInputs {
            provider_signals: true,
            provider_state: rt.last_hook,
            last_input_ms: 94_000,
            last_output_ms: 97_000,
            detection: Some((Signal::TurnFailed, 97_000)),
            screen_failure_after: rt.screen_failure_after(),
            ..base()
        };
        assert_eq!(compute_status(&inputs(&rt)).0, "error", "the failed turn must not look finished");
        // a newer CLI with StopFailure registered reports the error itself: the screen does not count
        rt.stop_failure = true;
        assert_eq!(compute_status(&inputs(&rt)).0, "waiting-for-input");
        // an "API Error" line in a tool's output, and the turn went on: no failure
        rt.stop_failure = false;
        let more = r#"{"hook_event_name":"PostToolUse","tool_name":"Bash","ts":98000}"#;
        std::fs::write(dir.path().join("events.jsonl"), lines.join("\n") + "\n" + more + "\n").unwrap();
        poll_claude(&mut rt, &db);
        assert_ne!(compute_status(&inputs(&rt)).0, "error");
    }
}
