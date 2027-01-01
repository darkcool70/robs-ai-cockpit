//! What a CLI would ask in its terminal before an agent can begin, settled before it starts.
//!
//! Claude Code and Codex ask whether they may work in a folder, which of a project's MCP servers to
//! use, and a few things on their first start. Those questions belong to the user – but once, in the
//! cockpit, in plain words, and not in a terminal for every single agent. So: the window asks
//! (`session_needs`), the answer is kept here (`session_allow`), and each start tells the CLI:
//! - Claude: the folder's trust in the profile's own `.claude.json`, as its docs describe it; the MCP
//!   servers in the session's `--settings`
//! - Codex: the folder's trust for this run (`-c projects=…`); its config.toml is never touched
//!
//! Nothing is allowed that the user has not allowed: what nobody answered stays a question.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::State;

use crate::cli::{AccountEnv, Provider};
use crate::commands::AppState;
use crate::db::Db;
use crate::error::{AppError, AppResult};
use crate::{paths, store};

const FOLDERS: &str = "readyFolders";
const TOOLS: &str = "readyTools";

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Needs {
    /// folders nobody has allowed agents to work in yet
    pub folders: Vec<String>,
    /// the project's MCP servers nobody has decided about, and where they are written down
    pub tools: Vec<Tool>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Tool {
    pub name: String,
    /// the command or address behind it, as the project writes it
    pub runs: String,
    pub file: String,
}

fn key(p: &Path) -> String {
    let s = paths::normalize(p).to_string_lossy().replace('\\', "/");
    let s = s.trim_start_matches("//?/").trim_end_matches('/').to_string();
    // a drive alone keeps its slash: „C:“ would be another place
    if s.ends_with(':') { s + "/" } else { s }
}

fn same(a: &str, b: &str) -> bool {
    if cfg!(windows) { a.to_lowercase() == b.to_lowercase() } else { a == b }
}

fn within(p: &str, dir: &str) -> bool {
    let (p, dir) = if cfg!(windows) { (p.to_lowercase(), dir.to_lowercase()) } else { (p.to_string(), dir.to_string()) };
    p == dir || p.strip_prefix(dir.trim_end_matches('/')).is_some_and(|r| r.starts_with('/'))
}

/// The repository a linked worktree belongs to (its `.git` is a file that says where).
fn main_repo(dir: &Path) -> Option<PathBuf> {
    let top = dir.ancestors().find(|d| d.join(".git").exists())?;
    let text = std::fs::read_to_string(top.join(".git")).ok()?;
    let git = PathBuf::from(text.trim().strip_prefix("gitdir:")?.trim());
    let git = if git.is_absolute() { git } else { top.join(git) };
    let trees = git.parent().filter(|p| p.file_name().is_some_and(|n| n == "worktrees"))?;
    // both must point at each other: a folder cannot claim to belong to a repository it does not
    let back = std::fs::read_to_string(git.join("gitdir")).ok()?;
    if !same(&key(Path::new(back.trim())), &key(&top.join(".git"))) {
        return None;
    }
    Some(trees.parent()?.parent()?.to_path_buf())
}

/// A folder that brings settings of its own (they can pre-approve tools or run commands): a yes to a
/// folder above does not cover it, as in Claude Code itself.
fn brings_settings(dir: &Path) -> bool {
    [".claude/settings.json", ".claude/settings.local.json", ".codex/config.toml"].iter().any(|f| dir.join(f).is_file())
}

/// Whether the user has allowed this folder, by what the cockpit keeps and what the CLIs know.
fn allowed(dir: &str, yes: &[String]) -> bool {
    let p = Path::new(dir);
    let k = key(p);
    // the cockpit's own folders hold only what it wrote there
    if within(&k, &key(&paths::root())) {
        return true;
    }
    let exact = brings_settings(p);
    // a yes to the home folder or a whole drive is no yes to everything in it
    let wide = |y: &str| same(y, &key(&paths::home())) || Path::new(y).parent().is_none();
    let hit = |k: &str| yes.iter().any(|y| if exact || wide(y) { same(k, y) } else { within(k, y) });
    hit(&k) || main_repo(p).is_some_and(|m| yes.iter().any(|y| same(&key(&m), y) || (!wide(y) && within(&key(&m), y))))
}

fn claude_file(acc: &AccountEnv) -> PathBuf {
    if acc.uses_default_dir() { paths::home().join(".claude.json") } else { Path::new(acc.config_dir).join(".claude.json") }
}

fn read_json(f: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(f).ok()?).ok()
}

/// The folders a CLI profile already trusts: the user said yes there.
fn known_to(acc: &AccountEnv) -> Vec<String> {
    match acc.provider {
        Provider::Claude => read_json(&claude_file(acc))
            .and_then(|v| {
                let p = v.get("projects")?.as_object()?;
                Some(p.iter().filter(|(_, x)| x["hasTrustDialogAccepted"] == json!(true)).map(|(k, _)| key(Path::new(k))).collect())
            })
            .unwrap_or_default(),
        Provider::Codex => std::fs::read_to_string(Path::new(acc.config_dir).join("config.toml")).map(|t| codex_trusted(&t)).unwrap_or_default(),
        _ => Vec::new(),
    }
}

/// `[projects.'C:\x']` / `[projects."C:\\x"]` followed by `trust_level = "trusted"`.
fn codex_trusted(toml: &str) -> Vec<String> {
    let mut at: Option<String> = None;
    let mut out = Vec::new();
    for l in toml.lines().map(str::trim) {
        if l.starts_with('[') {
            at = l.strip_prefix("[projects.").and_then(|r| r.strip_suffix(']')).and_then(|r| {
                if let Some(x) = r.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')) {
                    return Some(x.to_string());
                }
                serde_json::from_str::<String>(r).ok()
            });
        } else if let Some(dir) = &at {
            let yes = l.split_once('=').is_some_and(|(k, v)| k.trim() == "trust_level" && v.trim().trim_matches(['"', '\'']) == "trusted");
            if yes {
                out.push(key(Path::new(dir)));
            }
        }
    }
    out
}

fn kept(db: &Db) -> (Vec<String>, Value) {
    let c = db.0.lock();
    let get = |k| store::get_setting(&c, k).ok().flatten();
    let folders = get(FOLDERS).and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
    (folders, get(TOOLS).unwrap_or_else(|| json!({})))
}

/// The `.mcp.json` files Claude Code reads for a folder: its own, and those of the folders above.
fn mcp_files(cwd: &Path) -> Vec<PathBuf> {
    cwd.ancestors().map(|d| d.join(".mcp.json")).filter(|f| f.is_file()).collect()
}

fn servers(f: &Path) -> Vec<(String, String)> {
    let Some(v) = read_json(f) else { return Vec::new() };
    let Some(list) = v.get("mcpServers").and_then(Value::as_object) else { return Vec::new() };
    list.iter()
        .map(|(n, x)| {
            let args = x["args"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" ")).unwrap_or_default();
            let runs = x["url"].as_str().map(str::to_string).unwrap_or_else(|| format!("{} {args}", x["command"].as_str().unwrap_or_default()));
            (n.clone(), runs.trim().chars().take(200).collect())
        })
        .collect()
}

/// A yes counts for what stood there then: the same name with another command is a new question.
fn mark(runs: &str, name: &str) -> String {
    format!("{name}\n{runs}")
}

/// What the profile itself has on record about a folder's servers: (yes, no, yes to all).
fn claude_says(acc: &AccountEnv, cwd: &Path) -> (Vec<String>, Vec<String>, bool) {
    let list = |v: &Value, k: &str| v[k].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect::<Vec<_>>()).unwrap_or_default();
    let mut all = (Vec::new(), Vec::new(), false);
    let conf = read_json(&claude_file(acc));
    let here = conf.as_ref().and_then(|v| v.get("projects")?.as_object()?.iter().find(|(k, _)| same(&key(Path::new(k)), &key(cwd))).map(|(_, x)| x.clone()));
    let local = read_json(&cwd.join(".claude").join("settings.local.json"));
    for v in [here, local].iter().flatten() {
        all.0.extend(list(v, "enabledMcpjsonServers"));
        all.1.extend(list(v, "disabledMcpjsonServers"));
        all.2 |= v["enableAllProjectMcpServers"] == json!(true);
    }
    all
}

/// (allowed, not allowed or not answered, the unanswered ones)
fn tools_for(acc: &AccountEnv, cwd: &Path, kept: &Value) -> (Vec<String>, Vec<String>, Vec<Tool>) {
    let (mut on, mut off, mut open) = (Vec::new(), Vec::new(), Vec::new());
    let (yes, no, all) = claude_says(acc, cwd);
    for f in mcp_files(cwd) {
        let fk = key(&f);
        for (name, runs) in servers(&f) {
            if on.contains(&name) || off.contains(&name) {
                continue;
            }
            match kept[&fk][mark(&runs, &name)].as_bool() {
                Some(true) => on.push(name),
                Some(false) => off.push(name),
                None if no.contains(&name) => off.push(name),
                None if all || yes.contains(&name) => on.push(name),
                None => {
                    off.push(name.clone());
                    open.push(Tool { name, runs, file: fk.clone() });
                }
            }
        }
    }
    (on, off, open)
}

fn profiles(db: &Db) -> Vec<(Provider, String)> {
    let list = store::list_accounts(&db.0.lock()).unwrap_or_default();
    list.into_iter().filter_map(|a| Some((Provider::parse(&a.provider)?, a.config_dir))).collect()
}

fn yes_list(db: &Db, folders: &[String]) -> Vec<String> {
    let mut yes: Vec<String> = folders.iter().map(|f| key(Path::new(f))).collect();
    for (provider, dir) in profiles(db) {
        yes.extend(known_to(&AccountEnv { provider, config_dir: &dir }));
    }
    yes
}

/// The folders a session works in: its own, and the ones added to it.
fn folders_of(cwd: &str, add_dirs: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for d in std::iter::once(cwd).chain(add_dirs.iter().map(|d| d.trim())).filter(|d| !d.is_empty()) {
        if !out.iter().any(|o| same(&key(Path::new(o)), &key(Path::new(d)))) {
            out.push(d.to_string());
        }
    }
    out
}

pub fn needs(db: &Db, acc: &AccountEnv, cwd: &str, add_dirs: &[String]) -> Needs {
    if !matches!(acc.provider, Provider::Claude | Provider::Codex) {
        return Needs::default();
    }
    let (folders, tools) = kept(db);
    let yes = yes_list(db, &folders);
    Needs {
        // the repository rather than one of its many worktrees: asked once for all of them
        folders: folders_of(cwd, add_dirs).into_iter().filter(|d| !allowed(d, &yes)).map(|d| main_repo(Path::new(&d)).map(|m| m.to_string_lossy().into_owned()).unwrap_or(d)).collect(),
        tools: if acc.provider == Provider::Claude { tools_for(acc, Path::new(cwd), &tools).2 } else { Vec::new() },
    }
}

/// What a start passes on to the CLI.
#[derive(Debug, Default, PartialEq)]
pub struct Start {
    /// every folder is allowed: a folder question that still shows up may be answered with yes
    pub folders_ok: bool,
    /// into the session's `--settings` (Claude)
    pub settings: Map<String, Value>,
    /// more arguments (Codex)
    pub args: Vec<String>,
}

/// `own`: folders the cockpit adds itself. `full`: full access – the cockpit's own dialog asked before.
pub fn at_start(db: &Db, acc: &AccountEnv, cwd: &str, add_dirs: &[String], own: &[String], full: bool) -> Start {
    let mut out = Start::default();
    if !matches!(acc.provider, Provider::Claude | Provider::Codex) {
        return out;
    }
    let (folders, tools) = kept(db);
    let yes = yes_list(db, &folders);
    let dirs = folders_of(cwd, add_dirs);
    let ok: Vec<&String> = dirs.iter().filter(|d| allowed(d, &yes)).collect();
    out.folders_ok = ok.len() == dirs.len();
    if acc.provider == Provider::Codex {
        // a literal string in TOML: a path with a quote in it cannot be one (then its question is answered)
        let list: Vec<String> = ok.iter().flat_map(|d| [Some(d.to_string()), main_repo(Path::new(d)).map(|m| m.to_string_lossy().into_owned())]).flatten()
            .map(|d| d.replace('/', std::path::MAIN_SEPARATOR_STR)).filter(|d| !d.contains('\'')).map(|d| format!("'{d}'={{trust_level='trusted'}}")).collect();
        if !list.is_empty() {
            out.args = vec!["-c".into(), format!("projects={{{}}}", list.join(","))];
        }
        return out;
    }
    let want: Vec<String> = ok.into_iter().chain(own).map(|d| key(Path::new(d))).collect();
    if let Err(e) = prepare_claude(&claude_file(acc), &want) {
        // not written: the CLI asks, and the monitor gives the user's answer
        eprintln!("ready: {e}");
    }
    let (on, off, _) = tools_for(acc, Path::new(cwd), &tools);
    if !on.is_empty() {
        out.settings.insert("enabledMcpjsonServers".into(), json!(on));
    }
    if !off.is_empty() {
        out.settings.insert("disabledMcpjsonServers".into(), json!(off));
    }
    if full {
        out.settings.insert("skipDangerousModePermissionPrompt".into(), json!(true));
    }
    out
}

/// The profile knows its theme and these folders. Only missing entries are added; a file that cannot
/// be read is left alone.
fn prepare_claude(file: &Path, folders: &[String]) -> std::io::Result<()> {
    let bad = |m: &str| std::io::Error::other(m.to_string());
    let missing = |v: &Value| {
        let p = v["projects"].as_object();
        let knows = |d: &String| p.is_some_and(|p| p.iter().any(|(k, x)| same(&key(Path::new(k)), d) && x["hasTrustDialogAccepted"] == json!(true)));
        v["hasCompletedOnboarding"] != json!(true) || folders.iter().any(|d| !knows(d))
    };
    let read = || -> std::io::Result<Value> {
        match std::fs::read(file) {
            Ok(b) => serde_json::from_slice::<Value>(&b).ok().filter(Value::is_object).ok_or_else(|| bad("the profile's .claude.json is not readable")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
            Err(e) => Err(e),
        }
    };
    if !missing(&read()?) {
        return Ok(());
    }
    // the lock Claude Code itself takes for this file (a folder beside it)
    let lock = PathBuf::from(format!("{}.lock", file.to_string_lossy()));
    let _held = Lock::take(&lock)?;
    let mut v = read()?;
    if !missing(&v) {
        return Ok(());
    }
    let o = v.as_object_mut().ok_or_else(|| bad("not an object"))?;
    o.insert("hasCompletedOnboarding".into(), json!(true));
    o.entry("theme").or_insert(json!("dark"));
    let p = o.entry("projects").or_insert(json!({})).as_object_mut().ok_or_else(|| bad("projects is not an object"))?;
    for d in folders {
        let k = p.keys().find(|k| same(&key(Path::new(k)), d)).cloned().unwrap_or_else(|| d.clone());
        if let Some(x) = p.entry(k).or_insert(json!({})).as_object_mut() {
            x.insert("hasTrustDialogAccepted".into(), json!(true));
        }
    }
    let tmp = PathBuf::from(format!("{}.cockpit-{}", file.to_string_lossy(), std::process::id()));
    std::fs::write(&tmp, serde_json::to_vec_pretty(&v)?)?;
    std::fs::rename(&tmp, file).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })
}

struct Lock(PathBuf);
impl Lock {
    fn take(dir: &Path) -> std::io::Result<Lock> {
        if let Some(p) = dir.parent() {
            std::fs::create_dir_all(p)?;
        }
        for _ in 0..40 {
            match std::fs::create_dir(dir) {
                Ok(()) => return Ok(Lock(dir.to_path_buf())),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    // left behind by a process that is gone
                    let old = std::fs::metadata(dir).and_then(|m| m.modified()).is_ok_and(|t| SystemTime::now().duration_since(t).is_ok_and(|d| d > Duration::from_secs(20)));
                    if old {
                        let _ = std::fs::remove_dir(dir);
                    } else {
                        std::thread::sleep(Duration::from_millis(50));
                    }
                }
                Err(e) => return Err(e),
            }
        }
        Err(std::io::Error::other("the profile's .claude.json is busy"))
    }
}
impl Drop for Lock {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir(&self.0);
    }
}

fn of_session(state: &AppState, id: &str) -> AppResult<Option<(Provider, String, String, Vec<String>)>> {
    let c = state.db.0.lock();
    let s = store::get_session(&c, id)?;
    let Some(acc) = s.account_id.as_deref().map(|a| store::get_account(&c, a)).transpose()? else { return Ok(None) };
    Ok(Provider::parse(&acc.provider).map(|p| (p, acc.config_dir, s.cwd, s.options.add_dirs)))
}

/// What the user still has to say before this session can begin without a question in its terminal.
#[tauri::command(async)]
pub fn session_needs(state: State<AppState>, id: String) -> AppResult<Needs> {
    Ok(match of_session(&state, &id)? {
        Some((provider, dir, cwd, add)) => needs(&state.db, &AccountEnv { provider, config_dir: &dir }, &cwd, &add),
        None => Needs::default(),
    })
}

/// The user's answer: these folders, and yes or no for each of the project's servers that was asked
/// about. It is taken only for what this session really needs.
#[tauri::command(async)]
pub fn session_allow(state: State<AppState>, id: String, folders: Vec<String>, tools: BTreeMap<String, bool>) -> AppResult<()> {
    let Some((provider, dir, cwd, add)) = of_session(&state, &id)? else { return Ok(()) };
    let asked = needs(&state.db, &AccountEnv { provider, config_dir: &dir }, &cwd, &add);
    let (mut yes, mut kept_tools) = kept(&state.db);
    for f in asked.folders.iter().filter(|f| folders.contains(f)) {
        yes.push(key(Path::new(f)));
    }
    if !kept_tools.is_object() {
        kept_tools = json!({});
    }
    for t in &asked.tools {
        if let Some(on) = tools.get(&t.name) {
            if !kept_tools[&t.file].is_object() {
                kept_tools[&t.file] = json!({});
            }
            kept_tools[&t.file][mark(&t.runs, &t.name)] = json!(on);
        }
    }
    let c = state.db.0.lock();
    store::set_setting(&c, FOLDERS, &json!(yes))?;
    store::set_setting(&c, TOOLS, &kept_tools)?;
    store::audit(&c, "user", "session.allow", &json!({ "folders": folders, "tools": tools }))?;
    Ok(())
}

/// The makers' own installers: Claude Code's script (needs nothing else), Codex as an npm package.
fn installer(provider: Provider, npm: bool) -> Result<Vec<&'static str>, String> {
    match provider {
        Provider::Claude if cfg!(windows) => Ok(vec!["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"]),
        Provider::Claude => Ok(vec!["bash", "-c", "curl -fsSL https://claude.ai/install.sh | bash"]),
        Provider::Codex if !npm => Err("Codex needs Node.js first (nodejs.org)".into()),
        Provider::Codex if cfg!(windows) => Ok(vec!["cmd.exe", "/c", "npm", "install", "-g", "@openai/codex"]),
        Provider::Codex => Ok(vec!["npm", "install", "-g", "@openai/codex"]),
        _ => Err("This one is installed from its maker's page".into()),
    }
}

/// „Installieren“ in the first steps: pressed by the user, who was told what is fetched from where.
#[tauri::command]
pub async fn cli_install(provider: String) -> AppResult<()> {
    let p = Provider::parse(&provider).ok_or_else(|| AppError::invalid("bad provider"))?;
    let line = installer(p, which::which("npm").is_ok()).map_err(AppError::invalid)?;
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut c = std::process::Command::new(line[0]);
        c.args(&line[1..]).stdin(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        c.output()
    })
    .await
    .map_err(|e| AppError::invalid(e.to_string()))??;
    if out.status.success() {
        return Ok(());
    }
    let text = format!("{}\n{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
    let last: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    Err(AppError::invalid(format!("The installation did not finish: {}", last[last.len().saturating_sub(3)..].join(" · "))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ready-{n}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_folder_covers_what_is_below_it_but_not_its_neighbour() {
        let d = tmp("in");
        let (a, sub) = (d.join("app"), d.join("app").join("src"));
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(d.join("app2")).unwrap();
        let yes = [key(&a)];
        let is = |p: &Path| allowed(&p.to_string_lossy(), &yes);
        assert!(is(&a) && is(&sub) && !is(&d.join("app2")) && !is(&d));
        // settings of its own below: asked for itself
        std::fs::create_dir_all(sub.join(".claude")).unwrap();
        std::fs::write(sub.join(".claude/settings.json"), "{}").unwrap();
        assert!(!is(&sub));
        assert!(allowed(&sub.to_string_lossy(), &[key(&sub)]));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_worktree_belongs_to_its_repository_only_when_both_say_so() {
        let d = tmp("wt");
        let (repo, tree) = (d.join("repo"), d.join("elsewhere"));
        let git = repo.join(".git/worktrees/one");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::create_dir_all(&tree).unwrap();
        std::fs::write(tree.join(".git"), format!("gitdir: {}\n", git.to_string_lossy().replace('\\', "/"))).unwrap();
        let yes = [key(&repo)];
        assert!(!allowed(&tree.to_string_lossy(), &yes), "it only claims to");
        std::fs::write(git.join("gitdir"), format!("{}\n", tree.join(".git").to_string_lossy().replace('\\', "/"))).unwrap();
        assert!(allowed(&tree.to_string_lossy(), &yes));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn claude_learns_the_folders_and_keeps_everything_else() {
        let d = tmp("cl");
        let f = d.join(".claude.json");
        std::fs::write(&f, r#"{"oauthAccount":{"x":1},"theme":"light","projects":{"C:/Alt":{"allowedTools":["a"]},"C:/b":{"hasTrustDialogAccepted":true}}}"#).unwrap();
        let alt = if cfg!(windows) { "c:/alt" } else { "C:/Alt" };
        prepare_claude(&f, &[alt.into(), "C:/neu".into()]).unwrap();
        let v = read_json(&f).unwrap();
        assert_eq!(v["oauthAccount"]["x"], 1);
        assert_eq!(v["theme"], "light");
        assert_eq!(v["projects"]["C:/Alt"], json!({ "allowedTools": ["a"], "hasTrustDialogAccepted": true }));
        assert_eq!(v["projects"]["C:/neu"]["hasTrustDialogAccepted"], true);
        assert_eq!(v["projects"].as_object().unwrap().len(), 3);
        // nothing missing: the file stays as it is, byte for byte
        let before = std::fs::read(&f).unwrap();
        prepare_claude(&f, &["C:/neu".into()]).unwrap();
        assert_eq!(std::fs::read(&f).unwrap(), before);
        // not readable: left alone
        std::fs::write(&f, "{ kaputt").unwrap();
        assert!(prepare_claude(&f, &["C:/x".into()]).is_err());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{ kaputt");
        assert!(!d.join(".claude.json.lock").exists());
        // a new profile
        let n = d.join("neu/.claude.json");
        prepare_claude(&n, &["C:/x".into()]).unwrap();
        assert_eq!(read_json(&n).unwrap()["hasCompletedOnboarding"], true);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn installers_come_from_their_makers() {
        assert!(installer(Provider::Claude, false).unwrap().last().unwrap().contains("https://claude.ai/install."));
        assert_eq!(installer(Provider::Codex, true).unwrap().last(), Some(&"@openai/codex"));
        assert!(installer(Provider::Codex, false).unwrap_err().contains("Node.js"));
        assert!(installer(Provider::Custom, true).is_err());
    }

    #[test]
    fn many_starts_at_once_lose_nothing() {
        let d = tmp("many");
        let f = d.join(".claude.json");
        std::thread::scope(|s| {
            for i in 0..8 {
                let f = &f;
                s.spawn(move || prepare_claude(f, &[format!("C:/p{i}")]).unwrap());
            }
        });
        assert_eq!(read_json(&f).unwrap()["projects"].as_object().unwrap().len(), 8);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn codex_config_is_read_for_its_trusted_folders() {
        let t = "model = \"x\"\n[projects.'C:\\eins']\ntrust_level = \"trusted\"\n[projects.\"C:\\\\zwei\"]\ntrust_level = \"untrusted\"\n[projects.\"/drei\"]\ntrust_level='trusted'\n[mcp]\ntrust_level = \"trusted\"\n";
        let want: Vec<String> = ["C:\\eins", "/drei"].iter().map(|p| key(Path::new(p))).collect();
        assert_eq!(codex_trusted(t), want);
    }

    #[test]
    fn the_projects_servers_are_off_until_someone_says_yes() {
        let d = tmp("mcp");
        let (cfg, w) = (d.join("cfg"), d.join("w"));
        std::fs::create_dir_all(&cfg).unwrap();
        std::fs::create_dir_all(&w).unwrap();
        let f = w.join(".mcp.json");
        std::fs::write(&f, r#"{"mcpServers":{"a":{"command":"npx","args":["-y","a"]},"b":{"url":"https://b"}}}"#).unwrap();
        let dir = cfg.to_string_lossy().into_owned();
        let acc = AccountEnv { provider: Provider::Claude, config_dir: &dir };
        let (on, off, open) = tools_for(&acc, &w, &json!({}));
        assert!(on.is_empty() && off.len() == 2);
        assert_eq!(open[0].runs, "npx -y a");
        let mut kept = json!({});
        kept[key(&f)] = json!({ mark("npx -y a", "a"): true, mark("https://alt", "b"): true });
        let (on, off, open) = tools_for(&acc, &w, &kept);
        assert_eq!((on, off, open.len()), (vec!["a".to_string()], vec!["b".to_string()], 1), "b has another address now: asked again");
        // said in the CLI before
        std::fs::write(cfg.join(".claude.json"), json!({ "projects": { key(&w): { "enabledMcpjsonServers": ["b"] } } }).to_string()).unwrap();
        assert_eq!(tools_for(&acc, &w, &kept).0.len(), 2);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
