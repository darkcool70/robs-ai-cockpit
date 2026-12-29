//! The cockpit's own MCP server (Model Context Protocol, streamable HTTP): answers are plain JSON; on the
//! stream (`GET /mcp`) it only says that the list of tools changed.
//!
//! An agent CLI (Claude Code via `--mcp-config`, Codex via `-c mcp_servers…`) calls tools here
//! while it works; each call goes to the UI as the event `mcp-call`, the UI carries it out (the
//! board logic lives in TypeScript) and answers with `mcp_reply`. Which tools exist is said by the
//! UI (`mcp_register_tools`); without registered tools the server is never started.
//!
//! Only 127.0.0.1, only peers on loopback, and every request needs `Authorization: Bearer <token>`
//! with a token issued for one session (`issue_token`) — the token also tells who is calling.
//!
//! The same server takes Claude Code's HTTP hooks (`POST /hook`, plan step 0.6, hook bus): the
//! event is cleaned like the command hook's (`sink::sanitize_hook`), appended to that session's
//! `events.jsonl`, and the session monitor is woken at once instead of at its next tick.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;

use once_cell::sync::OnceCell;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};

/// How long a tool call may take in the UI before the agent gets a timeout.
const CALL_TIMEOUT: Duration = Duration::from_secs(90);
const MAX_BODY: usize = 1_000_000;
const PROTOCOLS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

#[derive(Default)]
pub struct Mcp {
    port: Mutex<Option<u16>>,
    /// hands a call to the UI (an event to the window); boxed so tests never pull in the window code
    to_ui: Mutex<Option<Arc<dyn Fn(&McpCall) -> bool + Send + Sync>>>,
    tools: Mutex<Vec<Value>>,
    /// token → the session (or test label) it was issued for
    tokens: Mutex<HashMap<String, String>>,
    /// session → the only tools it may see and call (a crew agent); no entry = all tools
    scopes: Mutex<HashMap<String, Vec<String>>>,
    pending: Mutex<HashMap<u64, mpsc::Sender<Value>>>,
    next: AtomicU64,
    /// session → where its hook events go (its run dir) and whether details are kept
    hooks: Mutex<HashMap<String, HookRoute>>,
    hook_write: Mutex<()>,
    /// session → a note waiting for its next hook (delivery without interrupting, plan Z4.6)
    notes: Mutex<HashMap<String, HookNote>>,
    /// tells the UI which notes went out (event `hook-note-delivered`)
    delivered: Mutex<Option<Arc<dyn Fn(&str, &[String]) + Send + Sync>>>,
    /// who listens (`GET /mcp`), to be told that the tools changed
    streams: Mutex<Vec<(String, TcpStream)>>,
}
const MAX_STREAMS: usize = 64;

/// A note for a session at work: it goes along with the answer to its next `PostToolUse` hook
/// (`additionalContext`: the model reads it after the tool, nothing is typed, nothing stops); an
/// urgent one also holds the turn once at `Stop` ("read this first").
#[derive(Debug, Clone, PartialEq)]
pub struct HookNote {
    pub ids: Vec<String>,
    pub text: String,
    pub at_stop: bool,
}

/// The hook answer that carries a note, for this event; None: the note waits. Pure.
pub fn note_answer(event: &str, note: &HookNote) -> Option<Value> {
    match event {
        "PostToolUse" => Some(json!({ "hookSpecificOutput": { "hookEventName": "PostToolUse", "additionalContext": note.text } })),
        "Stop" if note.at_stop => Some(json!({ "decision": "block", "reason": note.text })),
        _ => None,
    }
}

#[derive(Debug, Clone)]
struct HookRoute {
    run_dir: PathBuf,
    details: bool,
    /// permission requests wait for the user's answer (approvals.rs, plan 1.8): the room and how long
    approvals: Option<Approvals>,
}

/// Where a session's permission requests go (approvals.rs): its name, its room (folder), how long they wait.
#[derive(Debug, Clone)]
pub struct Approvals {
    pub name: String,
    pub room: String,
    pub wait: std::time::Duration,
}

/// Someone who may answer a session's hooks before the cockpit does (rules for its tools): the answer's
/// JSON, or None; and the name under which „always in this room“ is kept instead of the folder.
#[derive(Clone, Copy)]
pub struct Gate {
    pub answer: fn(&str, &Value) -> Option<Value>,
    pub room: fn(&str) -> Option<String>,
    /// is this tool of the cockpit switched off for this session, and why
    pub off: fn(&str, &str) -> Option<String>,
    /// a call of one of the cockpit's tools ended
    pub used: fn(&str, &str, ToolUse),
    /// tools that only this session has (its project's own ones)
    pub own: fn(&str) -> Vec<Value>,
}
/// How a call of a tool went.
#[derive(Debug, Default, Clone, Copy)]
pub struct ToolUse {
    pub failed: bool,
    pub refused: bool,
    pub ms: Option<u64>,
    /// the size of its answer
    pub chars: usize,
}
static GATE: OnceCell<Gate> = OnceCell::new();
pub fn set_gate(g: Gate) {
    let _ = GATE.set(g);
}

/// Told which notes a hook just took, before anybody else (kept in the database, so that a page
/// loading again at that moment does not deliver them twice).
static NOTED: OnceCell<Box<dyn Fn(&[String]) + Send + Sync>> = OnceCell::new();
pub fn on_noted(f: impl Fn(&[String]) + Send + Sync + 'static) {
    let _ = NOTED.set(Box::new(f));
}

/// What a session needs for HTTP hooks: the address and its token (given to the CLI in its
/// environment, `sink::HOOK_TOKEN_ENV`, never written into a file).
#[derive(Debug, Clone)]
pub struct HookAccess {
    pub url: String,
    pub token: String,
}

static MCP: OnceCell<Mcp> = OnceCell::new();

pub fn get() -> &'static Mcp {
    MCP.get_or_init(Mcp::default)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpAccess {
    pub url: String,
    pub token: String,
}

/// The tool call as the UI receives it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCall {
    pub call_id: u64,
    pub caller: String,
    pub name: String,
    pub arguments: Value,
}

impl Mcp {
    /// The UI says which tools exist (and gives the handle to reach it). Starts the server once.
    pub fn register(&self, app: AppHandle, tools: Vec<Value>) -> AppResult<()> {
        let handle = app.clone();
        *self.delivered.lock() = Some(Arc::new(move |session: &str, ids: &[String]| {
            let _ = handle.emit("hook-note-delivered", json!({ "session": session, "ids": ids }));
        }));
        *self.to_ui.lock() = Some(Arc::new(move |c: &McpCall| app.emit("mcp-call", c).is_ok()));
        *self.tools.lock() = tools;
        self.ensure_started()?;
        Ok(())
    }

    /// Every tool this session may see: the cockpit's and its own.
    fn tools_for(&self, caller: &str) -> Vec<Value> {
        let gate = GATE.get();
        let named = |t: &Value| t.get("name").and_then(|n| n.as_str()).map(str::to_string);
        let mut all: Vec<Value> = self.tools.lock().iter().filter(|t| named(t).is_some_and(|n| self.allowed(caller, &n))).cloned().collect();
        all.extend(gate.map(|g| (g.own)(caller)).unwrap_or_default());
        all.retain(|t| named(t).is_some_and(|n| gate.and_then(|g| (g.off)(caller, &n)).is_none()));
        all
    }

    /// The list of tools is another one now: whoever listens fetches it again (MCP `tools/list_changed`).
    /// `only`: one session's list.
    pub fn tools_changed(&self, only: Option<&str>) {
        self.tell(only, "data: {\"jsonrpc\":\"2.0\",\"method\":\"notifications/tools/list_changed\"}\n\n");
    }

    /// Write to the open streams; the ones that are gone are forgotten.
    fn tell(&self, only: Option<&str>, words: &str) {
        self.streams.lock().retain_mut(|(who, s)| only.is_some_and(|o| o != who) || s.write_all(words.as_bytes()).is_ok());
    }

    /// The stream on which the cockpit speaks first (GET, server-sent events). It stays open; a line now and
    /// then keeps it from being taken for dead.
    fn listen(&self, caller: String, mut stream: TcpStream) -> std::io::Result<()> {
        static BEAT: std::sync::Once = std::sync::Once::new();
        stream.set_write_timeout(Some(Duration::from_secs(2)))?;
        stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n: ok\n\n")?;
        stream.set_read_timeout(None)?;
        {
            let mut all = self.streams.lock();
            if all.len() >= MAX_STREAMS {
                let _ = all.remove(0).1.shutdown(std::net::Shutdown::Both);
            }
            all.push((caller, stream.try_clone()?));
        }
        BEAT.call_once(|| {
            std::thread::spawn(|| loop {
                std::thread::sleep(Duration::from_secs(25));
                get().tell(None, ": ok\n\n");
            });
        });
        // until the other side goes; then the caller closes it and the next word to it fails
        let mut buf = [0u8; 256];
        while matches!(stream.read(&mut buf), Ok(n) if n > 0) {}
        Ok(())
    }

    pub fn has_tools(&self) -> bool {
        !self.tools.lock().is_empty()
    }

    fn ensure_started(&self) -> AppResult<u16> {
        let mut port = self.port.lock();
        if let Some(p) = *port {
            return Ok(p);
        }
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| AppError::other(format!("MCP server could not start: {e}")))?;
        let p = listener.local_addr()?.port();
        std::thread::Builder::new()
            .name("cockpit-mcp".into())
            .spawn(move || {
                for stream in listener.incoming().flatten() {
                    let loopback = stream.peer_addr().map(|a| a.ip().is_loopback()).unwrap_or(false);
                    if !loopback {
                        continue;
                    }
                    std::thread::spawn(move || {
                        let closer = stream.try_clone().ok();
                        let _ = get().handle(stream);
                        if let Some(mut c) = closer {
                            let _ = c.shutdown(std::net::Shutdown::Write);
                            let _ = c.set_read_timeout(Some(Duration::from_millis(300)));
                            let mut buf = [0u8; 512];
                            while matches!(c.read(&mut buf), Ok(n) if n > 0) {}
                        }
                    });
                }
            })
            .map_err(|e| AppError::other(format!("MCP server could not start: {e}")))?;
        *port = Some(p);
        Ok(p)
    }

    /// A token for one session; the same session gets the same token again.
    pub fn issue_token(&self, caller: &str) -> AppResult<McpAccess> {
        let port = self.ensure_started()?;
        let mut tokens = self.tokens.lock();
        let token = tokens
            .iter()
            .find(|(_, c)| c.as_str() == caller)
            .map(|(t, _)| t.clone())
            .unwrap_or_else(|| {
                let t = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
                tokens.insert(t.clone(), caller.to_string());
                t
            });
        Ok(McpAccess { url: format!("http://127.0.0.1:{port}/mcp"), token })
    }

    /// Hook events of this session are taken at `/hook` and go to `run_dir/events.jsonl`.
    pub fn hook_route(&self, caller: &str, run_dir: PathBuf, details: bool) -> AppResult<HookAccess> {
        self.hook_route_with(caller, run_dir, details, None)
    }

    /// The same, and its permission requests go to the approval broker (room = the session's folder).
    pub fn hook_route_with(&self, caller: &str, run_dir: PathBuf, details: bool, approvals: Option<Approvals>) -> AppResult<HookAccess> {
        let access = self.issue_token(caller)?;
        self.hooks.lock().insert(caller.to_string(), HookRoute { run_dir, details, approvals });
        Ok(HookAccess { url: access.url.trim_end_matches("/mcp").to_string() + "/hook", token: access.token })
    }

    /// Do this session's hooks come here (and wait for an answer)?
    pub fn has_hooks(&self, caller: &str) -> bool {
        self.hooks.lock().contains_key(caller)
    }

    /// One hook event of a session: cleaned, appended to its event log, the monitor woken.
    fn take_hook(&self, caller: &str, body: &[u8]) -> bool {
        let Some(route) = self.hooks.lock().get(caller).cloned() else { return false };
        let Ok(v) = serde_json::from_slice::<Value>(body) else { return true };
        let line = crate::sink::sanitize_hook(&v, route.details).to_string() + "\n";
        // one write per line, one writer at a time: the monitor reads only complete lines
        let _one = self.hook_write.lock();
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(route.run_dir.join("events.jsonl")) {
            let _ = f.write_all(line.as_bytes());
        }
        crate::monitor::wake();
        true
    }

    /// A note for this session's next hook; one that still waits goes along with it. false: the session has no
    /// hook route (another CLI) – the caller then delivers otherwise.
    pub fn hook_note(&self, caller: &str, note: HookNote) -> bool {
        if !self.hooks.lock().contains_key(caller) {
            return false;
        }
        let mut notes = self.notes.lock();
        match notes.get_mut(caller) {
            // everything that waits is in the new one again (the page was loaded anew): it takes its place
            Some(n) if n.ids.iter().all(|id| note.ids.contains(id)) => *n = note,
            Some(n) => {
                n.ids.extend(note.ids);
                n.text = format!("{}\n\n{}", n.text, note.text);
                n.at_stop |= note.at_stop;
            }
            None => {
                notes.insert(caller.to_string(), note);
            }
        }
        true
    }

    /// Take back a note not delivered yet (the session went idle: it is typed instead); its ids.
    pub fn hook_note_clear(&self, caller: &str) -> Vec<String> {
        self.notes.lock().remove(caller).map(|n| n.ids).unwrap_or_default()
    }

    /// The answer to this hook event when a note waits for it (and the note is then gone).
    fn note_for(&self, caller: &str, body: &[u8]) -> Option<Value> {
        let v = serde_json::from_slice::<Value>(body).ok()?;
        // a helper's event (subagent): the note is for the session itself, the helper would swallow it
        if v.get("agent_id").and_then(|x| x.as_str()).is_some_and(|x| !x.is_empty()) {
            return None;
        }
        let event = v.get("hook_event_name")?.as_str()?.to_string();
        let mut notes = self.notes.lock();
        let answer = note_answer(&event, notes.get(caller)?)?;
        let note = notes.remove(caller)?;
        drop(notes);
        if let Some(f) = NOTED.get() {
            f(&note.ids);
        }
        if let Some(f) = self.delivered.lock().clone() {
            f(caller, &note.ids);
        }
        Some(answer)
    }

    /// Only these tools for this session (empty: all of them again). Set before the session starts.
    pub fn scope(&self, caller: &str, tools: &[String]) {
        let mut scopes = self.scopes.lock();
        if tools.is_empty() {
            scopes.remove(caller);
        } else {
            scopes.insert(caller.to_string(), tools.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).take(32).collect());
        }
    }

    /// May this caller see and call this tool?
    pub fn allowed(&self, caller: &str, tool: &str) -> bool {
        self.scopes.lock().get(caller).map_or(true, |list| list.iter().any(|t| t == tool))
    }

    /// The UI's answer to a tool call (`{"text": …, "isError": bool, "image"?: base64 png}`).
    pub fn reply(&self, call_id: u64, result: Value) {
        if let Some(tx) = self.pending.lock().remove(&call_id) {
            let _ = tx.send(result);
        }
    }

    fn caller_of(&self, auth: Option<&str>) -> Option<String> {
        let token = auth?.strip_prefix("Bearer ")?.trim();
        let tokens = self.tokens.lock();
        // constant-time compare against each known token
        tokens.iter().find(|(t, _)| t.len() == token.len() && t.bytes().zip(token.bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0).map(|(_, c)| c.clone())
    }

    fn handle(&self, mut stream: TcpStream) -> std::io::Result<()> {
        let Some(req) = read_request(&mut stream) else {
            return respond(&mut stream, "400 Bad Request", "text/plain", b"bad request");
        };
        let Some(caller) = self.caller_of(req.auth.as_deref()) else {
            return respond(&mut stream, "401 Unauthorized", "text/plain", b"unauthorized");
        };
        // a question or a plan of the agent, before the tool runs (plan 5.5): held until the user answers.
        // Its event is logged by the hook every tool has; empty – the CLI shows its own dialog.
        if req.path == "/hook/ask" && req.method == "POST" {
            let approvals = self.hooks.lock().get(&caller).cloned().and_then(|r| r.approvals);
            let v = serde_json::from_slice::<Value>(&req.body).unwrap_or(Value::Null);
            let d = approvals.filter(|_| crate::approvals::asks_user(v["tool_name"].as_str().unwrap_or(""))).and_then(|a| {
                let room = GATE.get().and_then(|g| (g.room)(&caller)).unwrap_or(a.room);
                crate::approvals::ask(&caller, &a.name, &room, &v, a.wait)
            });
            let body = d.map(|d| crate::approvals::tool_answer(&d).to_string()).unwrap_or_default();
            return respond(&mut stream, "200 OK", "application/json", body.as_bytes());
        }
        if req.path == "/hook" && req.method == "POST" {
            // an empty 2xx answer: the CLI goes on as without the hook (observe only)
            return if self.take_hook(&caller, &req.body) {
                let gate = GATE.get();
                if let Some(answer) = gate.and_then(|g| (g.answer)(&caller, &serde_json::from_slice(&req.body).ok()?)) {
                    return respond(&mut stream, "200 OK", "application/json", answer.to_string().as_bytes());
                }
                // a permission request: held until the user decides (or a rule does); else empty – the CLI asks itself
                let route = self.hooks.lock().get(&caller).cloned();
                if let (Some(a), Ok(v)) = (route.and_then(|r| r.approvals), serde_json::from_slice::<Value>(&req.body)) {
                    if v.get("hook_event_name").and_then(|e| e.as_str()) == Some(crate::sink::PERMISSION_EVENT) {
                        if let Some(d) = crate::approvals::ask(&caller, &a.name, &gate.and_then(|g| (g.room)(&caller)).unwrap_or(a.room), &v, a.wait) {
                            return respond(&mut stream, "200 OK", "application/json", crate::approvals::hook_answer(&d).to_string().as_bytes());
                        }
                    }
                }
                if let Some(answer) = self.note_for(&caller, &req.body) {
                    return respond(&mut stream, "200 OK", "application/json", answer.to_string().as_bytes());
                }
                respond(&mut stream, "200 OK", "application/json", b"")
            } else {
                respond(&mut stream, "404 Not Found", "text/plain", b"no hooks for this session")
            };
        }
        if req.path != "/mcp" {
            return respond(&mut stream, "404 Not Found", "text/plain", b"not found");
        }
        if req.method == "GET" {
            return self.listen(caller, stream);
        }
        if req.method != "POST" {
            return respond(&mut stream, "405 Method Not Allowed", "text/plain", b"POST only");
        }
        let Ok(msg) = serde_json::from_slice::<Value>(&req.body) else {
            let err = rpc_error(Value::Null, -32700, "Parse error");
            return respond(&mut stream, "200 OK", "application/json", err.to_string().as_bytes());
        };
        let answers: Vec<Value> = match &msg {
            Value::Array(list) => list.iter().filter_map(|m| self.dispatch(m, &caller)).collect(),
            m => self.dispatch(m, &caller).into_iter().collect(),
        };
        match (answers.len(), msg.is_array()) {
            (0, _) => respond(&mut stream, "202 Accepted", "application/json", b""),
            (_, true) => respond(&mut stream, "200 OK", "application/json", Value::Array(answers).to_string().as_bytes()),
            _ => respond(&mut stream, "200 OK", "application/json", answers[0].to_string().as_bytes()),
        }
    }

    /// One JSON-RPC message → its response (None for notifications and responses).
    fn dispatch(&self, m: &Value, caller: &str) -> Option<Value> {
        let id = m.get("id").cloned()?;
        let method = m.get("method").and_then(|x| x.as_str())?;
        let params = m.get("params").cloned().unwrap_or(Value::Null);
        Some(match method {
            "initialize" => {
                let wanted = params.get("protocolVersion").and_then(|v| v.as_str()).unwrap_or("");
                let version = PROTOCOLS.iter().find(|p| **p == wanted).copied().unwrap_or(PROTOCOLS[0]);
                rpc_ok(id, json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": true } },
                    "serverInfo": { "name": "cockpit", "title": "Robs AI Cockpit", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": "Tools of Robs AI Cockpit: the shared board you work on with the user. Changes appear on the user's screen at once."
                }))
            }
            "ping" => rpc_ok(id, json!({})),
            "tools/list" => {
                rpc_ok(id, json!({ "tools": self.tools_for(caller) }))
            }
            "tools/call" => {
                let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let is = |t: &Value| t.get("name").and_then(|n| n.as_str()) == Some(name.as_str());
                let known = self.allowed(caller, &name) && self.tools.lock().iter().any(is);
                if !known && !GATE.get().is_some_and(|g| (g.own)(caller).iter().any(is)) {
                    return Some(rpc_error(id, -32602, &format!("Unknown tool: {name}")));
                }
                let arguments = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                let gate = GATE.get();
                if let Some(why) = gate.and_then(|g| (g.off)(caller, &name)) {
                    gate.inspect(|g| (g.used)(caller, &name, ToolUse { refused: true, ..Default::default() }));
                    return Some(rpc_ok(id, tool_text(&why, true)));
                }
                let begun = std::time::Instant::now();
                let r = self.call(caller, name.clone(), arguments);
                gate.inspect(|g| (g.used)(caller, &name, ToolUse {
                    failed: r["isError"] == true,
                    refused: false,
                    ms: Some(begun.elapsed().as_millis() as u64),
                    chars: r["content"][0]["text"].as_str().map_or(0, str::len),
                }));
                rpc_ok(id, r)
            }
            _ => rpc_error(id, -32601, "Method not found"),
        })
    }

    /// Hand the call to the UI and wait for its answer.
    fn call(&self, caller: &str, name: String, arguments: Value) -> Value {
        let Some(to_ui) = self.to_ui.lock().clone() else { return tool_text("The cockpit window is not ready.", true) };
        let call_id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = mpsc::channel();
        self.pending.lock().insert(call_id, tx);
        let call = McpCall { call_id, caller: caller.to_string(), name, arguments };
        if !to_ui(&call) {
            self.pending.lock().remove(&call_id);
            return tool_text("The cockpit window is not ready.", true);
        }
        match rx.recv_timeout(CALL_TIMEOUT) {
            Ok(r) => as_tool_result(&r),
            Err(_) => {
                self.pending.lock().remove(&call_id);
                tool_text("The cockpit did not answer in time.", true)
            }
        }
    }
}

fn tool_text(text: &str, is_error: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": text }], "isError": is_error })
}

/// The UI's answer as an MCP tool result: text, optionally a picture.
fn as_tool_result(r: &Value) -> Value {
    let text = match r.get("text") {
        Some(Value::String(s)) => s.clone(),
        Some(v) => v.to_string(),
        None => r.to_string(),
    };
    let mut content = vec![json!({ "type": "text", "text": text })];
    if let Some(img) = r.get("image").and_then(|v| v.as_str()) {
        content.push(json!({ "type": "image", "data": img, "mimeType": "image/png" }));
    }
    json!({ "content": content, "isError": r.get("isError").and_then(|v| v.as_bool()).unwrap_or(false) })
}

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

struct Request {
    method: String,
    path: String,
    auth: Option<String>,
    body: Vec<u8>,
}

fn read_request(stream: &mut TcpStream) -> Option<Request> {
    stream.set_read_timeout(Some(Duration::from_secs(30))).ok()?;
    let mut reader = BufReader::new(stream.try_clone().ok()?.take((MAX_BODY + 64 * 1024) as u64));
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let (mut len, mut auth) = (0usize, None);
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h).ok()? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            let k = k.trim();
            if k.eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            } else if k.eq_ignore_ascii_case("authorization") {
                auth = Some(v.trim().to_string());
            }
        }
    }
    if len > MAX_BODY {
        return None;
    }
    let mut body = vec![0; len];
    reader.read_exact(&mut body).ok()?;
    let path = target.split('?').next().unwrap_or("").to_string();
    Some(Request { method, path, auth, body })
}

fn respond(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!("HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", body.len());
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)
}

/// Claude Code: the `--mcp-config` file for one session (HTTP server with its bearer token).
pub fn claude_config(access: &McpAccess) -> Value {
    json!({ "mcpServers": { "cockpit": { "type": "http", "url": access.url, "headers": { "Authorization": format!("Bearer {}", access.token) } } } })
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_waiting_note_goes_with_the_next_tool_and_holds_stop_only_when_urgent() {
        let n = HookNote { ids: vec!["a".into()], text: "📬 Kai: ja".into(), at_stop: false };
        assert_eq!(note_answer("PostToolUse", &n).unwrap()["hookSpecificOutput"]["additionalContext"], json!("📬 Kai: ja"));
        assert!(note_answer("Stop", &n).is_none());
        assert!(note_answer("PreToolUse", &n).is_none());
        let urgent = HookNote { at_stop: true, ..n };
        assert_eq!(note_answer("Stop", &urgent).unwrap(), json!({ "decision": "block", "reason": "📬 Kai: ja" }));
        let m = Mcp::default();
        assert!(!m.hook_note("s1", urgent.clone()), "no hook route: not taken");
        m.hooks.lock().insert("s1".into(), HookRoute { run_dir: std::env::temp_dir(), details: false, approvals: None });
        assert!(m.hook_note("s1", urgent));
        // a second one before the first was taken: both go, neither is lost
        assert!(m.hook_note("s1", HookNote { ids: vec!["b".into()], text: "📬 Mira: nein".into(), at_stop: false }));
        let both = m.notes.lock().get("s1").cloned().unwrap();
        assert_eq!((both.ids, both.text.as_str(), both.at_stop), (vec!["a".to_string(), "b".to_string()], "📬 Kai: ja\n\n📬 Mira: nein", true));
        assert!(m.note_for("s1", br#"{"hook_event_name":"PreToolUse"}"#).is_none());
        assert!(m.note_for("s1", br#"{"hook_event_name":"PostToolUse","agent_id":"h1","agent_type":"helper"}"#).is_none(), "not to a helper");
        assert!(m.note_for("s1", br#"{"hook_event_name":"PostToolUse"}"#).is_some());
        assert!(m.note_for("s1", br#"{"hook_event_name":"PostToolUse"}"#).is_none(), "delivered once");
        assert!(m.hook_note_clear("s1").is_empty());
        // the page loaded anew hands over what waits once more: it is there once
        let note = |ids: &[&str], text: &str| HookNote { ids: ids.iter().map(|s| s.to_string()).collect(), text: text.into(), at_stop: false };
        m.hook_note("s1", note(&["a"], "eins"));
        m.hook_note("s1", note(&["a", "b"], "eins zwei"));
        assert_eq!(m.notes.lock()["s1"], note(&["a", "b"], "eins zwei"));
        assert_eq!(m.hook_note_clear("s1"), ["a", "b"]);
    }

    use super::*;

    /// The server is one for the whole process: tests that set its tool list run one after another.
    static TOOLS: std::sync::Mutex<()> = std::sync::Mutex::new(());
    fn tools_held() -> std::sync::MutexGuard<'static, ()> {
        TOOLS.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn post(port: u16, token: &str, body: &str) -> (String, String) {
        post_to(port, "/mcp", token, body)
    }

    fn post_to(port: u16, path: &str, token: &str, body: &str) -> (String, String) {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let req = format!("POST {path} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len());
        s.write_all(req.as_bytes()).unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        let (head, body) = out.split_once("\r\n\r\n").unwrap();
        (head.lines().next().unwrap().to_string(), body.to_string())
    }

    #[test]
    fn speaks_json_rpc_and_guards_with_a_token() {
        let _held = tools_held();
        let m = get();
        *m.tools.lock() = vec![json!({ "name": "board_read", "description": "d", "inputSchema": { "type": "object" } })];
        let access = m.issue_token("test-session").unwrap();
        assert_eq!(m.issue_token("test-session").unwrap().token, access.token, "same session, same token");
        let port: u16 = access.url.split(':').nth(2).unwrap().trim_end_matches("/mcp").parse().unwrap();

        let (status, _) = post(port, "wrong", r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#);
        assert!(status.contains("401"));

        let (status, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}"#);
        assert!(status.contains("200"));
        let v: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(v["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(v["result"]["serverInfo"]["name"], "cockpit");

        let (status, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#);
        assert!(status.contains("202") && body.is_empty());

        let (_, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
        assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["result"]["tools"][0]["name"], "board_read");

        let (_, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"nope"}}"#);
        assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["error"]["code"], -32602);

        // no window in a test: a known tool answers with a clear error instead of hanging
        let (_, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"board_read","arguments":{}}}"#);
        let v: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(v["result"]["isError"], true);
    }

    #[test]
    fn whoever_listens_hears_that_the_tools_changed() {
        let _held = tools_held();
        let m = get();
        let (a, b) = (m.issue_token("test-ear").unwrap(), m.issue_token("test-other").unwrap());
        let port: u16 = a.url.split(':').nth(2).unwrap().trim_end_matches("/mcp").parse().unwrap();
        let ear = |token: &str| {
            let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
            s.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            s.write_all(format!("GET /mcp HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {token}\r\nAccept: text/event-stream\r\n\r\n").as_bytes()).unwrap();
            let mut r = BufReader::new(s);
            let mut head = String::new();
            while !head.ends_with(": ok\n\n") {
                assert!(r.read_line(&mut head).unwrap() > 0, "{head}");
            }
            assert!(head.contains("200 OK") && head.contains("text/event-stream"));
            r
        };
        let (mut one, mut two) = (ear(&a.token), ear(&b.token));
        while m.streams.lock().iter().filter(|(w, _)| w.starts_with("test-")).count() < 2 {
            std::thread::sleep(Duration::from_millis(5));
        }
        m.tools_changed(Some("test-other"));
        m.tools_changed(Some("test-ear"));
        let mut line = String::new();
        one.read_line(&mut line).unwrap();
        assert!(line.contains("notifications/tools/list_changed"));
        line.clear();
        two.read_line(&mut line).unwrap();
        assert!(line.contains("list_changed"));
        assert!(two.buffer().iter().all(|c| *c == b'\n'), "told once, not for the other one");
    }

    #[test]
    fn a_crew_agent_sees_and_calls_only_its_tools() {
        let _held = tools_held();
        let m = get();
        *m.tools.lock() = ["board_read", "card_add", "act"].iter().map(|n| json!({ "name": n, "description": "d", "inputSchema": { "type": "object" } })).collect();
        m.scope("test-crew", &["board_read".to_string(), "card_add".to_string()]);
        let access = m.issue_token("test-crew").unwrap();
        let port: u16 = access.url.split(':').nth(2).unwrap().trim_end_matches("/mcp").parse().unwrap();
        let (_, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#);
        let names: Vec<String> = serde_json::from_str::<Value>(&body).unwrap()["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect();
        assert_eq!(names, vec!["board_read", "card_add"]);
        let (_, body) = post(port, &access.token, r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"act","arguments":{}}}"#);
        assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["error"]["code"], -32602, "outside its scope: unknown to it");
        // the operator (no scope) still has everything
        assert!(m.allowed("test-operator", "act"));
        m.scope("test-crew", &[]);
        assert!(m.allowed("test-crew", "act"), "an empty scope means all tools again");
    }

    #[test]
    fn hook_events_land_cleaned_in_the_session_log_and_answer_empty() {
        let dir = tempfile::tempdir().unwrap();
        let m = get();
        let access = m.hook_route("test-hooks", dir.path().to_path_buf(), false).unwrap();
        assert!(access.url.ends_with("/hook"));
        let port: u16 = access.url.split(':').nth(2).unwrap().trim_end_matches("/hook").parse().unwrap();
        let ev = r#"{"hook_event_name":"UserPromptSubmit","session_id":"s1","prompt":"my secret prompt"}"#;

        let (status, _) = post_to(port, "/hook", "wrong", ev);
        assert!(status.contains("401"), "no token, no entry");
        let other = m.issue_token("test-no-hooks").unwrap();
        let (status, _) = post_to(port, "/hook", &other.token, ev);
        assert!(status.contains("404"), "a session without hooks");

        let (status, body) = post_to(port, "/hook", &access.token, ev);
        assert!(status.contains("200") && body.is_empty(), "empty 2xx: the CLI goes on as without the hook");
        let (status, _) = post_to(port, "/hook", &access.token, r#"{"hook_event_name":"PermissionRequest","tool_name":"WebSearch","tool_input":{"query":"q"}}"#);
        assert!(status.contains("200"));
        let log = std::fs::read_to_string(dir.path().join("events.jsonl")).unwrap();
        let lines: Vec<Value> = log.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["hook_event_name"], "UserPromptSubmit");
        assert!(!log.contains("secret"), "cleaned like the command hook");
        assert_eq!(lines[1]["tool_name"], "WebSearch");
        assert!(lines[0]["ts"].is_i64());
    }

    #[test]
    fn tool_results_carry_text_and_pictures() {
        let r = as_tool_result(&json!({ "text": "ok", "image": "AAAA" }));
        assert_eq!(r["content"][0]["text"], "ok");
        assert_eq!(r["content"][1]["mimeType"], "image/png");
        assert_eq!(r["isError"], false);
        assert_eq!(as_tool_result(&json!({ "text": { "a": 1 }, "isError": true }))["content"][0]["text"], r#"{"a":1}"#);
        let c = claude_config(&McpAccess { url: "http://127.0.0.1:1/mcp".into(), token: "t".into() });
        assert_eq!(c["mcpServers"]["cockpit"]["headers"]["Authorization"], "Bearer t");
    }
}
