//! Local event sink for Claude Code hooks and statusLine.
//!
//! The cockpit launches Claude with `--settings <run>/settings.json`, which registers
//! documented hooks and a statusLine command pointing back at this executable:
//!
//! ```text
//! RobsAICockpit.exe sink hook <run-dir>        (stdin: hook JSON)
//! RobsAICockpit.exe sink statusline <run-dir>  (stdin: statusLine JSON, stdout: status text)
//! ```
//!
//! Privacy: only a fixed allow-list of fields is persisted. Prompt text, tool inputs and
//! tool outputs are dropped. Nothing leaves the machine.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde_json::{json, Map, Value};

pub const HOOK_EVENTS: &[&str] = &[
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Notification",
    "Stop",
    // fires instead of Stop when an API error ended the turn (failure.rs)
    "StopFailure",
    "SessionEnd",
    // instead of PostToolUse when the tool failed
    "PostToolUseFailure",
    // helpers (subagents) at work for the session: who, since when (plan AB.5)
    "SubagentStart",
    "SubagentStop",
    // the CLI is about to sum the conversation up, and has done so (plan 4.6)
    "PreCompact",
    "PostCompact",
];

/// Events only registered for CLIs known to be new enough (`supports_stop_failure`).
const NEWER_EVENTS: &[&str] = &["StopFailure", "PostToolUseFailure", "SubagentStart", "SubagentStop", "PreCompact", "PostCompact"];

/// The environment variable that carries a session's hook token (HTTP hooks, `mcp.rs` `/hook`):
/// Claude Code puts it into the header itself (`allowedEnvVars`), so it is in no file.
pub const HOOK_TOKEN_ENV: &str = "COCKPIT_HOOK_TOKEN";

/// Asked for the approval itself, before the dialog shows (HTTP hooks only, plan 0.6): the
/// cockpit only watches, its empty answer leaves the dialog to the user.
pub const PERMISSION_EVENT: &str = "PermissionRequest";

/// Hook bus (plan 0.6): HTTP hooks for CLIs at least as new as the first one known to accept
/// `StopFailure` (2.1.295) – HTTP hooks are older than that, so this is the safe side; older or
/// unknown versions keep the command hooks.
pub fn supports_http_hooks(version: Option<&str>) -> bool {
    supports_stop_failure(version)
}

/// Claude Code versions known to accept the `StopFailure` hook (older ones may reject an unknown
/// hook name in the settings). Without it a failed turn sends no hook at all; the monitor then
/// counts the error line on screen for that run (`Runtime::stop_failure`,
/// `StatusInputs::screen_failure_after`).
pub fn supports_stop_failure(version: Option<&str>) -> bool {
    let Some(v) = version else { return false };
    let nums: Vec<u64> = v
        .split(|c: char| !c.is_ascii_digit() && c != '.')
        .find(|t| t.contains('.'))
        .unwrap_or("")
        .split('.')
        .filter_map(|n| n.parse().ok())
        .collect();
    nums.len() >= 3 && (nums[0], nums[1], nums[2]) >= (2, 1, 295)
}

/// What a session the cockpit starts does with messages from other Claude sessions on this
/// machine (Claude Code's cross-session messaging, setting `crossSessionInbound`). "refuse" unless
/// the owner chose otherwise (setting "claudeCrossSession"): an incoming message can open a
/// confirmation dialog in a terminal nobody is looking at, and the session would seem to hang.
pub fn cross_session_inbound(setting: Option<&str>) -> &'static str {
    match setting.map(str::trim) {
        Some("accept") => "accept",
        Some("hold") => "hold",
        _ => "refuse",
    }
}

/// Tools a session may use without a permission prompt (merged into `--settings`): the cockpit's
/// own tools when the session has them, WebSearch and WebFetch each when the owner allowed it for
/// the session. `None` = nothing extra, the CLI asks as usual.
pub fn session_permissions(cockpit_tools: bool, web_search: bool, web_fetch: bool) -> Option<Value> {
    let mut allow: Vec<&str> = Vec::new();
    if cockpit_tools {
        allow.push("mcp__cockpit");
    }
    if web_search {
        allow.push("WebSearch");
    }
    if web_fetch {
        allow.push("WebFetch");
    }
    (!allow.is_empty()).then(|| json!({ "allow": allow }))
}

/// Settings JSON passed to `claude --settings`. Settings sources are merged by Claude Code,
/// so the user's own hooks keep working; our statusLine takes precedence for this session.
/// `http`: the hook bus address (`mcp.rs` `/hook`) – then every event goes there as an HTTP hook
/// (no process per event, the monitor learns of it at once), plus `PermissionRequest`; without
/// it the command hooks of before.
pub fn claude_session_settings(exe: &Path, run_dir: &Path, statusline: bool, details: bool, stop_failure: bool, http: Option<&str>) -> Value {
    // Forward slashes survive both cmd.exe and Git Bash quoting on Windows.
    let q = |p: &Path| format!("\"{}\"", p.to_string_lossy().replace('\\', "/"));
    let hook_cmd = format!("{} sink hook {}{}", q(exe), q(run_dir), if details { " --details" } else { "" });
    let handler = match http {
        // a failing endpoint must not hold the CLI up: short timeout, and a failed HTTP hook never blocks
        Some(url) => json!({ "type": "http", "url": url, "headers": { "Authorization": format!("Bearer ${HOOK_TOKEN_ENV}") }, "allowedEnvVars": [HOOK_TOKEN_ENV], "timeout": 5 }),
        None => json!({ "type": "command", "command": hook_cmd, "timeout": 10 }),
    };
    let mut hooks = Map::new();
    let extra = http.map(|_| PERMISSION_EVENT);
    // Claude Code runs SessionStart only as a command hook (seen with 2.1.336: never over HTTP) –
    // without it the cockpit took a running session for one that never started.
    let command = json!({ "type": "command", "command": hook_cmd, "timeout": 10 });
    for ev in HOOK_EVENTS.iter().copied().filter(|e| stop_failure || !NEWER_EVENTS.contains(e)).chain(extra) {
        let h = if ev == "SessionStart" { &command } else { &handler };
        hooks.insert(ev.to_string(), json!([{ "hooks": [h.clone()] }]));
    }
    let mut v = json!({ "hooks": hooks });
    if statusline {
        v["statusLine"] = json!({
            "type": "command",
            "command": format!("{} sink statusline {}", q(exe), q(run_dir)),
            "padding": 0
        });
    }
    v
}

fn pick(src: &Value, keys: &[&str]) -> Map<String, Value> {
    let mut m = Map::new();
    for k in keys {
        if let Some(v) = src.get(*k) {
            m.insert((*k).to_string(), v.clone());
        }
    }
    m
}

fn cut(s: &str, n: usize) -> Value {
    Value::String(s.chars().take(n).collect())
}

/// Reduce a hook payload to the fields the cockpit shows. Without `details` only event names
/// and ids are kept; with it also file paths, short command/prompt excerpts and the last
/// answer (still local only — used for the activity view and notifications).
pub fn sanitize_hook(v: &Value, details: bool) -> Value {
    let mut m = pick(v, &["hook_event_name", "session_id", "transcript_path", "tool_name", "notification_type", "source", "reason", "agent_id", "agent_type", "trigger"]);
    // the model at work – inside a helper: the helper's own (a string there; other events carry none)
    if let Some(s) = v.get("model").and_then(|x| x.as_str()) {
        m.insert("model".into(), cut(s, 80));
    }
    if let Some(msg) = v.get("message").and_then(|m| m.as_str()) {
        // Notification messages are short system strings ("Claude needs your permission…").
        m.insert("message".into(), cut(msg, 160));
    }
    // StopFailure: the API error's type ("rate_limit", "model_not_found" …) and a short detail.
    if let Some(e) = v.get("error").and_then(|x| x.as_str()) {
        m.insert("error".into(), cut(e, 60));
    }
    match v.get("error_details") {
        Some(Value::String(s)) => {
            m.insert("error_details".into(), cut(s, 300));
        }
        Some(d) if !d.is_null() => {
            m.insert("error_details".into(), cut(&d.to_string(), 300));
        }
        _ => {}
    }
    // a task list (TodoWrite): how far it is, for the agent card (plan 2.1) – the words only with details
    if let Some(list) = v.pointer("/tool_input/todos").and_then(|x| x.as_array()) {
        let done = list.iter().filter(|t| t.get("status").and_then(|s| s.as_str()) == Some("completed")).count();
        let mut t = json!({ "done": done, "total": list.len() });
        if details {
            let now = list.iter().find(|t| t.get("status").and_then(|s| s.as_str()) == Some("in_progress"));
            if let Some(w) = now.and_then(|t| t.get("activeForm").or_else(|| t.get("content"))).and_then(|s| s.as_str()) {
                t["now"] = json!(cut(w, 120));
            }
        }
        m.insert("todos".into(), t);
    }
    if details {
        if let Some(input) = v.get("tool_input") {
            let mut t = Map::new();
            for k in ["file_path", "notebook_path", "path", "url"] {
                if let Some(s) = input.get(k).and_then(|x| x.as_str()) {
                    t.insert(k.into(), cut(s, 400));
                }
            }
            for (k, n) in [("command", 200), ("description", 120), ("pattern", 120), ("query", 120)] {
                if let Some(s) = input.get(k).and_then(|x| x.as_str()) {
                    t.insert(k.into(), cut(s, n));
                }
            }
            m.insert("tool_input".into(), Value::Object(t));
        }
        if let Some(p) = v.get("prompt").and_then(|x| x.as_str()) {
            m.insert("prompt".into(), cut(p, 300));
        }
        // PostCompact: what is left of the conversation, in the CLI's own words
        if let Some(p) = v.get("compact_summary").and_then(|x| x.as_str()) {
            m.insert("compact_summary".into(), cut(p, 8000));
        }
        if let Some(p) = v.get("last_assistant_message").and_then(|x| x.as_str()) {
            // Long enough for an operator's action block (a whole plan for the board).
            m.insert("last_assistant_message".into(), cut(p, 24_000));
        }
    }
    m.insert("ts".into(), json!(chrono::Utc::now().timestamp_millis()));
    Value::Object(m)
}

/// Reduce a statusLine payload to what the cockpit needs.
pub fn sanitize_statusline(v: &Value) -> Value {
    let mut m = pick(v, &["session_id", "transcript_path", "version", "rate_limits", "context_window"]);
    if let Some(model) = v.get("model") {
        m.insert("model".into(), pick(model, &["id", "display_name"]).into());
    }
    if let Some(cost) = v.get("cost") {
        m.insert("cost".into(), pick(cost, &["total_cost_usd", "total_duration_ms", "total_api_duration_ms"]).into());
    }
    m.insert("ts".into(), json!(chrono::Utc::now().timestamp_millis()));
    Value::Object(m)
}

pub fn statusline_text(v: &Value) -> String {
    let model = v.pointer("/model/display_name").and_then(|x| x.as_str()).unwrap_or("");
    let mut parts = vec![format!("◆ cockpit {model}").trim().to_string()];
    let pct = |p: &str| v.pointer(p).and_then(|x| x.as_f64());
    if let Some(p) = pct("/rate_limits/five_hour/used_percentage") {
        parts.push(format!("5h {p:.0}%"));
    }
    if let Some(p) = pct("/rate_limits/seven_day/used_percentage") {
        parts.push(format!("7d {p:.0}%"));
    }
    if let Some(p) = pct("/context_window/used_percentage") {
        parts.push(format!("ctx {p:.0}%"));
    }
    parts.join(" · ")
}

fn read_stdin() -> Value {
    let mut s = String::new();
    let _ = std::io::stdin().read_to_string(&mut s);
    serde_json::from_str(&s).unwrap_or(Value::Null)
}

fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, data)?;
    std::fs::rename(&tmp, path)
}

/// Entry point for `ai-cockpit sink ...`. Returns the process exit code.
/// Never fails loudly: a broken sink must not disturb the Claude session.
pub fn run(args: &[String]) -> i32 {
    let kind = args.first().map(String::as_str).unwrap_or("");
    let Some(dir) = args.get(1).map(PathBuf::from) else { return 0 };
    // Only ever write inside the cockpit's own run directory.
    if !crate::paths::is_within(&dir, &crate::paths::run_root()) {
        return 0;
    }
    let _ = std::fs::create_dir_all(&dir);
    let input = read_stdin();
    match kind {
        "hook" => {
            let details = args.iter().any(|a| a == "--details");
            let line = sanitize_hook(&input, details).to_string();
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("events.jsonl")) {
                let _ = writeln!(f, "{line}");
            }
        }
        "statusline" => {
            let clean = sanitize_statusline(&input);
            let _ = write_atomic(&dir.join("statusline.json"), clean.to_string().as_bytes());
            print!("{}", statusline_text(&input));
            let _ = std::io::stdout().flush();
        }
        _ => {}
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_list_kept_as_counts_words_only_with_details() {
        let v = json!({ "hook_event_name": "PreToolUse", "tool_name": "TodoWrite", "tool_input": { "todos": [
            { "content": "Tests", "status": "completed", "activeForm": "Testing" },
            { "content": "Docs", "status": "in_progress", "activeForm": "Writing the docs" },
            { "content": "Ship", "status": "pending", "activeForm": "Shipping" } ] } });
        assert_eq!(sanitize_hook(&v, true)["todos"], json!({ "done": 1, "total": 3, "now": "Writing the docs" }));
        assert_eq!(sanitize_hook(&v, false)["todos"], json!({ "done": 1, "total": 3 }));
    }

    #[test]
    fn sessions_refuse_messages_from_other_sessions_unless_chosen() {
        assert_eq!(cross_session_inbound(None), "refuse");
        assert_eq!(cross_session_inbound(Some("")), "refuse");
        assert_eq!(cross_session_inbound(Some("whatever")), "refuse");
        assert_eq!(cross_session_inbound(Some(" hold ")), "hold");
        assert_eq!(cross_session_inbound(Some("accept")), "accept");
    }

    #[test]
    fn permissions_allow_cockpit_tools_and_web_only_when_asked() {
        assert_eq!(session_permissions(false, false, false), None);
        assert_eq!(session_permissions(true, false, false), Some(json!({ "allow": ["mcp__cockpit"] })));
        // only the search: opening a page still asks
        assert_eq!(session_permissions(true, true, false), Some(json!({ "allow": ["mcp__cockpit", "WebSearch"] })));
        assert_eq!(session_permissions(false, true, true), Some(json!({ "allow": ["WebSearch", "WebFetch"] })));
        assert_eq!(
            session_permissions(true, true, true),
            Some(json!({ "allow": ["mcp__cockpit", "WebSearch", "WebFetch"] }))
        );
    }

    #[test]
    fn hook_sanitizer_drops_prompt_and_tool_io() {
        let v = json!({
            "hook_event_name": "UserPromptSubmit", "session_id": "s", "transcript_path": "t",
            "prompt": "my secret prompt", "tool_input": {"command": "rm -rf"}, "tool_response": "x",
            "cwd": "C:/x"
        });
        let s = sanitize_hook(&v, false);
        let txt = s.to_string();
        assert!(!txt.contains("secret"));
        assert!(!txt.contains("rm -rf"));
        // With details: paths and short excerpts, never tool output.
        let d = sanitize_hook(&json!({"hook_event_name":"PostToolUse","tool_name":"Edit","tool_input":{"file_path":"C:/w/a.ts","old_string":"SECRET","new_string":"x"},"tool_response":"out"}), true);
        assert_eq!(d["tool_input"]["file_path"], "C:/w/a.ts");
        assert!(!d.to_string().contains("SECRET") && !d.to_string().contains("\"out\""));
        assert_eq!(s["hook_event_name"], "UserPromptSubmit");
        assert!(s["ts"].is_i64());
    }

    #[test]
    fn statusline_keeps_rate_limits_and_formats_text() {
        let v = json!({
            "session_id": "abc", "model": {"id": "claude-opus", "display_name": "Opus"},
            "workspace": {"current_dir": "C:/secret/path"},
            "rate_limits": {"five_hour": {"used_percentage": 68.4, "resets_at": 1790000000},
                            "seven_day": {"used_percentage": 39.0, "resets_at": 1790500000}},
            "cost": {"total_cost_usd": 1.2, "total_lines_added": 5}
        });
        let s = sanitize_statusline(&v);
        assert_eq!(s["rate_limits"]["five_hour"]["used_percentage"], 68.4);
        assert!(s.get("workspace").is_none());
        assert!(s["cost"].get("total_lines_added").is_none());
        assert_eq!(statusline_text(&v), "◆ cockpit Opus · 5h 68% · 7d 39%");
    }

    #[test]
    fn settings_json_registers_hooks_with_forward_slashes() {
        let v = claude_session_settings(Path::new(r"C:\Program Files\Cockpit\ai-cockpit.exe"), Path::new(r"C:\Users\me\.ai-cockpit\run\s1"), true, false, true, None);
        let cmd = v["hooks"]["Stop"][0]["hooks"][0]["command"].as_str().unwrap();
        assert_eq!(cmd, r#""C:/Program Files/Cockpit/ai-cockpit.exe" sink hook "C:/Users/me/.ai-cockpit/run/s1""#);
        assert!(v["statusLine"]["command"].as_str().unwrap().contains("sink statusline"));
        for ev in HOOK_EVENTS {
            assert!(v["hooks"].get(*ev).is_some());
        }
        let v2 = claude_session_settings(Path::new("a"), Path::new("b"), false, true, false, None);
        assert!(v2.get("statusLine").is_none());
        assert!(v2["hooks"].get("StopFailure").is_none(), "only for CLIs known to accept it");
        assert!(v2["hooks"].get("SubagentStart").is_none() && v["hooks"].get("SubagentStart").is_some());
        assert!(supports_stop_failure(Some("2.1.295 (Claude Code)")) && supports_stop_failure(Some("2.2.0")));
        assert!(!supports_stop_failure(Some("2.1.120 (Claude Code)")) && !supports_stop_failure(None));
        assert!(v2["hooks"]["Stop"][0]["hooks"][0]["command"].as_str().unwrap().ends_with("--details"));
        assert!(v.get("hooks").and_then(|h| h.get(PERMISSION_EVENT)).is_none(), "command hooks: as before");
    }

    #[test]
    fn the_hook_bus_sends_every_event_over_http_with_the_token_from_the_environment() {
        let v = claude_session_settings(Path::new("a"), Path::new("b"), true, false, true, Some("http://127.0.0.1:5000/hook"));
        for ev in HOOK_EVENTS.iter().chain([&PERMISSION_EVENT]).filter(|e| **e != "SessionStart") {
            let h = &v["hooks"][*ev][0]["hooks"][0];
            assert_eq!(h["type"], "http", "{ev}");
            assert_eq!(h["url"], "http://127.0.0.1:5000/hook");
            assert_eq!(h["headers"]["Authorization"], "Bearer $COCKPIT_HOOK_TOKEN");
            assert_eq!(h["allowedEnvVars"][0], HOOK_TOKEN_ENV);
            assert!(h["timeout"].as_u64().unwrap() <= 5, "a dead endpoint must not hold the CLI");
        }
        // SessionStart: once per start, and only as a command hook does Claude run it
        let start = &v["hooks"]["SessionStart"][0]["hooks"][0];
        assert_eq!(start["type"], "command");
        assert!(start["command"].as_str().unwrap().contains("sink hook"));
        let per_event = v.to_string().matches("sink hook").count();
        assert_eq!(per_event, 1, "no process per event – only the start");
        assert!(v["statusLine"]["command"].as_str().unwrap().contains("sink statusline"), "the status line stays a command");
        assert!(supports_http_hooks(Some("2.1.330 (Claude Code)")) && !supports_http_hooks(Some("2.0.10")) && !supports_http_hooks(None));
    }
}
