//! The approval broker (plan B6, step 1.8): a CLI's permission request (Claude's `PermissionRequest`
//! hook over HTTP, mcp.rs) waits here until the user decides – on a card on the board, in the
//! overview, by J / N, by voice or on the phone; the first answer counts. Decisions: once · for this
//! session · always in this room (the session's folder, kept on disk) · no. Without an answer by
//! the deadline the request is refused and the agent is told why. Without a window to ask (tests,
//! the UI not up) nothing is decided here: the CLI shows its own dialog as before.
//! Its questions with options (`AskUserQuestion`) and its plans (`ExitPlanMode`) wait here too (plan
//! 5.5): held before the tool runs, answered with the user's very words, or handed to the dialog.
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
    /// „permit“ (may it?), „question“ (which one?) or „plan“ (go ahead like this?)
    pub kind: &'static str,
    pub questions: Vec<Question>,
    /// the plan in full (Markdown)
    pub plan: String,
    /// low (reads), mid (writes in the project, runs commands), high (deletes, installs, pushes, sends)
    pub risk: &'static str,
    /// what a „session“ / „room“ decision allows from now on: „Bash:git“, „WebFetch:example.com“
    pub rule: String,
    pub at: i64,
    pub deadline: i64,
    /// asked although a standing yes would cover it, and why (plan 5.7): this one has to be a yes of its own
    pub guard: Option<Guard>,
}

/// Why the user has to say yes themself: what it does, and what the agent read before.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Guard {
    pub effect: String,
    pub after: String,
    pub private: String,
    /// the instruction somebody smuggled into what it read
    pub quote: String,
}

/// One question of an agent; the answer goes back under the question's own text.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub question: String,
    pub header: String,
    pub options: Vec<QuestionOption>,
    pub multi: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct QuestionOption {
    pub label: String,
    pub description: String,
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

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Decision {
    pub allow: bool,
    pub message: Option<String>,
    /// the tool's input as it runs now (a question: with the answers) – such a tool needs it to skip its dialog
    pub input: Option<Value>,
}

impl Decision {
    fn yes() -> Self {
        Decision { allow: true, ..Default::default() }
    }
    fn no(why: impl Into<String>) -> Self {
        Decision { allow: false, message: Some(why.into()), input: None }
    }
}

/// The tools that ask the user something themselves (held before they run, hook `/hook/ask`).
pub const ASKING: &str = "AskUserQuestion|ExitPlanMode";
pub fn asks_user(tool: &str) -> bool {
    ASKING.split('|').any(|t| t == tool)
}

type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Default)]
struct Broker {
    pending: HashMap<u64, (Ask, mpsc::Sender<Option<Decision>>)>,
    /// session → rules allowed for it
    session_rules: HashMap<String, HashSet<String>>,
    /// session → the question it just asked and how it was settled: should the CLI ask for permission
    /// for the same call again, it hears the same (None: „in the terminal“)
    settled: HashMap<String, (String, i64, Option<Decision>)>,
    /// session → calls the user has to say yes to themself (`insist`): when, tool, input, rule, why
    insisted: HashMap<String, Vec<(i64, String, Value, String, Guard)>>,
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
        "AskUserQuestion" => {
            let q = questions_of(input);
            (cut(q.first().map_or(tool, |q| q.question.as_str()), 200), String::new())
        }
        "ExitPlanMode" => (cut(str_of(input, "plan").lines().map(|l| l.trim_start_matches('#').trim()).find(|l| !l.is_empty()).unwrap_or("Plan"), 140), String::new()),
        _ => (tool.to_string(), cut(&input.to_string(), 200)),
    }
}

/// The questions of an `AskUserQuestion` call (at most four, as the CLI has it).
pub fn questions_of(input: &Value) -> Vec<Question> {
    let list = input.get("questions").and_then(|q| q.as_array()).cloned().unwrap_or_default();
    list.iter()
        .map(|q| Question {
            question: str_of(q, "question").to_string(),
            header: str_of(q, "header").to_string(),
            multi: q.get("multiSelect").and_then(|m| m.as_bool()).unwrap_or(false),
            options: q
                .get("options")
                .and_then(|o| o.as_array())
                .map(|o| o.iter().map(|o| QuestionOption { label: o.as_str().unwrap_or(str_of(o, "label")).to_string(), description: str_of(o, "description").to_string() }).filter(|o| !o.label.is_empty()).collect())
                .unwrap_or_default(),
        })
        .filter(|q| !q.question.is_empty())
        .take(4)
        .collect()
}

/// The answer of the HTTP hook: allow, or deny with the reason the agent reads.
pub fn hook_answer(d: &Decision) -> Value {
    let mut decision = json!({ "behavior": if d.allow { "allow" } else { "deny" } });
    if let Some(m) = &d.message {
        decision["message"] = json!(m);
    }
    if let (true, Some(i)) = (d.allow, &d.input) {
        decision["updatedInput"] = i.clone();
    }
    json!({ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision } })
}

/// The same as the answer of a `PreToolUse` hook (a question or a plan, held before the tool runs).
pub fn tool_answer(d: &Decision) -> Value {
    let mut o = json!({ "hookEventName": "PreToolUse", "permissionDecision": if d.allow { "allow" } else { "deny" } });
    if let Some(m) = &d.message {
        o["permissionDecisionReason"] = json!(m);
    }
    if let (true, Some(i)) = (d.allow, &d.input) {
        o["updatedInput"] = i.clone();
    }
    json!({ "hookSpecificOutput": o })
}

/// The CLI will ask for this call in a moment: then the user decides, whatever they allowed for good (plan 5.7).
pub fn insist(session: &str, tool: &str, input: &Value, why: Guard) {
    let mut b = BROKER.lock();
    let list = b.insisted.entry(session.to_string()).or_default();
    let now = now_ms();
    list.retain(|x| now - x.0 < INSIST_MS);
    list.push((now, tool.to_string(), input.clone(), rule_key(tool, input), why));
}
const INSIST_MS: i64 = 120_000;

/// Was this very call held back? Written differently, but of the same rule a moment ago, counts too.
fn insisted(session: &str, tool: &str, input: &Value, rule: &str) -> Option<Guard> {
    let mut b = BROKER.lock();
    let list = b.insisted.get_mut(session)?;
    let now = now_ms();
    list.retain(|x| now - x.0 < INSIST_MS);
    if let Some(i) = list.iter().position(|x| x.1 == tool && &x.2 == input) {
        return Some(list.remove(i).4);
    }
    list.iter().find(|x| x.3 == rule).map(|x| x.4.clone())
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
    let asking = asks_user(&tool);
    let questions = if tool == "AskUserQuestion" { questions_of(&input) } else { Vec::new() };
    let kind = if !asking { "permit" } else if tool == "ExitPlanMode" { "plan" } else { "question" };
    // nothing readable to ask: the CLI's own dialog knows better
    if kind == "question" && questions.is_empty() {
        return None;
    }
    let rule = rule_key(&tool, &input);
    if asking && str_of(request, "hook_event_name") == crate::sink::PERMISSION_EVENT {
        // the CLI asks for the tool the user has just answered (or left to its dialog): the same again
        if let Some((t, at, d)) = BROKER.lock().settled.remove(session) {
            if t == tool && now_ms() - at < 60_000 {
                return d;
            }
        }
    }
    let guard = insisted(session, &tool, &input, &rule);
    if !asking && guard.is_none() && (BROKER.lock().session_rules.get(session).is_some_and(|r| r.contains(&rule)) || room_rules().get(room).is_some_and(|r| r.contains(&rule))) {
        return Some(Decision::yes());
    }
    if EMIT.lock().is_none() {
        return None;
    }
    let (what, detail) = describe(&tool, &input);
    let at = now_ms();
    let a = Ask { id: NEXT.fetch_add(1, Ordering::SeqCst) + 1, session: session.into(), name: name.into(), room: room.into(), tool: tool.clone(), what, detail, kind, questions, plan: if kind == "plan" { str_of(&input, "plan").to_string() } else { String::new() }, risk: if guard.is_some() { "high" } else { risk_of(str_of(request, "tool_name"), &input) }, rule, at, deadline: at + wait.as_millis() as i64, guard };
    let (tx, rx) = mpsc::channel();
    BROKER.lock().pending.insert(a.id, (a.clone(), tx));
    emit("approval-asked", json!(a));
    let d = match rx.recv_timeout(wait) {
        Ok(d) => d,
        Err(_) => {
            BROKER.lock().pending.remove(&a.id);
            gone(&a, "timeout", "deadline");
            let s = wait.as_secs();
            let within = if s >= 60 { format!("{} min", (s + 30) / 60) } else { format!("{s} s") };
            Some(Decision::no(match kind {
                "question" => format!("No answer from the user within {within} — they are probably away. Where a wrong choice is easily undone, go on with the option you recommend and say in your answer which one you took. Otherwise put the question at the end of your answer and stop."),
                "plan" => format!("No answer from the user within {within} — they are probably away. The plan is not approved: do not carry it out. Put it briefly into your answer and stop."),
                _ => format!("No answer from the user within {within} — they are probably away. Not done. Tell them in your answer what you wanted to do and why, or try another way that needs no approval."),
            }))
        }
    };
    if !asking {
        return d;
    }
    // such a tool skips its own dialog only when it gets its input back – a question with the answers in it
    let d = d.map(|mut d| {
        if d.allow {
            let mut i = input;
            if let Some(answers) = d.input.take() {
                i["answers"] = answers;
            }
            d.input = Some(i);
        }
        d
    });
    BROKER.lock().settled.insert(session.to_string(), (tool, now_ms(), d.clone()));
    d
}

/// The user's answer (card, keys, voice, phone): the first one counts, later ones find nothing.
pub fn decide(id: u64, choice: Choice, by: &str) -> bool {
    let (a, tx) = {
        let mut b = BROKER.lock();
        // a question is not answered with a yes, and neither it nor a plan is a rule for later
        let fits = b.pending.get(&id).is_some_and(|(a, _)| match choice {
            Choice::No | Choice::Terminal => true,
            Choice::Once => a.kind != "question",
            Choice::Session | Choice::Room => a.kind == "permit",
        });
        let taken = if fits { b.pending.remove(&id) } else { None };
        let Some(t) = taken else { return false };
        t
    };
    // asked every time: no standing yes comes of it
    let choice = if a.guard.is_some() && matches!(choice, Choice::Session | Choice::Room) { Choice::Once } else { choice };
    match choice {
        Choice::Session => {
            BROKER.lock().session_rules.entry(a.session.clone()).or_default().insert(a.rule.clone());
        }
        Choice::Room => add_room_rule(&a.room, &a.rule),
        _ => {}
    }
    let d = match choice {
        Choice::No => Some(Decision::no(match a.kind {
            "question" => "The user leaves this to you: take the option you recommend, go on, and say in your answer which one you took. Do not ask this again.".to_string(),
            "plan" => "The user said no to this plan. Do not carry it out and do not present it again. Say in one sentence that you stopped, and ask what they want instead.".to_string(),
            _ => format!("The user said no ({by}). Do not try the same again; say what you need it for, or find another way."),
        })),
        Choice::Terminal => None,
        _ => Some(Decision::yes()),
    };
    let _ = tx.send(d);
    let c = match choice { Choice::Once => "once", Choice::Session => "session", Choice::Room => "room", Choice::No => "no", Choice::Terminal => "terminal" };
    gone(&a, c, by);
    // the same question waiting in another place of this session or room: the new rule answers it too
    if matches!(choice, Choice::Session | Choice::Room) {
        let same: Vec<u64> = BROKER.lock().pending.values().filter(|(p, _)| p.guard.is_none() && p.rule == a.rule && (p.session == a.session || (choice == Choice::Room && p.room == a.room))).map(|(p, _)| p.id).collect();
        for other in same {
            decide(other, Choice::Once, by);
        }
    }
    true
}

/// The user's words: the answers to a question (question text → answer, one for each), or what a plan
/// should do differently (`change`). False: gone, or it does not fit – then it still waits.
pub fn reply(id: u64, answers: &HashMap<String, String>, change: &str, by: &str) -> bool {
    let (a, tx, d) = {
        let mut b = BROKER.lock();
        let Some((a, _)) = b.pending.get(&id) else { return false };
        let d = match a.kind {
            "question" => {
                let mut given = serde_json::Map::new();
                for q in &a.questions {
                    let Some(t) = answers.get(&q.question).map(|t| t.trim()).filter(|t| !t.is_empty()) else { return false };
                    given.insert(q.question.clone(), json!(t.chars().take(4000).collect::<String>()));
                }
                Decision { allow: true, message: None, input: Some(Value::Object(given)) }
            }
            "plan" if !change.trim().is_empty() => Decision::no(format!("The user wants this plan changed before you start: “{}”. Work that in and present the new plan the same way.", change.trim().chars().take(4000).collect::<String>())),
            _ => return false,
        };
        let Some((a, tx)) = b.pending.remove(&id) else { return false };
        (a, tx, d)
    };
    let choice = if a.kind == "plan" { "change" } else { "answer" };
    let _ = tx.send(Some(d));
    gone(&a, choice, by);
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
    let mut b = BROKER.lock();
    b.session_rules.remove(session);
    b.settled.remove(session);
    b.insisted.remove(session);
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
        assert_eq!(hook_answer(&Decision::no("nein"))["hookSpecificOutput"]["decision"], json!({ "behavior": "deny", "message": "nein" }));
    }

    /// the tests below share the one window to ask
    static ONE: Mutex<()> = Mutex::new(());

    /// Ask on a thread of its own and wait until the card is there.
    fn asked(session: &'static str, req: &Value, wait_ms: u64) -> (std::thread::JoinHandle<Option<Decision>>, Ask) {
        let req = req.clone();
        let t = std::thread::spawn(move || ask(session, "Ada", "C:/proj", &req, Duration::from_millis(wait_ms)));
        for _ in 0..200 {
            if let Some(a) = pending().into_iter().find(|a| a.session == session) {
                return (t, a);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("never asked");
    }

    #[test]
    fn a_question_goes_back_with_the_very_answer_and_a_plan_with_go_change_or_no() {
        let _one = ONE.lock();
        set_emitter(Arc::new(|_: &str, _: Value| {}), std::env::temp_dir().join("no-such-rules.json"));
        let q = json!({ "hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion", "tool_input": { "questions": [
            { "question": "Which colour?", "header": "Colour", "options": [{ "label": "Red", "description": "warm" }, { "label": "Blue" }] },
            { "question": "What with?", "multiSelect": true, "options": [{ "label": "A" }, { "label": "B" }] } ] } });
        let (t, a) = asked("q1", &q, 5000);
        assert_eq!((a.kind, a.what.as_str(), a.questions.len(), a.questions[1].multi), ("question", "Which colour?", 2, true));
        assert!(!decide(a.id, Choice::Once, "keys") && !decide(a.id, Choice::Room, "card"), "a yes answers no question");
        let mut said = HashMap::from([("Which colour?".to_string(), "a dark „green“ ".to_string())]);
        assert!(!reply(a.id, &said, "", "card"), "one answer is missing: it still waits");
        said.insert("What with?".into(), "A, B".into());
        assert!(reply(a.id, &said, "", "card") && !reply(a.id, &said, "", "phone"), "the first answer counts");
        let d = t.join().unwrap().unwrap();
        let o = tool_answer(&d)["hookSpecificOutput"].clone();
        assert_eq!((o["hookEventName"].as_str(), o["permissionDecision"].as_str()), (Some("PreToolUse"), Some("allow")));
        assert_eq!(o["updatedInput"]["answers"], json!({ "Which colour?": "a dark „green“", "What with?": "A, B" }));
        assert_eq!(o["updatedInput"]["questions"], q["tool_input"]["questions"], "the questions as they came");
        // the CLI asks for permission for the same call: the same answer, no second card
        let mut again = q.clone();
        again["hook_event_name"] = json!("PermissionRequest");
        let p = ask("q1", "Ada", "C:/proj", &again, Duration::from_millis(50)).unwrap();
        assert_eq!(hook_answer(&p)["hookSpecificOutput"]["decision"]["updatedInput"]["answers"]["What with?"], "A, B");

        // left to the terminal: the CLI's dialog, also when it asks for permission next
        let (t, a) = asked("q2", &q, 5000);
        assert!(decide(a.id, Choice::Terminal, "card"));
        assert_eq!(t.join().unwrap(), None);
        assert_eq!(ask("q2", "Ada", "C:/proj", &again, Duration::from_millis(50)), None);
        // „decide yourself“, and nobody there
        let (t, a) = asked("q3", &q, 5000);
        assert!(decide(a.id, Choice::No, "card"));
        assert!(t.join().unwrap().unwrap().message.unwrap().contains("leaves this to you"));
        assert!(ask("q4", "Ada", "C:/proj", &q, Duration::from_millis(50)).unwrap().message.unwrap().contains("option you recommend"));
        // nothing readable: the CLI's own dialog
        assert_eq!(ask("q5", "Ada", "C:/proj", &json!({ "tool_name": "AskUserQuestion", "tool_input": {} }), Duration::from_millis(50)), None);

        let plan = json!({ "hook_event_name": "PreToolUse", "tool_name": "ExitPlanMode", "tool_input": { "plan": "# Rebuild\n1. a", "planFilePath": "C:/p.md" } });
        let (t, a) = asked("p1", &plan, 5000);
        assert_eq!((a.kind, a.what.as_str(), a.plan.as_str()), ("plan", "Rebuild", "# Rebuild\n1. a"));
        assert!(!decide(a.id, Choice::Room, "card") && !reply(a.id, &HashMap::new(), " ", "card"));
        assert!(decide(a.id, Choice::Once, "card"));
        assert_eq!(tool_answer(&t.join().unwrap().unwrap())["hookSpecificOutput"]["updatedInput"], plan["tool_input"], "a plan needs its input back, or the dialog comes");
        let (t, a) = asked("p2", &plan, 5000);
        assert!(reply(a.id, &HashMap::new(), "tests first", "card"));
        let d = t.join().unwrap().unwrap();
        assert!(!d.allow && d.message.unwrap().contains("tests first"));
        for s in ["q1", "q2", "q3", "q4", "p1", "p2"] {
            session_ended(s);
        }
        *EMIT.lock() = None;
    }

    #[test]
    fn asked_decided_remembered_and_timed_out() {
        let _one = ONE.lock();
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
        assert_eq!(ask("s1", "Jana", "C:/proj", &req, Duration::from_secs(5)), Some(Decision::yes()));
        t.join().unwrap();
        // the room rule answers the next same question at once, also in another session of the room
        assert_eq!(ask("s2", "Jana", "C:/proj", &req, Duration::from_millis(50)), Some(Decision::yes()));
        assert_eq!(rules_of("C:/proj"), vec!["Bash:git".to_string()]);
        // another room asks again – and without an answer it is refused, with the reason
        let d = ask("s3", "Jana", "C:/other", &req, Duration::from_millis(80)).unwrap();
        assert!(!d.allow && d.message.unwrap().contains("No answer"));
        assert!(asked.lock().iter().any(|x| x["e"] == "approval-gone" && x["v"]["choice"] == "timeout"));
        // what the audit log keeps of a decision: who, what, which rule
        assert!(asked.lock().iter().any(|x| x["e"] == "approval-gone" && x["v"]["choice"] == "room" && x["v"]["by"] == "card" && x["v"]["what"] == "Bash: git push" && x["v"]["name"] == "Jana"));
        // held back by the cockpit: asked in spite of the rule, and „always“ is a yes for once
        let g = Guard { effect: "push".into(), after: "message:Kai".into(), ..Default::default() };
        for _ in 0..2 {
            insist("s4", "Bash", &req["tool_input"], g.clone());
            let t = std::thread::spawn(|| {
                for _ in 0..200 {
                    if let Some(a) = pending().into_iter().find(|a| a.session == "s4") {
                        assert_eq!(a.guard.as_ref().unwrap().after, "message:Kai");
                        assert!(decide(a.id, Choice::Session, "phone"));
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                panic!("never asked");
            });
            assert_eq!(ask("s4", "Jana", "C:/proj", &req, Duration::from_secs(5)), Some(Decision::yes()));
            t.join().unwrap();
        }
        assert_eq!(ask("s4", "Jana", "C:/proj", &req, Duration::from_millis(50)), Some(Decision::yes()), "not held back: the rule answers");
        forget_rule("C:/proj", "Bash:git");
        assert!(rules_of("C:/proj").is_empty());
        *EMIT.lock() = None;
    }
}
