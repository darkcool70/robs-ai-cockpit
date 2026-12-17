//! The approval broker (plan B6, step 1.8): a CLI's permission request (Claude's `PermissionRequest`
//! hook over HTTP, mcp.rs) waits here until the user decides – on a card on the board, in the
//! overview, by J / N, by voice or on the phone; the first answer counts. Decisions: once · for this
//! session · always in this room (the session's folder, kept on disk) · no. Without an answer by
//! the deadline the request is refused and the agent is told why. Without a window to ask (tests,
//! the UI not up) nothing is decided here: the CLI shows its own dialog as before.
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub id: u64,
    pub session: String,
    /// the session's name („Jana“), for the card
    pub name: String,
    pub room: String,
    pub tool: String,
    /// in a few words: „Bash: git push origin main“
    pub what: String,
    pub detail: String,
    /// low (reads), mid (writes in the project, runs commands), high (deletes, installs, pushes, sends)
    pub risk: &'static str,
    /// what a „session“ / „room“ decision allows from now on: „Bash:git“, „WebFetch:example.com“
    pub rule: String,
    pub at: i64,
    pub deadline: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice {
    Once,
    Session,
    Room,
    No,
    /// not here: the CLI shows its own dialog in the terminal (the fallback)
    Terminal,
}

impl Choice {
    pub fn parse(s: &str) -> Option<Choice> {
        match s.trim().to_lowercase().as_str() {
            "once" | "einmal" | "yes" | "ja" | "j" => Some(Choice::Once),
            "session" | "sitzung" => Some(Choice::Session),
            "room" | "raum" | "always" | "immer" => Some(Choice::Room),
            "no" | "nein" | "n" | "deny" => Some(Choice::No),
            "terminal" => Some(Choice::Terminal),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decision {
    pub allow: bool,
    pub message: Option<String>,
}

type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Default)]
struct Broker {
    pending: HashMap<u64, (Ask, mpsc::Sender<Option<Decision>>)>,
    /// session → rules allowed for it
    session_rules: HashMap<String, HashSet<String>>,
}

static BROKER: Lazy<Mutex<Broker>> = Lazy::new(|| Mutex::new(Broker::default()));
static EMIT: Lazy<Mutex<Option<Emit>>> = Lazy::new(|| Mutex::new(None));
static RULES_FILE: Lazy<Mutex<Option<PathBuf>>> = Lazy::new(|| Mutex::new(None));
static NEXT: AtomicU64 = AtomicU64::new(0);

/// The window to ask (set once the app runs) and where the room rules are kept.
pub fn set_emitter(emit: Emit, rules_file: PathBuf) {
    *EMIT.lock() = Some(emit);
    *RULES_FILE.lock() = Some(rules_file);
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn str_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

fn host_of(url: &str) -> String {
    url.split("://").nth(1).unwrap_or(url).split(['/', '?', '#', ':']).next().unwrap_or("").to_lowercase()
}

fn first_word(cmd: &str) -> String {
    let c = cmd.trim_start();
    // a quoted program („C:/Program Files/…/npm.exe“) is one word, spaces and all
    let word = match c.chars().next() {
        Some(q @ ('"' | '\'')) => c[1..].split(q).next().unwrap_or(""),
        _ => c.split_whitespace().next().unwrap_or(""),
    };
    word.rsplit(['/', '\\']).next().unwrap_or("").to_lowercase().trim_end_matches(".exe").to_string()
}

/// What a decision for this session or room allows: the tool, for commands their program, for web pages their host.
pub fn rule_key(tool: &str, input: &Value) -> String {
    match tool {
        "Bash" | "PowerShell" => format!("{tool}:{}", first_word(str_of(input, "command"))),
        "WebFetch" => format!("WebFetch:{}", host_of(str_of(input, "url"))),
        _ if tool.starts_with("mcp__") => tool.to_string(),
        _ => tool.to_string(),
    }
}

const HIGH: &[&str] = &["rm ", "rm -", "rmdir", "del ", "remove-item", "format ", "git push", "git reset --hard", "git clean", "npm install", "npm i ", "pnpm add", "pip install", "cargo install", "winget", "choco ", "curl -x post", "invoke-webrequest", "shutdown", "reg add", "reg delete", "sc delete"];

pub fn risk_of(tool: &str, input: &Value) -> &'static str {
    match tool {
        "Read" | "Glob" | "Grep" | "LS" | "WebSearch" | "WebFetch" | "NotebookRead" | "TodoWrite" => "low",
        "Bash" | "PowerShell" => {
            let c = str_of(input, "command").to_lowercase();
            if HIGH.iter().any(|h| c.contains(h)) || c.contains("| sh") || c.contains("| bash") || c.contains("iex") { "high" } else { "mid" }
        }
        _ => "mid",
    }
}

/// The request in a few words, and what else it says.
pub fn describe(tool: &str, input: &Value) -> (String, String) {
    let cut = |s: &str, n: usize| if s.chars().count() > n { format!("{}…", s.chars().take(n - 1).collect::<String>()) } else { s.to_string() };
    match tool {
        "Bash" | "PowerShell" => (format!("{tool}: {}", cut(str_of(input, "command").lines().next().unwrap_or(""), 140)), cut(str_of(input, "description"), 200)),
        "Edit" | "Write" | "MultiEdit" | "NotebookEdit" | "Read" => (format!("{tool}: {}", cut(str_of(input, "file_path"), 140)), String::new()),
        "WebFetch" => (format!("WebFetch: {}", cut(str_of(input, "url"), 140)), cut(str_of(input, "prompt"), 200)),
        "WebSearch" => (format!("WebSearch: {}", cut(str_of(input, "query"), 140)), String::new()),
        _ => (tool.to_string(), cut(&input.to_string(), 200)),
    }
}

/// The answer of the HTTP hook: allow, or deny with the reason the agent reads.
pub fn hook_answer(d: &Decision) -> Value {
    let mut decision = json!({ "behavior": if d.allow { "allow" } else { "deny" } });
    if let Some(m) = &d.message {
        decision["message"] = json!(m);
    }
    json!({ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision } })
}

fn room_rules() -> HashMap<String, Vec<String>> {
    let Some(f) = RULES_FILE.lock().clone() else { return HashMap::new() };
    std::fs::read(f).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

fn add_room_rule(room: &str, rule: &str) {
    let Some(f) = RULES_FILE.lock().clone() else { return };
    let mut all = room_rules();
    let list = all.entry(room.to_string()).or_default();
    if !list.iter().any(|r| r == rule) {
        list.push(rule.to_string());
    }
    if let Ok(b) = serde_json::to_vec_pretty(&all) {
        let _ = std::fs::write(f, b);
    }
}

/// The rules kept for a room (shown in the settings; „Vergessen“ takes one away).
pub fn rules_of(room: &str) -> Vec<String> {
    room_rules().remove(room).unwrap_or_default()
}

pub fn all_rules() -> HashMap<String, Vec<String>> {
    room_rules()
}

pub fn forget_rule(room: &str, rule: &str) {
    let Some(f) = RULES_FILE.lock().clone() else { return };
    let mut all = room_rules();
    if let Some(list) = all.get_mut(room) {
        list.retain(|r| r != rule);
    }
    all.retain(|_, l| !l.is_empty());
    if let Ok(b) = serde_json::to_vec_pretty(&all) {
        let _ = std::fs::write(f, b);
    }
}

/// A request is settled (answered, timed out, its session gone): the window drops the card, the
/// audit log keeps who decided what (lib.rs).
fn gone(a: &Ask, choice: &str, by: &str) {
    emit("approval-gone", json!({ "id": a.id, "choice": choice, "by": by, "session": a.session, "name": a.name, "room": a.room, "what": a.what, "rule": a.rule, "risk": a.risk, "waited": now_ms() - a.at }));
}

fn emit(event: &str, v: Value) -> bool {
    let e = EMIT.lock().clone();
    match e {
        Some(f) => {
            f(event, v);
            true
        }
        None => false,
    }
}

/// A permission request of a session (the hook's JSON): decided by a rule at once, or asked and
/// waited for until `wait`. None: nobody to ask – the CLI shows its own dialog.
pub fn ask(session: &str, name: &str, room: &str, request: &Value, wait: Duration) -> Option<Decision> {
    let tool = str_of(request, "tool_name").to_string();
    let input = request.get("tool_input").cloned().unwrap_or(Value::Null);
    let rule = rule_key(&tool, &input);
    if BROKER.lock().session_rules.get(session).is_some_and(|r| r.contains(&rule)) || room_rules().get(room).is_some_and(|r| r.contains(&rule)) {
        return Some(Decision { allow: true, message: None });
    }
    if EMIT.lock().is_none() {
        return None;
    }
    let (what, detail) = describe(&tool, &input);
    let at = now_ms();
    let a = Ask { id: NEXT.fetch_add(1, Ordering::SeqCst) + 1, session: session.into(), name: name.into(), room: room.into(), tool, what, detail, risk: risk_of(str_of(request, "tool_name"), &input), rule, at, deadline: at + wait.as_millis() as i64 };
    let (tx, rx) = mpsc::channel();
    BROKER.lock().pending.insert(a.id, (a.clone(), tx));
    emit("approval-asked", json!(a));
    match rx.recv_timeout(wait) {
        Ok(d) => d,
        Err(_) => {
            BROKER.lock().pending.remove(&a.id);
            gone(&a, "timeout", "deadline");
            let s = wait.as_secs();
            let within = if s >= 60 { format!("{} min", (s + 30) / 60) } else { format!("{s} s") };
            Some(Decision { allow: false, message: Some(format!("No answer from the user within {within} — they are probably away. Not done. Tell them in your answer what you wanted to do and why, or try another way that needs no approval.")) })
        }
    }
}

/// The user's answer (card, keys, voice, phone): the first one counts, later ones find nothing.
pub fn decide(id: u64, choice: Choice, by: &str) -> bool {
    let Some((a, tx)) = BROKER.lock().pending.remove(&id) else { return false };
    match choice {
        Choice::Session => {
            BROKER.lock().session_rules.entry(a.session.clone()).or_default().insert(a.rule.clone());
        }
        Choice::Room => add_room_rule(&a.room, &a.rule),
        _ => {}
    }
    let d = match choice {
        Choice::No => Some(Decision { allow: false, message: Some(format!("The user said no ({by}). Do not try the same again; say what you need it for, or find another way.")) }),
        Choice::Terminal => None,
        _ => Some(Decision { allow: true, message: None }),
    };
    let _ = tx.send(d);
    let c = match choice { Choice::Once => "once", Choice::Session => "session", Choice::Room => "room", Choice::No => "no", Choice::Terminal => "terminal" };
    gone(&a, c, by);
    // the same question waiting in another place of this session or room: the new rule answers it too
    if matches!(choice, Choice::Session | Choice::Room) {
        let same: Vec<u64> = BROKER.lock().pending.values().filter(|(p, _)| p.rule == a.rule && (p.session == a.session || (choice == Choice::Room && p.room == a.room))).map(|(p, _)| p.id).collect();
        for other in same {
            decide(other, Choice::Once, by);
        }
    }
    true
}

pub fn pending() -> Vec<Ask> {
    let mut v: Vec<Ask> = BROKER.lock().pending.values().map(|(a, _)| a.clone()).collect();
    v.sort_by_key(|a| a.id);
    v
}

/// A session ended: its questions are void (the CLI that asked is gone), its session rules forgotten.
pub fn session_ended(session: &str) {
    let ids: Vec<u64> = BROKER.lock().pending.values().filter(|(a, _)| a.session == session).map(|(a, _)| a.id).collect();
    for id in ids {
        let taken = BROKER.lock().pending.remove(&id);
        if let Some((a, _)) = taken {
            gone(&a, "ended", "session");
        }
    }
    BROKER.lock().session_rules.remove(session);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_risk_and_words() {
        assert_eq!(rule_key("Bash", &json!({ "command": "git push origin main" })), "Bash:git");
        assert_eq!(rule_key("Bash", &json!({ "command": "\"C:/Program Files/nodejs/npm.exe\" test" })), "Bash:npm");
        assert_eq!(rule_key("WebFetch", &json!({ "url": "https://Docs.Example.com:443/a?b" })), "WebFetch:docs.example.com");
        assert_eq!(rule_key("Edit", &json!({ "file_path": "x" })), "Edit");
        assert_eq!(risk_of("Bash", &json!({ "command": "git push" })), "high");
        assert_eq!(risk_of("Bash", &json!({ "command": "npm test" })), "mid");
        assert_eq!(risk_of("WebSearch", &json!({})), "low");
        assert_eq!(describe("Bash", &json!({ "command": "ls\nmore", "description": "list" })), ("Bash: ls".to_string(), "list".to_string()));
        assert_eq!(Choice::parse("Ja"), Some(Choice::Once));
        assert_eq!(Choice::parse("immer"), Some(Choice::Room));
        assert_eq!(hook_answer(&Decision { allow: false, message: Some("nein".into()) })["hookSpecificOutput"]["decision"], json!({ "behavior": "deny", "message": "nein" }));
    }

    #[test]
    fn asked_decided_remembered_and_timed_out() {
        let dir = tempfile::tempdir().unwrap();
        let asked: Arc<Mutex<Vec<Value>>> = Arc::default();
        let seen = asked.clone();
        set_emitter(Arc::new(move |e: &str, v: Value| seen.lock().push(json!({ "e": e, "v": v }))), dir.path().join("rules.json"));
        let req = json!({ "tool_name": "Bash", "tool_input": { "command": "git push" } });
        // asked, then the user says „always in this room“ from another thread
        let t = std::thread::spawn(move || {
            for _ in 0..200 {
                if let Some(a) = pending().into_iter().find(|a| a.session == "s1") {
                    assert_eq!(a.risk, "high");
                    assert!(decide(a.id, Choice::Room, "card"));
                    assert!(!decide(a.id, Choice::No, "phone"), "the first answer counts");
                    return;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            panic!("never asked");
        });
        assert_eq!(ask("s1", "Jana", "C:/proj", &req, Duration::from_secs(5)), Some(Decision { allow: true, message: None }));
        t.join().unwrap();
        // the room rule answers the next same question at once, also in another session of the room
        assert_eq!(ask("s2", "Jana", "C:/proj", &req, Duration::from_millis(50)), Some(Decision { allow: true, message: None }));
        assert_eq!(rules_of("C:/proj"), vec!["Bash:git".to_string()]);
        // another room asks again – and without an answer it is refused, with the reason
        let d = ask("s3", "Jana", "C:/other", &req, Duration::from_millis(80)).unwrap();
        assert!(!d.allow && d.message.unwrap().contains("No answer"));
        assert!(asked.lock().iter().any(|x| x["e"] == "approval-gone" && x["v"]["choice"] == "timeout"));
        // what the audit log keeps of a decision: who, what, which rule
        assert!(asked.lock().iter().any(|x| x["e"] == "approval-gone" && x["v"]["choice"] == "room" && x["v"]["by"] == "card" && x["v"]["what"] == "Bash: git push" && x["v"]["name"] == "Jana"));
        forget_rule("C:/proj", "Bash:git");
        assert!(rules_of("C:/proj").is_empty());
        *EMIT.lock() = None;
    }
}
