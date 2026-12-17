//! Dev servers started by agents: what an assistant leaves running in the background
//! (`python -m http.server`, `npm run dev` ...) is listed, can be stopped and goes with the session.
//!
//! "Belongs to a session" = the owning process is a descendant of the root process of a running
//! session (PTY child). The cockpit's job object is shared by every process the cockpit starts
//! (speech server too), so job membership says nothing about the session; the parent chain does.
//!
//! Agents often start a server detached – `(python -m http.server 5173 &)` – and the shell in
//! between ends at once, so the chain breaks; the `python` of the Python Install Manager (a store
//! app) even leaves the cockpit's job. Such an *orphaned* server still counts as the session's when
//! all of this holds (`adopted`): the head of its chain has no living parent, started after the
//! session, runs in the session's folder, and no process of its family shows a window (so a
//! `code .` or a browser the user opened from there is never touched). Only listening processes
//! are adopted. Everything else is never listed and never stopped.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use tauri::State;

use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use crate::store;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listener {
    pub port: u16,
    pub pid: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    /// creation time (FILETIME ticks), 0 = unknown (a process the cockpit may not open)
    pub created: u64,
}

/// Windows reuses process ids and never updates a parent id: a process only counts as the child of
/// `parent` when both start times are known and the child started after it — otherwise a stranger
/// whose long-gone parent had the same number would pass as part of a session.
fn linked(child: &Proc, parent: &Proc) -> bool {
    child.created != 0 && parent.created != 0 && child.created >= parent.created
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DevServer {
    pub port: u16,
    pub pid: u32,
    pub name: String,
    pub session_id: Option<String>,
    pub session_name: Option<String>,
    pub url: String,
}

// ---------- pure parts ----------

/// Port of a `http(s)://localhost|127.0.0.1|[::1]:<port>` URL.
pub fn local_url_port(url: &str) -> Option<u16> {
    let t = url.trim();
    let rest = t.strip_prefix("http://").or_else(|| t.strip_prefix("https://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    let (host, port) = if let Some(r) = authority.strip_prefix('[') {
        let (h, p) = r.split_once("]:")?;
        (format!("[{h}]"), p)
    } else {
        let (h, p) = authority.rsplit_once(':')?;
        (h.to_string(), p)
    };
    if !matches!(host.to_ascii_lowercase().as_str(), "localhost" | "127.0.0.1" | "[::1]") {
        return None;
    }
    let port: u16 = port.parse().ok()?;
    (port > 0).then_some(port)
}

/// Listening socket on the loopback or any address (IPv4)?
pub fn v4_local_ok(addr: [u8; 4]) -> bool {
    addr[0] == 127 || addr == [0, 0, 0, 0]
}

/// Listening socket on ::1 or :: ?
pub fn v6_local_ok(addr: [u8; 16]) -> bool {
    let mut loopback = [0u8; 16];
    loopback[15] = 1;
    addr == [0u8; 16] || addr == loopback
}

fn u32_at(b: &[u8], off: usize) -> Option<u32> {
    b.get(off..off + 4).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]]))
}

/// The port field of a socket table row holds the port in network byte order in its low 16 bits.
fn port_of(raw: u32) -> u16 {
    u16::from_be((raw & 0xFFFF) as u16)
}

/// Rows of a `GetExtendedTcpTable` buffer (OWNER_PID_LISTENER, IPv4): 4 byte count, 24 byte rows.
pub fn parse_tcp4(buf: &[u8]) -> Vec<Listener> {
    let n = u32_at(buf, 0).unwrap_or(0) as usize;
    let mut out = Vec::new();
    for i in 0..n {
        let o = 4 + i * 24;
        let (Some(addr), Some(port), Some(pid)) = (u32_at(buf, o + 4), u32_at(buf, o + 8), u32_at(buf, o + 20)) else {
            break;
        };
        if v4_local_ok(addr.to_le_bytes()) {
            out.push(Listener { port: port_of(port), pid });
        }
    }
    out
}

/// Same for IPv6: 56 byte rows.
pub fn parse_tcp6(buf: &[u8]) -> Vec<Listener> {
    let n = u32_at(buf, 0).unwrap_or(0) as usize;
    let mut out = Vec::new();
    for i in 0..n {
        let o = 4 + i * 56;
        let Some(addr) = buf.get(o..o + 16) else { break };
        let (Some(port), Some(pid)) = (u32_at(buf, o + 20), u32_at(buf, o + 52)) else { break };
        let mut a = [0u8; 16];
        a.copy_from_slice(addr);
        if v6_local_ok(a) {
            out.push(Listener { port: port_of(port), pid });
        }
    }
    out
}

/// What the orphan rule needs beyond the process list (see the module comment).
pub struct Look<'a> {
    /// The running sessions' folders by root pid.
    pub homes: &'a HashMap<u32, String>,
    /// A process's working directory, read on demand (None = unknown, never adopted).
    pub cwd: &'a dyn Fn(u32) -> Option<String>,
    /// Processes that own a visible window.
    pub windowed: &'a HashSet<u32>,
}

/// Comparable form of a Windows path: lower case, backslashes, no `\\?\` prefix, no trailing slash.
pub fn norm_path(p: &str) -> String {
    let s = p.trim().replace('/', "\\").to_lowercase();
    let s = s.strip_prefix("\\\\?\\").unwrap_or(&s).to_string();
    s.trim_end_matches('\\').to_string()
}

/// `dir` is `home` or lies below it (both normalised; `c:\\proj2` is not inside `c:\\proj`).
fn inside(dir: &str, home: &str) -> bool {
    !home.is_empty() && (dir == home || dir.strip_prefix(home).is_some_and(|r| r.starts_with('\\')))
}

/// The linked chain from `pid` up to its head, `pid` first (None on a cycle or an unknown pid).
fn chain(pid: u32, procs: &HashMap<u32, Proc>) -> Option<Vec<u32>> {
    let mut v = vec![pid];
    let mut cur = procs.get(&pid)?;
    while let Some(parent) = procs.get(&cur.ppid).filter(|q| q.pid != cur.pid && linked(cur, q)) {
        if v.contains(&parent.pid) {
            return None;
        }
        v.push(parent.pid);
        cur = parent;
    }
    Some(v)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Owner {
    /// Below the session's root by the parent chain.
    Chain(u32),
    /// An orphan in the session's folder (see `adopted`).
    Adopted { root: u32 },
}

/// The session an orphaned listening process is adopted by (see the module comment).
fn adopted(pid: u32, procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>, own_pid: u32, look: &Look) -> Option<u32> {
    let chain = chain(pid, procs)?;
    if chain.iter().any(|p| *p == own_pid || roots.contains_key(p)) {
        return None;
    }
    let head = procs.get(chain.last()?)?;
    // cheap tests first: only what started after a running session can be one of its servers
    let after = |r: &u32| roots.contains_key(r) && procs.get(r).is_some_and(|rp| rp.created != 0 && head.created >= rp.created);
    if head.created == 0 || !look.homes.keys().any(after) {
        return None;
    }
    let dir = norm_path(&(look.cwd)(head.pid)?);
    let root = look
        .homes
        .iter()
        .filter(|(r, home)| after(r) && inside(&dir, &norm_path(home)))
        .max_by_key(|(_, home)| home.len())
        .map(|(r, _)| *r)?;
    let mut family = descendants(head.pid, procs);
    family.push(head.pid);
    (!family.iter().any(|p| look.windowed.contains(p))).then_some(root)
}

fn owner(pid: u32, procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>, own_pid: u32, look: &Look) -> Option<Owner> {
    if pid == own_pid || pid == 0 || pid == 4 {
        return None;
    }
    match root_of(pid, procs, roots) {
        Some(root) if root == pid => None, // the agent itself is not a dev server
        Some(root) => Some(Owner::Chain(root)),
        None => adopted(pid, procs, roots, own_pid, look).map(|root| Owner::Adopted { root }),
    }
}

/// Root process of a session that `pid` descends from (the root itself counts as "is the root").
fn root_of(pid: u32, procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>) -> Option<u32> {
    let mut cur = pid;
    let mut seen = HashSet::new();
    while seen.insert(cur) {
        if roots.contains_key(&cur) {
            return Some(cur);
        }
        let child = procs.get(&cur)?;
        if !linked(child, procs.get(&child.ppid)?) {
            return None;
        }
        cur = child.ppid;
    }
    None
}

/// All descendants of `pid` (not `pid` itself), deepest last-found first so children end before parents.
pub fn descendants(pid: u32, procs: &HashMap<u32, Proc>) -> Vec<u32> {
    let mut out = vec![];
    let mut stack = vec![pid];
    let mut seen: HashSet<u32> = HashSet::from([pid]);
    while let Some(p) = stack.pop() {
        let Some(parent) = procs.get(&p) else { continue };
        for q in procs.values().filter(|q| q.ppid == p && linked(q, parent)) {
            if seen.insert(q.pid) {
                out.push(q.pid);
                stack.push(q.pid);
            }
        }
    }
    out.reverse();
    out
}

/// Listening sockets that belong to a session. The cockpit's own process and processes outside
/// every session are left out; one port is listed once (IPv4 + IPv6).
pub fn select_servers(
    listeners: &[Listener],
    procs: &HashMap<u32, Proc>,
    roots: &HashMap<u32, String>,
    own_pid: u32,
    look: &Look,
) -> Vec<DevServer> {
    let mut out: Vec<DevServer> = Vec::new();
    for l in listeners {
        if out.iter().any(|s| s.port == l.port) {
            continue;
        }
        let root = match owner(l.pid, procs, roots, own_pid, look) {
            Some(Owner::Chain(r)) | Some(Owner::Adopted { root: r }) => r,
            None => continue,
        };
        out.push(DevServer {
            port: l.port,
            pid: l.pid,
            name: procs.get(&l.pid).map(|p| p.name.clone()).unwrap_or_default(),
            session_id: roots.get(&root).cloned(),
            session_name: None,
            url: format!("http://localhost:{}", l.port),
        });
    }
    out.sort_by_key(|s| s.port);
    out
}

/// The guard of `dev_server_stop`: Ok(pids to end, children first) only for a process of a
/// session; never the cockpit, never a session's own process. An adopted orphan goes with the
/// wrappers above it up to the head of its chain (`npm`, the shell, the store app's launcher).
pub fn stop_plan(pid: u32, procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>, own_pid: u32, look: &Look) -> Result<Vec<u32>, String> {
    let found = owner(pid, procs, roots, own_pid, look).ok_or_else(|| "not a dev server of a session".to_string())?;
    let mut v = descendants(pid, procs);
    v.push(pid);
    if let Owner::Adopted { .. } = found {
        v.extend(chain(pid, procs).unwrap_or_default().into_iter().skip(1));
    }
    Ok(v)
}

/// Everything that ends with the session of `root` (children first): its descendants and the
/// servers it adopted. Never the root itself (the caller stops it), never anything of another session.
pub fn session_plan(root: u32, listeners: &[Listener], procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>, own_pid: u32, look: &Look) -> Vec<u32> {
    let mut v = descendants(root, procs);
    for l in listeners {
        if owner(l.pid, procs, roots, own_pid, look) == Some(Owner::Adopted { root }) {
            for p in stop_plan(l.pid, procs, roots, own_pid, look).unwrap_or_default() {
                if !v.contains(&p) {
                    v.push(p);
                }
            }
        }
    }
    v
}

// ---------- Windows ----------

#[cfg(windows)]
mod sys {
    use super::*;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::NetworkManagement::IpHelper::{GetExtendedTcpTable, TCP_TABLE_OWNER_PID_LISTENER};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    fn table(af: u32) -> Vec<u8> {
        let mut size: u32 = 0;
        unsafe {
            GetExtendedTcpTable(std::ptr::null_mut(), &mut size, 0, af, TCP_TABLE_OWNER_PID_LISTENER, 0);
            for _ in 0..4 {
                let mut buf = vec![0u8; size as usize + 512];
                let mut len = buf.len() as u32;
                let rc = GetExtendedTcpTable(buf.as_mut_ptr() as _, &mut len, 0, af, TCP_TABLE_OWNER_PID_LISTENER, 0);
                if rc == 0 {
                    return buf;
                }
                size = len;
            }
        }
        Vec::new()
    }

    pub fn listeners() -> Vec<Listener> {
        let mut v = parse_tcp4(&table(2));
        v.extend(parse_tcp6(&table(23)));
        v
    }

    pub fn processes() -> HashMap<u32, Proc> {
        let mut map = HashMap::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return map;
            }
            let mut e: PROCESSENTRY32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snap, &mut e) != 0;
            while ok {
                let end = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                let name = String::from_utf16_lossy(&e.szExeFile[..end]);
                map.insert(e.th32ProcessID, Proc { pid: e.th32ProcessID, ppid: e.th32ParentProcessID, name, created: created(e.th32ProcessID) });
                ok = Process32NextW(snap, &mut e) != 0;
            }
            CloseHandle(snap);
        }
        map
    }

    /// When a process started (0 when it cannot be opened, e.g. a protected system process).
    fn created(pid: u32) -> u64 {
        use windows_sys::Win32::Foundation::FILETIME;
        use windows_sys::Win32::System::Threading::{GetProcessTimes, PROCESS_QUERY_LIMITED_INFORMATION};
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return 0;
            }
            let z = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
            let (mut c, mut x, mut k, mut u) = (z, z, z, z);
            let ok = GetProcessTimes(h, &mut c, &mut x, &mut k, &mut u) != 0;
            CloseHandle(h);
            if ok { ((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64 } else { 0 }
        }
    }

    pub fn terminate(pid: u32) {
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if !h.is_null() {
                TerminateProcess(h, 1);
                CloseHandle(h);
            }
        }
    }

    type Handle = *mut core::ffi::c_void;
    #[link(name = "ntdll", kind = "raw-dylib")]
    unsafe extern "system" {
        fn NtQueryInformationProcess(h: Handle, class: u32, info: *mut core::ffi::c_void, len: u32, ret: *mut u32) -> i32;
    }
    #[link(name = "kernel32", kind = "raw-dylib")]
    unsafe extern "system" {
        fn ReadProcessMemory(h: Handle, base: *const core::ffi::c_void, buf: *mut core::ffi::c_void, size: usize, read: *mut usize) -> i32;
    }

    /// Working directory of another 64-bit process of this user, read from its process parameters
    /// (PEB → RTL_USER_PROCESS_PARAMETERS.CurrentDirectory). None when it cannot be read.
    pub fn cwd(pid: u32) -> Option<String> {
        use windows_sys::Win32::System::Threading::{PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ};
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
            if h.is_null() {
                return None;
            }
            let read = |addr: usize, buf: &mut [u8]| -> bool {
                let mut n = 0usize;
                ReadProcessMemory(h as _, addr as _, buf.as_mut_ptr() as _, buf.len(), &mut n) != 0 && n == buf.len()
            };
            let out = (|| {
                let mut pbi = [0u8; 48]; // PROCESS_BASIC_INFORMATION (x64)
                let mut len = 0u32;
                if NtQueryInformationProcess(h as _, 0, pbi.as_mut_ptr() as _, 48, &mut len) != 0 {
                    return None;
                }
                let peb = usize::from_le_bytes(pbi[8..16].try_into().ok()?);
                let mut p = [0u8; 8];
                if peb == 0 || !read(peb + 0x20, &mut p) {
                    return None; // PEB.ProcessParameters
                }
                let params = usize::from_le_bytes(p);
                let mut us = [0u8; 16]; // CurrentDirectory.DosPath: UNICODE_STRING
                if params == 0 || !read(params + 0x38, &mut us) {
                    return None;
                }
                let bytes = u16::from_le_bytes([us[0], us[1]]) as usize;
                let at = usize::from_le_bytes(us[8..16].try_into().ok()?);
                if bytes == 0 || bytes > 65_534 || at == 0 {
                    return None;
                }
                let mut raw = vec![0u8; bytes];
                if !read(at, &mut raw) {
                    return None;
                }
                let wide: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
                Some(String::from_utf16_lossy(&wide))
            })();
            CloseHandle(h);
            out
        }
    }

    /// Processes that own a visible top-level window.
    pub fn windowed() -> HashSet<u32> {
        use windows_sys::Win32::Foundation::{HWND, LPARAM};
        use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
        unsafe extern "system" fn each(w: HWND, l: LPARAM) -> i32 {
            unsafe {
                if IsWindowVisible(w) != 0 {
                    let mut pid = 0u32;
                    GetWindowThreadProcessId(w, &mut pid);
                    (*(l as *mut HashSet<u32>)).insert(pid);
                }
            }
            1
        }
        let mut set = HashSet::new();
        unsafe { EnumWindows(Some(each), &mut set as *mut HashSet<u32> as LPARAM) };
        set
    }
}

#[cfg(not(windows))]
mod sys {
    use super::*;
    pub fn listeners() -> Vec<Listener> {
        Vec::new()
    }
    pub fn processes() -> HashMap<u32, Proc> {
        HashMap::new()
    }
    pub fn terminate(_pid: u32) {}
    pub fn cwd(_pid: u32) -> Option<String> {
        None
    }
    pub fn windowed() -> HashSet<u32> {
        HashSet::new()
    }
}

/// Root PIDs of the running sessions.
fn session_roots(state: &AppState) -> HashMap<u32, String> {
    state
        .pty
        .all()
        .into_iter()
        .filter(|h| !h.exited.load(std::sync::atomic::Ordering::Relaxed))
        .filter_map(|h| h.pid.map(|p| (p, h.id.clone())))
        .collect()
}

/// Folders of the running sessions by root pid.
fn session_homes(state: &AppState) -> HashMap<u32, String> {
    state
        .pty
        .all()
        .into_iter()
        .filter(|h| !h.exited.load(std::sync::atomic::Ordering::Relaxed))
        .filter_map(|h| h.pid.map(|p| (p, h.cwd.clone())))
        .collect()
}

/// Run `f` with a live view of the system (processes, listeners, the orphan rule's inputs).
fn with_world<T>(state: &AppState, f: impl FnOnce(&[Listener], &HashMap<u32, Proc>, &HashMap<u32, String>, &Look) -> T) -> T {
    let roots = session_roots(state);
    let homes = session_homes(state);
    let windowed = sys::windowed();
    let cwd = |pid: u32| sys::cwd(pid);
    let look = Look { homes: &homes, cwd: &cwd, windowed: &windowed };
    f(&sys::listeners(), &sys::processes(), &roots, &look)
}

#[tauri::command(async)]
pub fn dev_servers(state: State<AppState>) -> AppResult<Vec<DevServer>> {
    if session_roots(&state).is_empty() {
        return Ok(Vec::new());
    }
    let mut list = with_world(&state, |ls, procs, roots, look| select_servers(ls, procs, roots, std::process::id(), look));
    let conn = state.db.0.lock();
    for s in &mut list {
        if let Some(id) = &s.session_id {
            s.session_name = store::get_session(&conn, id).ok().map(|x| x.name);
        }
    }
    Ok(list)
}

#[tauri::command(async)]
pub fn dev_server_stop(state: State<AppState>, pid: u32) -> AppResult<()> {
    let plan = with_world(&state, |_, procs, roots, look| stop_plan(pid, procs, roots, std::process::id(), look)).map_err(AppError::invalid)?;
    for p in plan {
        sys::terminate(p);
    }
    Ok(())
}

/// A session is being closed: its child processes and the servers it adopted end with it.
/// The agent process itself is ended by the caller. Call before that, while the chain is intact.
pub fn stop_session_children(state: &AppState, root_pid: u32) {
    let plan = with_world(state, |ls, procs, roots, look| session_plan(root_pid, ls, procs, roots, std::process::id(), look));
    for p in plan {
        sys::terminate(p);
    }
}

/// The cockpit ends: what every running session left behind ends too – also what escaped the
/// job object (a store app's process) or lost its parent. Call before the agents are killed.
pub fn stop_all_sessions(state: &AppState) {
    let plan = with_world(state, |ls, procs, roots, look| {
        let mut v: Vec<u32> = Vec::new();
        for root in roots.keys() {
            for p in session_plan(*root, ls, procs, roots, std::process::id(), look) {
                if !v.contains(&p) {
                    v.push(p);
                }
            }
        }
        v
    });
    for p in plan {
        sys::terminate(p);
    }
}

/// Open a dev server's address in the default browser (localhost addresses only, after a click).
#[tauri::command(async)]
pub fn dev_server_open(app: tauri::AppHandle, url: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    if local_url_port(&url).is_none() {
        return Err(AppError::invalid("only localhost addresses"));
    }
    app.opener().open_url(url.trim(), None::<&str>).map_err(|e| AppError::other(e.to_string()))
}

/// Does something answer on this localhost URL? (TCP connect, at most 600 ms.)
#[tauri::command(async)]
pub fn dev_server_up(url: String) -> bool {
    let Some(port) = local_url_port(&url) else { return false };
    let addrs: [std::net::SocketAddr; 2] = [
        std::net::SocketAddr::from(([127, 0, 0, 1], port)),
        std::net::SocketAddr::from((std::net::Ipv6Addr::LOCALHOST, port)),
    ];
    let t = std::time::Duration::from_millis(300);
    addrs.iter().any(|a| std::net::TcpStream::connect_timeout(a, t).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    // started in pid order (a child after its parent), like a real tree
    fn p(pid: u32, ppid: u32, name: &str) -> (u32, Proc) {
        (pid, Proc { pid, ppid, name: name.into(), created: 1000 + pid as u64 })
    }

    /// The orphan rule's inputs, owned (folders by root, working directories, windowed processes).
    #[derive(Default)]
    struct W {
        homes: HashMap<u32, String>,
        cwds: HashMap<u32, String>,
        windowed: HashSet<u32>,
    }
    impl W {
        fn run<T>(&self, f: impl FnOnce(&Look) -> T) -> T {
            let cwd = |p: u32| self.cwds.get(&p).cloned();
            f(&Look { homes: &self.homes, cwd: &cwd, windowed: &self.windowed })
        }
    }
    fn plan(pid: u32, procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>) -> Result<Vec<u32>, String> {
        W::default().run(|lk| stop_plan(pid, procs, roots, 10, lk))
    }
    fn servers(ls: &[Listener], procs: &HashMap<u32, Proc>, roots: &HashMap<u32, String>) -> Vec<DevServer> {
        W::default().run(|lk| select_servers(ls, procs, roots, 10, lk))
    }

    fn world() -> (HashMap<u32, Proc>, HashMap<u32, String>) {
        let procs: HashMap<u32, Proc> = [
            p(10, 1, "ai-cockpit.exe"),
            p(20, 10, "claude.exe"),
            p(21, 20, "cmd.exe"),
            p(22, 21, "python.exe"),
            p(23, 22, "python.exe"),
            p(30, 10, "speech.exe"),
            p(40, 1, "nginx.exe"),
        ]
        .into_iter()
        .collect();
        (procs, HashMap::from([(20, "s1".to_string())]))
    }

    #[test]
    fn url_ports() {
        assert_eq!(local_url_port("http://localhost:5173"), Some(5173));
        assert_eq!(local_url_port("http://127.0.0.1:8000/x?y=1"), Some(8000));
        assert_eq!(local_url_port("https://[::1]:3000/"), Some(3000));
        assert_eq!(local_url_port("http://example.com:80"), None);
        assert_eq!(local_url_port("http://localhost"), None);
        assert_eq!(local_url_port("http://localhost:0"), None);
        assert_eq!(local_url_port("http://localhost.evil.com:80"), None);
        assert_eq!(local_url_port("ftp://localhost:21"), None);
    }

    #[test]
    fn parses_v4_rows() {
        let mut b = 3u32.to_le_bytes().to_vec();
        for (addr, port, pid) in [([127u8, 0, 0, 1], 5173u16, 22u32), ([0, 0, 0, 0], 80, 40), ([192, 168, 1, 5], 9000, 7)] {
            b.extend(2u32.to_le_bytes()); // state
            b.extend(u32::from_le_bytes(addr).to_le_bytes());
            b.extend((port.to_be() as u32).to_le_bytes());
            b.extend([0u8; 8]);
            b.extend(pid.to_le_bytes());
        }
        let v = parse_tcp4(&b);
        assert_eq!(v, vec![Listener { port: 5173, pid: 22 }, Listener { port: 80, pid: 40 }]);
        assert!(parse_tcp4(&[1, 0, 0, 0, 1]).is_empty()); // truncated
    }

    #[test]
    fn parses_v6_rows() {
        let mut b = 2u32.to_le_bytes().to_vec();
        let mut lo = [0u8; 16];
        lo[15] = 1;
        let mut other = [0u8; 16];
        other[0] = 0xfe;
        for (addr, port, pid) in [(lo, 3000u16, 22u32), (other, 4000, 9)] {
            b.extend(addr);
            b.extend(0u32.to_le_bytes());
            b.extend((port.to_be() as u32).to_le_bytes());
            b.extend([0u8; 16 + 4 + 4 + 4]);
            b.extend(pid.to_le_bytes());
        }
        assert_eq!(parse_tcp6(&b), vec![Listener { port: 3000, pid: 22 }]);
    }

    #[test]
    fn only_session_processes_listed() {
        let (procs, roots) = world();
        let l = |port, pid| Listener { port, pid };
        let all = [l(5173, 22), l(5173, 23), l(7000, 10), l(7001, 30), l(80, 40), l(9000, 20), l(6000, 23)];
        let v = servers(&all, &procs, &roots);
        assert_eq!(v.iter().map(|s| (s.port, s.pid)).collect::<Vec<_>>(), vec![(5173, 22), (6000, 23)]);
        assert_eq!(v[0].session_id.as_deref(), Some("s1"));
        assert_eq!(v[0].url, "http://localhost:5173");
        assert_eq!(v[0].name, "python.exe");
    }

    #[test]
    fn stop_guard() {
        let (procs, roots) = world();
        assert_eq!(plan(22, &procs, &roots), Ok(vec![23, 22]));
        for pid in [10, 20, 30, 40, 0, 4, 999] {
            assert!(plan(pid, &procs, &roots).is_err(), "pid {pid}");
        }
        // no running session: nothing may be stopped
        assert!(plan(22, &procs, &HashMap::new()).is_err());
    }

    #[test]
    fn a_reused_parent_id_is_not_a_family() {
        // 50 started before the session's process 20 existed: its parent was another process with the same id
        let (mut procs, roots) = world();
        procs.insert(50, Proc { pid: 50, ppid: 20, name: "fremd.exe".into(), created: 5 });
        procs.insert(51, Proc { pid: 51, ppid: 22, name: "unknown.exe".into(), created: 0 });
        assert!(plan(50, &procs, &roots).is_err());
        assert!(plan(51, &procs, &roots).is_err(), "unknown start time: never");
        let kids = descendants(20, &procs);
        assert!(!kids.contains(&50) && !kids.contains(&51) && kids.contains(&22));
        let l = Listener { port: 8080, pid: 50 };
        assert!(servers(&[l], &procs, &roots).is_empty());
    }

    #[test]
    fn broken_chain_and_cycles() {
        let procs: HashMap<u32, Proc> = [p(5, 6, "a"), p(6, 5, "b")].into_iter().collect();
        assert!(plan(5, &procs, &HashMap::from([(1, "s".into())])).is_err());
        assert_eq!(descendants(5, &procs), vec![6]);
    }

    /// `(python -m http.server 5173 &)`: the shell 59 is gone; 60 = the store app's launcher in the
    /// project folder, 61 = the python that listens, 62 = something it started.
    fn orphan_world() -> (HashMap<u32, Proc>, HashMap<u32, String>, W) {
        let (mut procs, roots) = world();
        for (pid, ppid, created) in [(60, 59, 2000), (61, 60, 2001), (62, 61, 2002)] {
            procs.insert(pid, Proc { pid, ppid, name: "python.exe".into(), created });
        }
        let w = W {
            homes: HashMap::from([(20, "C:/Users/x/Proj".to_string())]),
            cwds: HashMap::from([(60, r"c:\users\x\proj\site\".to_string())]),
            windowed: HashSet::new(),
        };
        (procs, roots, w)
    }

    #[test]
    fn an_orphaned_server_in_the_session_folder_is_adopted() {
        let (procs, roots, w) = orphan_world();
        let l = [Listener { port: 5173, pid: 61 }, Listener { port: 80, pid: 40 }];
        let v = w.run(|lk| select_servers(&l, &procs, &roots, 10, lk));
        assert_eq!(v.iter().map(|s| (s.port, s.pid, s.session_id.clone())).collect::<Vec<_>>(), vec![(5173, 61, Some("s1".to_string()))]);
        // its child first, then it, then the launcher above it
        assert_eq!(w.run(|lk| stop_plan(61, &procs, &roots, 10, lk)), Ok(vec![62, 61, 60]));
        // closing the session: its own children and the adopted family, nothing else
        let all = w.run(|lk| session_plan(20, &l, &procs, &roots, 10, lk));
        for p in [21, 22, 23, 60, 61, 62] {
            assert!(all.contains(&p), "{p} should end with the session");
        }
        for p in [10, 20, 30, 40] {
            assert!(!all.contains(&p), "{p} must stay");
        }
    }

    #[test]
    fn orphans_that_are_not_the_sessions_stay_untouched() {
        let l = [Listener { port: 5173, pid: 61 }];
        type Change = dyn Fn(&mut HashMap<u32, Proc>, &mut HashMap<u32, String>, &mut W);
        let cases: Vec<(&str, Box<Change>)> = vec![
            ("started before the session", Box::new(|p, _, _| p.get_mut(&60).unwrap().created = 900)),
            ("another folder", Box::new(|_, _, w| { w.cwds.insert(60, r"c:\users\x\proj2".into()); })),
            ("folder unknown", Box::new(|_, _, w| w.cwds.clear())),
            ("a window in the family (`code .` from the folder)", Box::new(|_, _, w| { w.windowed.insert(62); })),
            ("no running session", Box::new(|_, r, _| r.clear())),
            ("unknown start time", Box::new(|p, _, _| p.get_mut(&60).unwrap().created = 0)),
            (
                "started from the user's own terminal (its parents live on)",
                Box::new(|p, _, w| {
                    p.insert(59, Proc { pid: 59, ppid: 58, name: "pwsh.exe".into(), created: 1500 });
                    p.insert(58, Proc { pid: 58, ppid: 1, name: "explorer.exe".into(), created: 100 });
                    w.cwds.insert(58, r"c:\users\x\proj".into());
                    w.cwds.insert(59, r"c:\users\x\proj".into());
                }),
            ),
        ];
        for (name, change) in cases {
            let (mut procs, mut roots, mut w) = orphan_world();
            change(&mut procs, &mut roots, &mut w);
            assert!(w.run(|lk| select_servers(&l, &procs, &roots, 10, lk)).is_empty(), "{name}: listed");
            assert!(w.run(|lk| stop_plan(61, &procs, &roots, 10, lk)).is_err(), "{name}: may be stopped");
            let all = w.run(|lk| session_plan(20, &l, &procs, &roots, 10, lk));
            assert!(!all.iter().any(|p| [60, 61, 62].contains(p)), "{name}: ends with the session");
        }
    }

    #[test]
    fn the_cockpits_own_children_are_never_adopted() {
        let (procs, roots) = world();
        let w = W { homes: HashMap::from([(20, r"c:\proj".to_string())]), cwds: HashMap::from([(30, r"c:\proj".to_string()), (10, r"c:\proj".to_string())]), ..W::default() };
        let l = [Listener { port: 7001, pid: 30 }];
        assert!(w.run(|lk| select_servers(&l, &procs, &roots, 10, lk)).is_empty());
        assert!(w.run(|lk| stop_plan(30, &procs, &roots, 10, lk)).is_err());
        assert!(w.run(|lk| stop_plan(10, &procs, &roots, 10, lk)).is_err());
    }

    #[test]
    fn the_most_specific_session_folder_wins() {
        let (mut procs, _, mut w) = orphan_world();
        procs.insert(25, Proc { pid: 25, ppid: 10, name: "codex.exe".into(), created: 1025 });
        let roots = HashMap::from([(20, "s1".to_string()), (25, "s2".to_string())]);
        w.homes.insert(25, r"C:\Users\x\Proj\Site".into());
        let v = w.run(|lk| select_servers(&[Listener { port: 5173, pid: 61 }], &procs, &roots, 10, lk));
        assert_eq!(v[0].session_id.as_deref(), Some("s2"));
    }

    #[test]
    fn paths_compare_as_windows_does() {
        assert_eq!(norm_path(r"\\?\C:\Users\X\Proj\"), r"c:\users\x\proj");
        assert_eq!(norm_path("C:/Users/X/Proj/"), r"c:\users\x\proj");
        assert!(inside(r"c:\proj\site", r"c:\proj") && inside(r"c:\proj", r"c:\proj"));
        assert!(!inside(r"c:\proj2", r"c:\proj") && !inside(r"c:\proj", ""));
    }

    /// On the real system, by hand: `cargo test --features pro devservers::tests::real -- --ignored`.
    /// Starts `python -m http.server` detached (the shell in between ends at once) in a temp folder,
    /// as an agent would, and checks that a session in that folder adopts it and ends it.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn real_detached_python_is_found_and_ended() {
        let dir = std::env::temp_dir().join(format!("devserver-probe-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let port = 7963u16;
        // a stand-in for the session's agent: started before the server, runs in the folder
        let mut agent = std::process::Command::new("cmd").raw_arg("/c ping -n 30 127.0.0.1 >nul").current_dir(&dir).spawn().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .raw_arg(format!("/c start \"\" /b python -m http.server {port} >nul 2>nul"))
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .current_dir(&dir)
            .spawn()
            .unwrap()
            .wait()
            .unwrap();
        let mut found = None;
        for _ in 0..40 {
            std::thread::sleep(std::time::Duration::from_millis(250));
            if let Some(l) = sys::listeners().into_iter().find(|l| l.port == port) {
                found = Some(l);
                break;
            }
        }
        let l = found.expect("python did not start listening");
        let procs = sys::processes();
        let roots = HashMap::from([(agent.id(), "probe".to_string())]);
        let homes = HashMap::from([(agent.id(), dir.to_string_lossy().to_string())]);
        let windowed = sys::windowed();
        let cwd = |p: u32| sys::cwd(p);
        let look = Look { homes: &homes, cwd: &cwd, windowed: &windowed };
        let head = *chain(l.pid, &procs).unwrap().last().unwrap();
        eprintln!("listener {} {:?}, head {} cwd {:?}", l.pid, procs.get(&l.pid).map(|p| &p.name), head, sys::cwd(head));
        let v = select_servers(&[l.clone()], &procs, &roots, std::process::id(), &look);
        assert_eq!(v.len(), 1, "the detached server was not adopted");
        let plan = session_plan(agent.id(), &[l.clone()], &procs, &roots, std::process::id(), &look);
        for p in &plan {
            sys::terminate(*p);
        }
        std::thread::sleep(std::time::Duration::from_millis(800));
        let left = sys::listeners().into_iter().any(|x| x.port == port);
        let _ = agent.kill();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(!left, "the server still listens after the session's plan ran: {plan:?}");
    }
}
