//! Phone remote: a tiny web page in the home network to see the agents and answer them.
//!
//! Off by default. Every request needs the access key (128-bit random, part of the URL the
//! cockpit shows); plain HTTP, so it is meant for a trusted home network only. It can only
//! read agent status / last answers and queue text into running agent sessions — the same
//! input queue the cockpit uses, so text is typed only when the CLI is ready.
//!
//! With Pro the owner can also write or speak to a department and send a photo for the open board;
//! speech is turned into text on this computer and goes back to the phone before anything is sent.
//!
//! The board (Pro) can be shown too, read-only: the cockpit pushes a self-contained HTML snapshot
//! of the open board (no scripts, pictures inline) and the phone page shows it in a sandboxed
//! frame. Only peers from private / link-local / loopback addresses are answered.
//!
//! Keys expire: the owner's key (and the optional view-only key for colleagues) carries an
//! expiry; an expired key gets 401 and a calm "Link abgelaufen" page. The view-only key opens
//! only the board (with the operator's answer) — the server refuses everything else for it.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::Db;
use crate::error::{AppError, AppResult};
use crate::monitor::Runtimes;

pub struct Remote {
    /// The running listener: its stop flag and its thread (joined on stop, so the port is free again).
    stop: Mutex<Option<(Arc<AtomicBool>, std::thread::JoinHandle<()>)>>,
    pub info: Mutex<Option<RemoteInfo>>,
    /// The board as the cockpit last shared it (read-only snapshot), while the remote is on.
    board: Arc<Mutex<Option<SharedBoard>>>,
    /// "Seit du weg bist": what happened since you left the cockpit (Pro), while you are away.
    digest: Arc<Mutex<Option<AwayDigest>>>,
    /// The team and its questions to you (Pro), and who takes an answer given on the phone.
    hq: Arc<HqShare>,
    /// Who may ask: the owner's key and the optional view-only key, each with its expiry.
    access: Arc<Mutex<Access>>,
}

/// One access key and until when it opens the page (ms since the epoch).
#[derive(Debug, Clone, Default)]
pub struct KeyEntry {
    pub key: String,
    pub expires: u64,
}

/// The keys the remote answers to. Never logged, never sent anywhere but in the links.
#[derive(Debug, Clone, Default)]
pub struct Access {
    pub owner: KeyEntry,
    /// a second key for colleagues: the board and the operator's answer, nothing to send
    pub viewer: Option<KeyEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Owner,
    Viewer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Auth {
    /// the role and until when its key is valid
    Ok(Role, u64),
    /// a key that was valid once (the page says "Link abgelaufen")
    Expired(Role),
    Denied,
}

/// A key lives 24 h unless another lifetime was chosen (8 h / 24 h / 7 days in Settings).
pub const DEFAULT_TTL_MS: u64 = 24 * 3_600_000;
/// The longest lifetime the cockpit offers (7 days) plus a little slack; never longer.
pub const MAX_TTL_MS: u64 = 7 * 24 * 3_600_000 + 3_600_000;

/// 0 → the default lifetime from now; never later than the longest lifetime from now.
pub fn clamp_expiry(expires: u64, now: u64) -> u64 {
    if expires == 0 {
        now + DEFAULT_TTL_MS
    } else {
        expires.min(now + MAX_TTL_MS)
    }
}

/// Check both keys against `k` (constant time each); a matching key past its expiry is `Expired`.
pub fn authorize(access: &Access, k: Option<&str>, now: u64) -> Auth {
    let Some(k) = k.filter(|k| valid_key(k)) else { return Auth::Denied };
    let owner = eq_ct(k, &access.owner.key);
    let viewer = access.viewer.as_ref().filter(|v| eq_ct(k, &v.key));
    let (role, entry) = match (owner, viewer) {
        (true, _) => (Role::Owner, &access.owner),
        (false, Some(v)) => (Role::Viewer, v),
        _ => return Auth::Denied,
    };
    if now >= entry.expires {
        Auth::Expired(role)
    } else {
        Auth::Ok(role, entry.expires)
    }
}

/// The keys as the cockpit hands them over: valid, distinct, expiries clamped.
pub fn make_access(key: String, expires: u64, viewer: Option<(String, u64)>, now: u64) -> AppResult<Access> {
    if !valid_key(&key) {
        return Err(AppError::invalid("Remote access key is missing"));
    }
    let viewer = match viewer {
        Some((vk, _)) if !valid_key(&vk) => return Err(AppError::invalid("View-only key is not valid")),
        Some((vk, _)) if vk == key => return Err(AppError::invalid("The view-only key must differ from the access key")),
        Some((vk, ve)) => Some(KeyEntry { key: vk, expires: clamp_expiry(ve, now) }),
        None => None,
    };
    Ok(Access { owner: KeyEntry { key, expires: clamp_expiry(expires, now) }, viewer })
}

/// One line of the "since you were away" digest; `kind` picks its colour on the phone, `anchor`
/// (opaque, per snapshot) is the card on the phone's board page the line is about.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AwayLine {
    pub kind: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<String>,
}

/// What happened since `since` (ms), in a few short lines, for the top of the phone page.
#[derive(Debug, Clone, Default, Serialize)]
pub struct AwayDigest {
    pub since: u64,
    pub lines: Vec<AwayLine>,
}

/// Someone of the team on the phone: the name, the ring's word, one status line.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhonePerson {
    pub name: String,
    pub ring: String,
    pub line: String,
}

/// A question of the team that waits for the owner.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneQuestion {
    pub id: String,
    pub from: String,
    pub text: String,
    #[serde(default)]
    pub options: Vec<String>,
}

/// Something to read: a report, a wish, a notice, a result.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneNews {
    pub id: String,
    pub from: String,
    pub kind: String,
    pub text: String,
}

/// Somebody you can write to from the phone: Jana, a department, a person.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneParty {
    pub id: String,
    pub name: String,
}

/// One number of the small wall.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneNumber {
    pub label: String,
    pub value: String,
    #[serde(default)]
    pub sub: String,
    #[serde(default)]
    pub tone: String,
}

/// Something you sent from the phone and what became of it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneSaid {
    pub id: String,
    pub to: String,
    pub text: String,
    /// "sent", "later", "done" or "failed"
    pub state: String,
    #[serde(default)]
    pub answer: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PhoneHq {
    pub people: Vec<PhonePerson>,
    pub questions: Vec<PhoneQuestion>,
    #[serde(default)]
    pub news: Vec<PhoneNews>,
    #[serde(default)]
    pub parties: Vec<PhoneParty>,
    #[serde(default)]
    pub brief: Vec<AwayLine>,
    #[serde(default)]
    pub numbers: Vec<PhoneNumber>,
    #[serde(default)]
    pub said: Vec<PhoneSaid>,
}

/// The item's id and the answer; no answer: „read“.
type HqAnswer = Arc<dyn Fn(&str, Option<&str>) + Send + Sync>;

/// What the phone sends in: "say" ({id, to, text}) or "photo" ({id, src, caption, cards}).
type HqInput = Arc<dyn Fn(&str, Value) + Send + Sync>;
/// Speech (mono, 16 kHz) → text, on this computer.
type Hear = Arc<dyn Fn(&[f32]) -> Result<String, String> + Send + Sync>;

#[derive(Default)]
struct HqShare {
    data: Mutex<Option<PhoneHq>>,
    answer: Mutex<Option<HqAnswer>>,
    input: Mutex<Option<HqInput>>,
    hear: Mutex<Option<Hear>>,
    /// one recording at a time
    hearing: Mutex<()>,
}

/// The longest message and caption from the phone.
pub const MAX_SAY: usize = 4000;
/// Two minutes of speech, 16 bit at 16 kHz.
pub const MAX_VOICE: usize = 2 * 60 * 16_000 * 2;
/// A photo as base64; the page makes it smaller before it sends it.
pub const MAX_PHOTO: usize = 5 * 1024 * 1024;

/// 16 bit little-endian samples → −1..1; an odd or empty body is none.
pub fn pcm16(body: &[u8]) -> Option<Vec<f32>> {
    if body.is_empty() || body.len() % 2 != 0 || body.len() > MAX_VOICE {
        return None;
    }
    Some(body.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0).collect())
}

/// A JPEG as base64, nothing else (it becomes a picture's address on the board).
pub fn is_jpeg(data: &str) -> bool {
    data.len() > 100 && data.len() <= MAX_PHOTO && data.starts_with("/9j/") && data.bytes().all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c))
}

fn input_id() -> String {
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    format!("p{}-{}", crate::db::now_ms(), N.fetch_add(1, Ordering::Relaxed))
}

/// The longest answer a question takes from the phone.
pub const MAX_HQ_ANSWER: usize = 2000;

impl HqShare {
    /// An answer from the phone: only to a question that is shared right now. It leaves the list at
    /// once, so a second tap finds nothing.
    fn take(&self, id: &str, answer: &str) -> bool {
        let answer = answer.trim();
        if answer.is_empty() || answer.chars().count() > MAX_HQ_ANSWER {
            return false;
        }
        let Some(cb) = self.answer.lock().clone() else { return false };
        {
            let mut data = self.data.lock();
            let Some(hq) = data.as_mut() else { return false };
            let Some(at) = hq.questions.iter().position(|q| q.id == id) else { return false };
            hq.questions.remove(at);
        }
        cb(id, Some(answer));
        true
    }

    /// A message from the phone: only to somebody who is on the list right now.
    fn say(&self, to: &str, text: &str) -> bool {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > MAX_SAY || !self.data.lock().as_ref().is_some_and(|hq| hq.parties.iter().any(|p| p.id == to)) {
            return false;
        }
        let Some(cb) = self.input.lock().clone() else { return false };
        cb("say", json!({ "id": input_id(), "to": to, "text": text }));
        true
    }

    /// A photo from the phone for the open board.
    fn photo(&self, data: &str, caption: &str, cards: bool) -> bool {
        if !is_jpeg(data) || caption.chars().count() > MAX_SAY || self.data.lock().is_none() {
            return false;
        }
        let Some(cb) = self.input.lock().clone() else { return false };
        cb("photo", json!({ "id": input_id(), "src": format!("data:image/jpeg;base64,{data}"), "caption": caption.trim(), "cards": cards }));
        true
    }

    /// Speech from the phone as text: it goes back to the phone, nothing is sent on yet.
    fn hear(&self, body: &[u8]) -> Result<String, String> {
        let samples = pcm16(body).ok_or("Die Aufnahme ist leer oder länger als zwei Minuten.")?;
        let cb = self.hear.lock().clone().ok_or("Die Spracherkennung ist nicht bereit.")?;
        let _one = self.hearing.try_lock().ok_or("Es wird gerade schon eine Aufnahme gelesen.")?;
        cb(&samples)
    }

    /// „Gelesen“ on the phone: only something shared right now, and never a result (that is decided
    /// at the computer).
    fn read(&self, id: &str) -> bool {
        let Some(cb) = self.answer.lock().clone() else { return false };
        {
            let mut data = self.data.lock();
            let Some(hq) = data.as_mut() else { return false };
            let Some(at) = hq.news.iter().position(|n| n.id == id && n.kind != "result") else { return false };
            hq.news.remove(at);
        }
        cb(id, None);
        true
    }
}

/// The digest stays short: this many lines of at most this many characters.
pub const MAX_DIGEST_LINES: usize = 8;
pub const MAX_DIGEST_CHARS: usize = 200;

/// A read-only snapshot of the open board for the phone, and who the operator is.
#[derive(Debug, Clone, Default)]
pub struct SharedBoard {
    pub html: String,
    pub title: String,
    pub ts: u64,
    /// session id of the operator (its answers are shown cleaned, it is listed first)
    pub operator: Option<String>,
    /// the operator's latest answer without its action block
    pub answer: Option<String>,
}

/// Largest board snapshot the phone gets (pictures are inline).
pub const MAX_SHARED_BOARD: usize = 8 * 1024 * 1024;
/// What phone messages to the operator start with, so it knows you read on a small screen.
pub const PHONE_PREFIX: &str = "[Vom Handy] ";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteInfo {
    pub url: String,
    pub port: u16,
    /// until when the link's key is valid (ms)
    pub expires: u64,
    /// the view-only link for colleagues (board and operator answer, nothing to send)
    pub view_url: Option<String>,
    pub view_expires: Option<u64>,
    /// "http://<lan ip>:<port>" — the links are rebuilt from it when the keys change
    #[serde(skip)]
    base: String,
}

impl RemoteInfo {
    fn new(base: String, port: u16, access: &Access) -> Self {
        RemoteInfo {
            url: format!("{base}/?k={}", access.owner.key),
            port,
            expires: access.owner.expires,
            view_url: access.viewer.as_ref().map(|v| format!("{base}/?k={}", v.key)),
            view_expires: access.viewer.as_ref().map(|v| v.expires),
            base,
        }
    }
}

impl Default for Remote {
    fn default() -> Self {
        Remote {
            stop: Mutex::new(None),
            info: Mutex::new(None),
            board: Arc::new(Mutex::new(None)),
            digest: Arc::new(Mutex::new(None)),
            hq: Arc::default(),
            access: Arc::new(Mutex::new(Access::default())),
        }
    }
}

/// Only the home network may ask: loopback, private (10/8, 172.16/12, 192.168/16), link-local,
/// and IPv6 unique-local / link-local addresses. Anything routed from outside is dropped.
pub fn is_lan_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_lan_peer(IpAddr::V4(v4));
            }
            let first = v6.segments()[0];
            v6.is_loopback() || (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
        }
    }
}

/// Where the phone page listens: in the whole home network, but tests only on this computer. Every test
/// run is a new program file, and Windows would ask about the firewall each time.
fn listen_on() -> &'static str {
    if cfg!(test) || crate::hud::quiet() { "127.0.0.1" } else { "0.0.0.0" }
}

/// Best guess of this computer's address in the home network (no packet is sent).
pub fn lan_ip() -> String {
    std::net::UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("192.168.0.1:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "127.0.0.1".into())
}

fn eq_ct(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn valid_key(k: &str) -> bool {
    k.len() >= 24 && k.chars().all(|c| c.is_ascii_alphanumeric())
}

impl Remote {
    /// Start listening with the owner's key (expiry in ms, 0: the default lifetime) and an optional
    /// view-only key for colleagues.
    pub fn start(&self, db: Arc<Db>, runtimes: Runtimes, port: u16, key: String, expires: u64, viewer: Option<(String, u64)>) -> AppResult<RemoteInfo> {
        // one start / stop at a time (two quick starts must not leave a listener without keys)
        let mut slot = self.stop.lock();
        self.halt(&mut slot);
        let access = make_access(key, expires, viewer, crate::db::now_ms() as u64)?;
        let listener = TcpListener::bind((listen_on(), port)).map_err(|e| AppError::other(format!("Port {port} is not available: {e}")))?;
        listener.set_nonblocking(true)?;
        let flag = Arc::new(AtomicBool::new(false));
        let info = RemoteInfo::new(format!("http://{}:{port}", lan_ip()), port, &access);
        *self.access.lock() = access;
        *self.info.lock() = Some(info.clone());
        let board = self.board.clone();
        let digest = self.digest.clone();
        let hq = self.hq.clone();
        let keys = self.access.clone();
        let running = flag.clone();
        let thread = std::thread::spawn(move || {
            let flag = running;
            while !flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, peer)) => {
                        if !is_lan_peer(peer.ip()) {
                            drop(stream);
                            continue;
                        }
                        // On Windows an accepted socket inherits the listener's non-blocking
                        // mode: a request that arrives a moment later would read as "no data".
                        let _ = stream.set_nonblocking(false);
                        let (db, rts, keys, board, digest, hq) = (db.clone(), runtimes.clone(), keys.clone(), board.clone(), digest.clone(), hq.clone());
                        std::thread::spawn(move || {
                            let closer = stream.try_clone().ok();
                            let _ = handle(stream, &db, &rts, &keys, &board, &digest, &hq);
                            // Close gracefully: send FIN, then drain. Dropping a socket with unread
                            // bytes makes Windows send a reset, and the phone loses the response.
                            if let Some(mut c) = closer {
                                let _ = c.shutdown(std::net::Shutdown::Write);
                                let _ = c.set_read_timeout(Some(Duration::from_millis(300)));
                                let mut buf = [0u8; 512];
                                while matches!(c.read(&mut buf), Ok(n) if n > 0) {}
                            }
                        });
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(150)),
                    Err(_) => std::thread::sleep(Duration::from_millis(500)),
                }
            }
        });
        *slot = Some((flag, thread));
        Ok(info)
    }

    pub fn stop(&self) {
        let mut slot = self.stop.lock();
        self.halt(&mut slot);
    }

    #[allow(clippy::type_complexity)]
    fn halt(&self, slot: &mut Option<(Arc<AtomicBool>, std::thread::JoinHandle<()>)>) {
        if let Some((f, thread)) = slot.take() {
            f.store(true, Ordering::SeqCst);
            // the loop sees the flag within one poll (≤ 0.5 s) and drops the listener: the port is free
            let _ = thread.join();
        }
        *self.info.lock() = None;
        *self.board.lock() = None;
        *self.digest.lock() = None;
        *self.hq.data.lock() = None;
        *self.access.lock() = Access::default();
    }

    /// New keys while the remote is on ("New key", a view-only link made or revoked) — no restart,
    /// the old keys stop working at once. Errors while the remote is off.
    pub fn set_keys(&self, key: String, expires: u64, viewer: Option<(String, u64)>) -> AppResult<RemoteInfo> {
        let access = make_access(key, expires, viewer, crate::db::now_ms() as u64)?;
        let mut info = self.info.lock();
        let Some(cur) = info.as_mut() else { return Err(AppError::invalid("The phone remote is off")) };
        *cur = RemoteInfo::new(cur.base.clone(), cur.port, &access);
        *self.access.lock() = access;
        Ok(cur.clone())
    }

    /// Who delivers an answer given on the phone (set once at start-up).
    pub fn on_hq_answer(&self, f: HqAnswer) {
        *self.hq.answer.lock() = Some(f);
    }

    /// Who takes messages and photos from the phone, and who turns its speech into text.
    pub fn on_hq_input(&self, input: HqInput, hear: Hear) {
        *self.hq.input.lock() = Some(input);
        *self.hq.hear.lock() = Some(hear);
    }

    /// The team and its questions for the phone page, cut to a sane size. Ignored while the remote
    /// is off; returns whether it was taken.
    pub fn share_hq(&self, hq: PhoneHq) -> bool {
        if self.info.lock().is_none() {
            return false;
        }
        let cut = |s: String, n: usize| s.trim().chars().take(n).collect::<String>();
        let people = hq
            .people
            .into_iter()
            .take(60)
            .map(|p| PhonePerson { name: cut(p.name, 60), ring: p.ring.chars().filter(|c| c.is_ascii_lowercase()).take(12).collect(), line: cut(p.line, 200) })
            .collect();
        let plain = |id: &str| !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_:".contains(c));
        let news = hq
            .news
            .into_iter()
            .filter(|n| plain(&n.id))
            .take(15)
            .map(|n| PhoneNews { id: n.id, from: cut(n.from, 60), kind: n.kind.chars().filter(|c| c.is_ascii_lowercase()).take(12).collect(), text: cut(n.text, 3000) })
            .collect();
        let questions = hq
            .questions
            .into_iter()
            .filter(|q| plain(&q.id))
            .take(20)
            .map(|q| PhoneQuestion { id: q.id, from: cut(q.from, 60), text: cut(q.text, 2000), options: q.options.into_iter().take(6).map(|o| cut(o, 120)).collect() })
            .collect();
        let word = |s: String| s.chars().filter(|c| c.is_ascii_lowercase()).take(12).collect::<String>();
        let parties = hq.parties.into_iter().filter(|p| plain(&p.id)).take(60).map(|p| PhoneParty { id: p.id, name: cut(p.name, 60) }).collect();
        let brief = hq.brief.into_iter().take(MAX_DIGEST_LINES).map(|l| AwayLine { kind: word(l.kind), text: cut(l.text, MAX_DIGEST_CHARS), anchor: None }).collect();
        let numbers = hq.numbers.into_iter().take(12).map(|n| PhoneNumber { label: cut(n.label, 40), value: cut(n.value, 24), sub: cut(n.sub, 60), tone: word(n.tone) }).collect();
        let said = hq.said.into_iter().filter(|x| plain(&x.id)).take(6).map(|x| PhoneSaid { id: x.id, to: cut(x.to, 60), text: cut(x.text, 400), state: word(x.state), answer: cut(x.answer, 3000) }).collect();
        *self.hq.data.lock() = Some(PhoneHq { people, questions, news, parties, brief, numbers, said });
        true
    }

    /// The cockpit says what happened since you left (no lines: you are back, the digest goes).
    /// Ignored while the remote is off; returns whether it was taken.
    pub fn share_digest(&self, since: u64, lines: Vec<AwayLine>) -> bool {
        if self.info.lock().is_none() {
            return false;
        }
        let lines: Vec<AwayLine> = lines
            .into_iter()
            .filter(|l| !l.text.trim().is_empty())
            .take(MAX_DIGEST_LINES)
            .map(|l| AwayLine {
                kind: l.kind.chars().filter(|c| c.is_ascii_lowercase()).take(12).collect(),
                text: l.text.trim().chars().take(MAX_DIGEST_CHARS).collect(),
                // an anchor reaches the page only as a plain short token (it ends up in an attribute)
                anchor: l.anchor.filter(|a| !a.is_empty() && a.len() <= 32 && a.chars().all(|c| c.is_ascii_alphanumeric())),
            })
            .collect();
        *self.digest.lock() = if lines.is_empty() { None } else { Some(AwayDigest { since, lines }) };
        true
    }

    /// The cockpit shares the open board (and who the operator is). Ignored while the remote is off.
    pub fn share_board(&self, mut shared: SharedBoard) -> AppResult<bool> {
        if shared.html.len() > MAX_SHARED_BOARD {
            return Err(AppError::invalid("The board is too big to share"));
        }
        if self.info.lock().is_none() {
            return Ok(false);
        }
        shared.title = shared.title.chars().take(120).collect();
        shared.answer = shared.answer.map(|a| a.chars().take(4000).collect());
        shared.ts = crate::db::now_ms() as u64;
        *self.board.lock() = Some(shared);
        Ok(true)
    }
}

struct Request {
    method: String,
    path: String,
    query: String,
    body: Vec<u8>,
}

/// The most the request line and headers may be: a peer that sends an endless line without a line
/// break gets "bad request" instead of growing the cockpit's memory.
const MAX_HEAD: u64 = 64 * 1024;
/// The most a body may be; speech and photos may be bigger, with the owner's key only.
const MAX_BODY: usize = 200_000;

fn max_body(path: &str, owner: bool) -> usize {
    match path {
        "/api/voice" if owner => MAX_VOICE,
        "/api/photo" if owner => MAX_PHOTO + 40_000,
        _ => MAX_BODY,
    }
}

/// `owner`: does this query carry the owner's valid key? Asked before the body is read.
fn read_request(stream: &mut TcpStream, owner: impl Fn(&str) -> bool) -> Option<Request> {
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok()?;
    let mut reader = BufReader::new(stream.try_clone().ok()?.take(MAX_HEAD));
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let target = parts.next()?.to_string();
    let mut len = 0usize;
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h).ok()? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                len = v.trim().parse().unwrap_or(0);
            }
        }
    }
    let (path, query) = target.split_once('?').map(|(p, q)| (p.to_string(), q.to_string())).unwrap_or((target, String::new()));
    if len > max_body(&path, len > MAX_BODY && owner(&query)) {
        return None;
    }
    let mut body = vec![0; len];
    reader.get_mut().set_limit(len as u64);
    reader.read_exact(&mut body).ok()?;
    Some(Request { method, path, query, body })
}

fn param(query: &str, name: &str) -> Option<String> {
    query.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == name).map(|(_, v)| v.to_string()))
}

fn respond(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    respond_with(stream, status, ctype, "", body)
}

fn respond_with(stream: &mut TcpStream, status: &str, ctype: &str, extra: &str, body: &[u8]) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n{extra}Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)
}

/// The board snapshot may show pictures and styles, never run a script or load anything.
const BOARD_CSP: &str = "Content-Security-Policy: default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'\r\n";

const NO_BOARD: &str = r#"<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0d1117;color:#8b98a9;font:15px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;padding:16px}</style></head><body><p>Noch kein Board geteilt.<br>Öffne im Cockpit ein Board — es erscheint hier von selbst.</p></body></html>"#;

/// The phone pages run their own inline script, talk only to this server and frame only the board.
const PAGE_CSP: &str = "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; img-src data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n";

/// A calm page instead of the app when the link no longer opens it (no script, nothing about the keys).
fn gone_page(expired: Option<Role>) -> String {
    let (head, sub) = match expired {
        Some(Role::Owner) => ("Link abgelaufen – scanne den QR-Code neu", "Der Link galt nur für eine Weile. Im Cockpit: Einstellungen → Phone remote → QR code."),
        Some(Role::Viewer) => ("Link abgelaufen", "Dieser Link zum Mitlesen galt nur für eine Weile – frag nach einem neuen."),
        None => ("Dieser Link gilt nicht (mehr) – scanne den QR-Code neu", "Im Cockpit: Einstellungen → Phone remote → QR code."),
    };
    format!(
        r#"<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Robs AI Cockpit</title><style>body{{margin:0;background:#0d1014;color:#d6dde6;font:15px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;padding:16px}}.logo{{width:34px;height:34px;margin:0 auto 14px;border-radius:50%;background:#000;color:#22d66e;font-weight:700;display:grid;place-items:center}}p{{margin:6px auto;max-width:34ch}}.m{{color:#8a95a3;font-size:13.5px}}</style></head><body><div><div class="logo">R</div><p><b>{head}</b></p><p class="m">{sub}</p></div></body></html>"#
    )
}

/// 401: pages get the calm page, the API a short JSON the phone page understands.
fn deny(stream: &mut TcpStream, req: &Request, expired: Option<Role>) -> std::io::Result<()> {
    if req.method == "GET" && (req.path == "/" || req.path == "/board") {
        return respond_with(stream, "401 Unauthorized", "text/html; charset=utf-8", BOARD_CSP, gone_page(expired).as_bytes());
    }
    let body: &[u8] = if expired.is_some() { br#"{"error":"expired"}"# } else { br#"{"error":"denied"}"# };
    respond(stream, "401 Unauthorized", "application/json", body)
}

fn handle(mut stream: TcpStream, db: &Db, runtimes: &Runtimes, keys: &Mutex<Access>, board: &Mutex<Option<SharedBoard>>, digest: &Mutex<Option<AwayDigest>>, hq: &HqShare) -> std::io::Result<()> {
    let owner = |q: &str| matches!(authorize(&keys.lock(), param(q, "k").as_deref(), crate::db::now_ms() as u64), Auth::Ok(Role::Owner, _));
    let Some(req) = read_request(&mut stream, owner) else { return respond(&mut stream, "400 Bad Request", "text/plain", b"bad request") };
    let auth = authorize(&keys.lock(), param(&req.query, "k").as_deref(), crate::db::now_ms() as u64);
    let (role, expires) = match auth {
        Auth::Ok(role, expires) => (role, expires),
        Auth::Expired(role) => return deny(&mut stream, &req, Some(role)),
        Auth::Denied => return deny(&mut stream, &req, None),
    };
    // the view-only key: the board and its title, nothing else (enforced here, not only hidden)
    if role == Role::Viewer {
        return match (req.method.as_str(), req.path.as_str()) {
            ("GET", "/") => respond_with(&mut stream, "200 OK", "text/html; charset=utf-8", PAGE_CSP, VIEW_PAGE.as_bytes()),
            ("GET", "/api/state") => {
                let b = board.lock().as_ref().map(|b| json!({ "title": b.title, "ts": b.ts }));
                let body = json!({ "role": "view", "board": b, "now": crate::db::now_ms(), "expires": expires }).to_string();
                respond(&mut stream, "200 OK", "application/json", body.as_bytes())
            }
            ("GET", "/board") => serve_board(&mut stream, board),
            ("GET", _) => respond(&mut stream, "404 Not Found", "text/plain", b"not found"),
            _ => respond(&mut stream, "403 Forbidden", "application/json", br#"{"error":"view only"}"#),
        };
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/") => respond_with(&mut stream, "200 OK", "text/html; charset=utf-8", PAGE_CSP, PAGE.as_bytes()),
        ("GET", "/api/state") => {
            // everything but the (large) page itself
            let shared = board.lock().as_ref().map(|b| SharedBoard { html: String::new(), title: b.title.clone(), ts: b.ts, operator: b.operator.clone(), answer: b.answer.clone() });
            let away = digest.lock().clone();
            let mut v = state_json(db, runtimes, shared.as_ref(), away.as_ref());
            v["role"] = json!("owner");
            // permission requests waiting for an answer (plan 1.8) – only the owner may give it
            v["approvals"] = json!(crate::approvals::pending());
            v["expires"] = json!(expires);
            v["hq"] = json!(hq.data.lock().clone());
            respond(&mut stream, "200 OK", "application/json", v.to_string().as_bytes())
        }
        ("GET", "/board") => serve_board(&mut stream, board),
        ("POST", "/api/send") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let (id, text) = (v["id"].as_str().unwrap_or(""), v["text"].as_str().unwrap_or(""));
            // the operator learns that you read on the phone (short answers, the board read-only)
            let to_operator = board.lock().as_ref().and_then(|b| b.operator.clone()).is_some_and(|op| op == id);
            let text = if to_operator && !text.trim().is_empty() { format!("{PHONE_PREFIX}{}", text.trim()) } else { text.to_string() };
            match queue(runtimes, id, &text) {
                Ok(()) => respond(&mut stream, "200 OK", "application/json", b"{\"ok\":true}"),
                Err(e) => respond(&mut stream, "400 Bad Request", "application/json", json!({ "error": e.to_string() }).to_string().as_bytes()),
            }
        }
        ("POST", "/api/hq-answer") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let ok = hq.take(v["id"].as_str().unwrap_or(""), v["answer"].as_str().unwrap_or(""));
            respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes())
        }
        ("POST", "/api/hq-read") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let ok = hq.read(v["id"].as_str().unwrap_or(""));
            respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes())
        }
        ("POST", "/api/say") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let ok = hq.say(v["to"].as_str().unwrap_or(""), v["text"].as_str().unwrap_or(""));
            respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes())
        }
        ("POST", "/api/photo") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let ok = hq.photo(v["data"].as_str().unwrap_or(""), v["caption"].as_str().unwrap_or(""), v["cards"].as_bool().unwrap_or(false));
            respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes())
        }
        ("POST", "/api/voice") => {
            let body = match hq.hear(&req.body) {
                Ok(text) => json!({ "ok": true, "text": text }),
                Err(e) => json!({ "ok": false, "error": e }),
            };
            respond(&mut stream, "200 OK", "application/json", body.to_string().as_bytes())
        }
        ("POST", "/api/decide") => {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            // the answers to an agent's question, or what its plan should do differently (plan 5.5)
            if let (Some(id), true) = (v["id"].as_u64(), v["answers"].is_object() || v["change"].is_string()) {
                let answers = serde_json::from_value(v["answers"].clone()).unwrap_or_default();
                let ok = crate::approvals::reply(id, &answers, v["change"].as_str().unwrap_or(""), "phone");
                return respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes());
            }
            let choice = v["choice"].as_str().and_then(crate::approvals::Choice::parse);
            match (v["id"].as_u64(), choice) {
                (Some(id), Some(c)) => {
                    let ok = crate::approvals::decide(id, c, "phone");
                    respond(&mut stream, "200 OK", "application/json", json!({ "ok": ok }).to_string().as_bytes())
                }
                _ => respond(&mut stream, "400 Bad Request", "application/json", b"{\"error\":\"id and choice\"}"),
            }
        }
        _ => respond(&mut stream, "404 Not Found", "text/plain", b"not found"),
    }
}

fn serve_board(stream: &mut TcpStream, board: &Mutex<Option<SharedBoard>>) -> std::io::Result<()> {
    let html = board.lock().as_ref().map(|b| b.html.clone()).unwrap_or_else(|| NO_BOARD.to_string());
    respond_with(stream, "200 OK", "text/html; charset=utf-8", BOARD_CSP, html.as_bytes())
}

/// Same rules as the cockpit's input queue (typed once the CLI is ready).
pub fn queue(runtimes: &Runtimes, id: &str, text: &str) -> AppResult<()> {
    let text = text.trim_end();
    if text.trim().is_empty() || text.len() > 20_000 {
        return Err(AppError::invalid("Nothing to send"));
    }
    let mut rts = runtimes.lock();
    let rt = rts.get_mut(id).filter(|r| r.view.running && r.kind == "agent").ok_or_else(|| AppError::invalid("Session is not running"))?;
    rt.queue(text.to_string());
    Ok(())
}

fn state_json(db: &Db, runtimes: &Runtimes, shared: Option<&SharedBoard>, digest: Option<&AwayDigest>) -> Value {
    let sessions = crate::store::open_sessions(&db.0.lock()).unwrap_or_default();
    let rts = runtimes.lock();
    let operator = shared.and_then(|b| b.operator.as_deref());
    let list: Vec<Value> = sessions
        .into_iter()
        .filter(|s| s.kind == "agent")
        .map(|s| {
            let rt = rts.get(&s.id).map(|r| &r.view);
            let is_operator = operator == Some(s.id.as_str());
            // the operator's answer comes cleaned from the cockpit (no action block)
            let raw = if is_operator { shared.and_then(|b| b.answer.clone()).or_else(|| rt.and_then(|v| v.last_message.clone())) } else { rt.and_then(|v| v.last_message.clone()) };
            let last: Option<String> = raw.map(|m| m.chars().take(if is_operator { 4000 } else { 1500 }).collect());
            json!({
                "operator": is_operator,
                "id": s.id,
                "name": s.name,
                "provider": s.provider,
                "running": rt.is_some_and(|v| v.running),
                "status": rt.map(|v| v.status.clone()).unwrap_or(s.status),
                "notice": rt.and_then(|v| v.notice.clone()),
                "lastMessage": last,
                "pending": rt.is_some_and(|v| v.pending_input),
                "turnEndedAt": rt.and_then(|v| v.turn_ended_at),
            })
        })
        .collect();
    let board = shared.map(|b| json!({ "title": b.title, "ts": b.ts }));
    json!({ "sessions": list, "now": crate::db::now_ms(), "board": board, "digest": digest })
}

const PAGE: &str = include_str!("phone.html");

/// The page for the view-only key: the board (with the operator's answer in it), nothing to send.
const VIEW_PAGE: &str = r##"<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Board · nur lesen</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#0d1014;color:#d6dde6;font:15px system-ui,sans-serif}
header{position:sticky;top:0;background:#11151a;border-bottom:1px solid #222932;padding:12px 16px;display:flex;align-items:center;gap:10px}
.logo{width:26px;height:26px;flex:none;border-radius:50%;background:#000;color:#22d66e;font-weight:700;display:grid;place-items:center}
#h{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.muted{color:#5d6773;font-size:12px}#t{margin-left:auto;flex:none}
iframe{display:block;width:100%;height:calc(100dvh - 51px);border:0;background:#0d1117}
.gone{display:grid;place-items:center;min-height:90vh;text-align:center;padding:16px}.gone p{margin:6px auto;max-width:34ch}
</style></head><body>
<header><div class="logo">R</div><b id="h">Board</b><span class="muted">nur lesen</span><span class="muted" id="t"></span></header>
<iframe id="frame" title="Board (nur lesen)" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>
<script>
const k=new URLSearchParams(location.search).get('k');const $=id=>document.getElementById(id);let ts=-1,dead=false;
const hm=t=>new Date(t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
function gone(exp){dead=true;document.body.innerHTML=`<div class="gone"><div><div class="logo" style="margin:0 auto 14px">R</div><p><b>${exp?'Link abgelaufen – frag nach einem neuen Link':'Dieser Link gilt nicht (mehr) – frag nach einem neuen Link'}</b></p></div></div>`}
async function load(){try{const r=await fetch('/api/state?k='+k);if(r.status===401){const e=await r.json().catch(()=>({}));return gone(e.error==='expired')}if(!r.ok)throw 0;const d=await r.json();
$('t').textContent=hm(Date.now());$('h').textContent=d.board?d.board.title:'Board';
const n=d.board?d.board.ts:0;if(n===ts)return;ts=n;const f=$('frame');let y=0;try{y=f.contentWindow.scrollY||0}catch(e){}
f.onload=()=>{try{f.contentWindow.scrollTo(0,y)}catch(e){}};f.src='/board?k='+k+'&t='+n}catch(e){$('t').textContent='keine Verbindung'}}
load();setInterval(()=>{if(!dead)load()},5000);
</script></body></html>"##;

#[cfg(test)]
mod tests {
    use super::*;

    fn request(port: u16, raw: &str) -> String {
        // The accept loop polls every 150 ms; under a busy test run give it a moment.
        let mut s = (0..50)
            .find_map(|_| TcpStream::connect(("127.0.0.1", port)).ok().or_else(|| {
                std::thread::sleep(Duration::from_millis(100));
                None
            }))
            .expect("remote server did not start");
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        s.write_all(raw.as_bytes()).unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn key_is_required_and_state_is_served() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let rts: Runtimes = Default::default();
        let r = Remote::default();
        assert!(r.start(db.clone(), rts.clone(), 0, "short".into(), 0, None).is_err());
        // Port 0 is not reported back; pick a free port first.
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let key = "a".repeat(32);
        let info = r.start(db, rts, port, key.clone(), 0, None).unwrap();
        assert!(info.url.ends_with(&format!(":{port}/?k={key}")));
        std::thread::sleep(Duration::from_millis(200));
        assert!(request(port, "GET /api/state HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 401"));
        assert!(request(port, &format!("GET /api/state?k={} HTTP/1.1\r\n\r\n", "b".repeat(32))).starts_with("HTTP/1.1 401"));
        let ok = request(port, &format!("GET /api/state?k={key} HTTP/1.1\r\n\r\n"));
        assert!(ok.starts_with("HTTP/1.1 200") && ok.contains("\"sessions\":[]"), "{ok}");
        let page = request(port, &format!("GET /?k={key} HTTP/1.1\r\n\r\n"));
        assert!(page.contains("Robs AI Cockpit"));
        let body = r#"{"id":"nope","text":"hi"}"#;
        let sent = request(port, &format!("POST /api/send?k={key} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        assert!(sent.starts_with("HTTP/1.1 400") && sent.contains("not running"));
        // approvals from the phone (plan 1.8): waiting ones are listed, an answer to a gone one finds nothing
        assert!(ok.contains("\"approvals\":["), "{ok}");
        let body = r#"{"id":999999,"choice":"once"}"#;
        let d = request(port, &format!("POST /api/decide?k={key} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        assert!(d.starts_with("HTTP/1.1 200") && d.contains("\"ok\":false"), "{d}");
        let body = r#"{"id":1,"choice":"vielleicht"}"#;
        assert!(request(port, &format!("POST /api/decide?k={key} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len())).starts_with("HTTP/1.1 400"));
        // no board shared yet: a calm placeholder, and the state says so
        let none = request(port, &format!("GET /board?k={key} HTTP/1.1\r\n\r\n"));
        assert!(none.starts_with("HTTP/1.1 200") && none.contains("Noch kein Board"));
        assert!(request(port, &format!("GET /api/state?k={key} HTTP/1.1\r\n\r\n")).contains("\"board\":null"));
        let shared = SharedBoard { html: "<p>Plan</p>".into(), title: "Plan".into(), operator: Some("op1".into()), answer: Some("Fertig.".into()), ..Default::default() };
        assert!(r.share_board(shared).unwrap());
        let page = request(port, &format!("GET /board?k={key} HTTP/1.1\r\n\r\n"));
        assert!(page.contains("<p>Plan</p>") && page.contains("Content-Security-Policy: default-src 'none'"), "{page}");
        assert!(request(port, "GET /board HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 401"));
        let st = request(port, &format!("GET /api/state?k={key} HTTP/1.1\r\n\r\n"));
        assert!(st.contains("\"title\":\"Plan\"") && !st.contains("<p>Plan</p>"), "{st}");
        r.stop();
        // off: nothing is kept, a later share is ignored
        assert!(!r.share_board(SharedBoard { html: "x".into(), ..Default::default() }).unwrap());
        assert!(r.board.lock().is_none());
        assert!(r.share_board(SharedBoard { html: "x".repeat(MAX_SHARED_BOARD + 1), ..Default::default() }).is_err());
    }

    #[test]
    fn away_digest_is_served_while_on() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let line = |kind: &str, text: &str| AwayLine { kind: kind.into(), text: text.into(), anchor: None };
        // off: ignored
        assert!(!r.share_digest(1, vec![line("done", "Atlas ist fertig")]));
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let key = "c".repeat(32);
        r.start(db, Default::default(), port, key.clone(), 0, None).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        let many: Vec<AwayLine> = (0..20).map(|i| line("crew\"><x", &format!("Zeile {i} {}", "x".repeat(300)))).collect();
        assert!(r.share_digest(42, many));
        {
            let d = r.digest.lock();
            let d = d.as_ref().unwrap();
            assert_eq!(d.lines.len(), MAX_DIGEST_LINES);
            assert_eq!(d.lines[0].kind, "crewx", "only lowercase letters reach the page's class");
            assert_eq!(d.lines[0].text.chars().count(), MAX_DIGEST_CHARS);
        }
        assert!(r.share_digest(42, vec![line("done", "Atlas ist fertig"), line("quiet", "  ")]));
        let st = request(port, &format!("GET /api/state?k={key} HTTP/1.1\r\n\r\n"));
        assert!(st.contains("\"since\":42") && st.contains("Atlas ist fertig") && !st.contains("quiet"), "{st}");
        // back at the PC: no lines, the digest goes
        assert!(r.share_digest(42, vec![]));
        assert!(request(port, &format!("GET /api/state?k={key} HTTP/1.1\r\n\r\n")).contains("\"digest\":null"));
        assert!(request(port, &format!("GET /?k={key} HTTP/1.1\r\n\r\n")).contains("Seit du weg bist"));
        r.stop();
        assert!(r.digest.lock().is_none());
    }

    #[test]
    fn team_and_questions_reach_only_the_owner_and_are_answered_once() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let hq = || PhoneHq {
            people: vec![PhonePerson { name: "Mira".into(), ring: "waiting\"><x".into(), line: "Wartet".into() }],
            questions: vec![
                PhoneQuestion { id: "q-1".into(), from: "Mira".into(), text: "Netto?".into(), options: vec!["Netto".into(), "Brutto".into()] },
                PhoneQuestion { id: "bad\" id".into(), ..Default::default() },
            ],
            news: vec![
                PhoneNews { id: "n-1".into(), from: "Lea".into(), kind: "report".into(), text: "Alles grün".into() },
                PhoneNews { id: "n-2".into(), from: "Kai".into(), kind: "result".into(), text: "Fertig".into() },
            ],
            parties: vec![PhoneParty { id: "assistant:a1".into(), name: "Jana".into() }],
            numbers: vec![PhoneNumber { label: "Umsatz".into(), value: "31 k€".into(), ..Default::default() }],
            ..Default::default()
        };
        assert!(!r.share_hq(hq()), "off: ignored");
        let got: Arc<Mutex<Vec<(String, String)>>> = Default::default();
        let sink = got.clone();
        r.on_hq_answer(Arc::new(move |id: &str, a: Option<&str>| sink.lock().push((id.into(), a.unwrap_or("(gelesen)").into()))));
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (own, view) = ("h".repeat(32), "w".repeat(32));
        r.start(db, Default::default(), port, own.clone(), 0, Some((view.clone(), 0))).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        assert!(r.share_hq(hq()));
        let state = |k: &str| request(port, &format!("GET /api/state?k={k} HTTP/1.1\r\n\r\n"));
        let st = state(&own);
        assert!(st.contains("\"ring\":\"waitingx\"") && st.contains("Netto?") && !st.contains("bad"), "{st}");
        assert!(!state(&view).contains("Mira"), "colleagues do not see the team");
        let post = |k: &str, body: &str| request(port, &format!("POST /api/hq-answer?k={k} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        let body = r#"{"id":"q-1","answer":" Brutto "}"#;
        assert!(post(&view, body).starts_with("HTTP/1.1 403"));
        assert!(post(&own, r#"{"id":"q-1","answer":"  "}"#).contains("\"ok\":false"));
        assert!(post(&own, r#"{"id":"q-9","answer":"x"}"#).contains("\"ok\":false"));
        assert!(post(&own, body).contains("\"ok\":true"));
        assert!(post(&own, body).contains("\"ok\":false"), "a second tap finds nothing");
        // reading: once, only what is shared, a result stays for the computer
        assert!(st.contains("Alles grün"));
        let read = |k: &str, id: &str| {
            let b = format!("{{\"id\":\"{id}\"}}");
            request(port, &format!("POST /api/hq-read?k={k} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{b}", b.len()))
        };
        assert!(read(&view, "n-1").starts_with("HTTP/1.1 403"));
        assert!(read(&own, "n-2").contains("\"ok\":false"));
        assert!(read(&own, "n-1").contains("\"ok\":true"));
        assert!(read(&own, "n-1").contains("\"ok\":false"));
        assert_eq!(*got.lock(), vec![("q-1".to_string(), "Brutto".to_string()), ("n-1".to_string(), "(gelesen)".to_string())]);
        r.stop();
        assert!(r.hq.data.lock().is_none());
    }

    fn entry(key: &str, expires: u64) -> KeyEntry {
        KeyEntry { key: key.into(), expires }
    }

    #[test]
    fn keys_expire_and_roles_are_told_apart() {
        let (own, view) = ("o".repeat(32), "v".repeat(32));
        let access = Access { owner: entry(&own, 1_000), viewer: Some(entry(&view, 2_000)) };
        assert_eq!(authorize(&access, Some(&own), 999), Auth::Ok(Role::Owner, 1_000));
        assert_eq!(authorize(&access, Some(&view), 999), Auth::Ok(Role::Viewer, 2_000));
        // expiry is exact: at the stamp the key no longer opens anything
        assert_eq!(authorize(&access, Some(&own), 1_000), Auth::Expired(Role::Owner));
        assert_eq!(authorize(&access, Some(&view), 1_500), Auth::Ok(Role::Viewer, 2_000));
        assert_eq!(authorize(&access, Some(&view), 2_000), Auth::Expired(Role::Viewer));
        // wrong, missing, short or empty keys are simply denied (even against an empty table)
        for k in [None, Some(""), Some("short"), Some(&"x".repeat(32) as &str), Some(&own[..31])] {
            assert_eq!(authorize(&access, k, 0), Auth::Denied, "{k:?}");
        }
        assert_eq!(authorize(&Access::default(), Some(""), 0), Auth::Denied);
        assert_eq!(authorize(&Access { owner: entry(&own, 1_000), viewer: None }, Some(&view), 0), Auth::Denied);
    }

    #[test]
    fn expiry_is_clamped_and_keys_are_checked() {
        let now = 1_000_000;
        assert_eq!(clamp_expiry(0, now), now + DEFAULT_TTL_MS);
        assert_eq!(clamp_expiry(u64::MAX, now), now + MAX_TTL_MS, "never longer than 7 days");
        assert_eq!(clamp_expiry(now + 8 * 3_600_000, now), now + 8 * 3_600_000);
        assert_eq!(clamp_expiry(5, now), 5, "a past expiry stays past");
        let k = "k".repeat(32);
        assert!(make_access("short".into(), 0, None, now).is_err());
        assert!(make_access(k.clone(), 0, Some(("bad key with spaces and more".into(), 0)), now).is_err());
        assert!(make_access(k.clone(), 0, Some((k.clone(), 0)), now).is_err(), "the view key must differ");
        let a = make_access(k, 0, Some(("w".repeat(32), u64::MAX)), now).unwrap();
        assert_eq!(a.viewer.unwrap().expires, now + MAX_TTL_MS);
    }

    #[test]
    fn expired_and_replaced_keys_get_401() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let old = "e".repeat(32);
        // expired a moment ago (a restart with a stale key still starts, but opens nothing)
        let info = r.start(db, Default::default(), port, old.clone(), 1, None).unwrap();
        assert_eq!(info.expires, 1);
        std::thread::sleep(Duration::from_millis(200));
        let page = request(port, &format!("GET /?k={old} HTTP/1.1\r\n\r\n"));
        assert!(page.starts_with("HTTP/1.1 401") && page.contains("Link abgelaufen – scanne den QR-Code neu"), "{page}");
        assert!(page.contains("default-src 'none'") && !page.contains("<script"), "the 401 page runs nothing");
        assert!(!page.contains(&old), "the key is never echoed");
        let api = request(port, &format!("GET /api/state?k={old} HTTP/1.1\r\n\r\n"));
        assert!(api.starts_with("HTTP/1.1 401") && api.contains(r#"{"error":"expired"}"#) && !api.contains("sessions"), "{api}");
        let board = request(port, &format!("GET /board?k={old} HTTP/1.1\r\n\r\n"));
        assert!(board.starts_with("HTTP/1.1 401") && board.contains("Link abgelaufen"));
        let body = r#"{"id":"x","text":"hi"}"#;
        let sent = request(port, &format!("POST /api/send?k={old} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        assert!(sent.starts_with("HTTP/1.1 401") && sent.contains("expired"));
        // "New key": swapped live, the old one is no longer known at all
        let new = "n".repeat(32);
        let info = r.set_keys(new.clone(), 0, None).unwrap();
        assert!(info.url.ends_with(&format!(":{port}/?k={new}")) && info.expires > crate::db::now_ms() as u64);
        assert!(request(port, &format!("GET /api/state?k={new} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 200"));
        let gone = request(port, &format!("GET /?k={old} HTTP/1.1\r\n\r\n"));
        assert!(gone.starts_with("HTTP/1.1 401") && gone.contains("gilt nicht (mehr)"), "{gone}");
        assert!(request(port, &format!("GET /api/state?k={old} HTTP/1.1\r\n\r\n")).contains(r#"{"error":"denied"}"#));
        let ok = request(port, &format!("GET /?k={new} HTTP/1.1\r\n\r\n"));
        assert!(ok.contains("Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'") && ok.contains("connect-src 'self'"), "{ok}");
        r.stop();
        assert!(r.set_keys("m".repeat(32), 0, None).is_err(), "off: no keys to change");
    }

    #[test]
    fn view_only_key_sees_the_board_and_nothing_else() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (own, view) = ("p".repeat(32), "q".repeat(32));
        let info = r.start(db, Default::default(), port, own.clone(), 0, Some((view.clone(), 0))).unwrap();
        assert!(info.view_url.as_deref().is_some_and(|u| u.ends_with(&format!(":{port}/?k={view}"))));
        std::thread::sleep(Duration::from_millis(200));
        let shared = SharedBoard { html: "<p>Plan</p>".into(), title: "Plan".into(), operator: Some("op1".into()), answer: Some("Fertig.".into()), ..Default::default() };
        assert!(r.share_board(shared).unwrap());
        let dl = AwayLine { kind: "done".into(), text: "Atlas ist fertig".into(), anchor: Some("a1b2".into()) };
        assert!(r.share_digest(7, vec![dl]));
        // the view page: the board frame, no message box, no agent list
        let page = request(port, &format!("GET /?k={view} HTTP/1.1\r\n\r\n"));
        assert!(page.starts_with("HTTP/1.1 200") && page.contains("Board · nur lesen"), "{page}");
        assert!(!page.contains("textarea") && !page.contains("/api/send") && !page.contains("Agenten"));
        // its state: the board's title and stamp only — no sessions, no digest, no answer text
        let st = request(port, &format!("GET /api/state?k={view} HTTP/1.1\r\n\r\n"));
        assert!(st.contains(r#""role":"view""#) && st.contains(r#""title":"Plan""#), "{st}");
        assert!(!st.contains("sessions") && !st.contains("digest") && !st.contains("Atlas") && !st.contains("Fertig."), "{st}");
        assert!(request(port, &format!("GET /board?k={view} HTTP/1.1\r\n\r\n")).contains("<p>Plan</p>"));
        // sending is refused by the server, whatever the page shows
        let body = r#"{"id":"op1","text":"rm -rf"}"#;
        let sent = request(port, &format!("POST /api/send?k={view} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        assert!(sent.starts_with("HTTP/1.1 403") && sent.contains("view only"), "{sent}");
        assert!(request(port, &format!("GET /api/other?k={view} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 404"));
        // the owner keeps everything, with the digest's anchor
        let own_st = request(port, &format!("GET /api/state?k={own} HTTP/1.1\r\n\r\n"));
        assert!(own_st.contains(r#""role":"owner""#) && own_st.contains(r#""anchor":"a1b2""#) && own_st.contains("\"sessions\""), "{own_st}");
        // revoking the view key: the colleague's link stops at once
        let info = r.set_keys(own.clone(), 0, None).unwrap();
        assert!(info.view_url.is_none());
        assert!(request(port, &format!("GET /?k={view} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 401"));
        assert!(request(port, &format!("GET /?k={own} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 200"));
        r.stop();
    }

    #[test]
    fn digest_anchors_stay_plain_tokens() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        r.start(db, Default::default(), port, "d".repeat(32), 0, None).unwrap();
        let l = |a: &str| AwayLine { kind: "news".into(), text: "Neu".into(), anchor: Some(a.into()) };
        assert!(r.share_digest(1, vec![l("ok12"), l("x\" onclick=\"y"), l(""), l(&"a".repeat(33))]));
        let anchors: Vec<Option<String>> = r.digest.lock().as_ref().unwrap().lines.iter().map(|x| x.anchor.clone()).collect();
        assert_eq!(anchors, vec![Some("ok12".into()), None, None, None]);
        r.stop();
    }

    #[test]
    fn a_second_start_on_the_same_port_takes_over() {
        // React's StrictMode (dev) and a quick off/on start the remote twice in a row: the old
        // listener must have let go of the port before the new one binds it (Windows has no reuse).
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (k1, k2) = ("f".repeat(32), "g".repeat(32));
        r.start(db.clone(), Default::default(), port, k1.clone(), 0, None).unwrap();
        std::thread::sleep(Duration::from_millis(50));
        r.start(db, Default::default(), port, k2.clone(), 0, None).expect("the port is free again");
        assert!(request(port, &format!("GET /api/state?k={k2} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 200"));
        assert!(request(port, &format!("GET /api/state?k={k1} HTTP/1.1\r\n\r\n")).starts_with("HTTP/1.1 401"));
        r.stop();
    }

    #[test]
    fn an_endless_request_line_is_cut_off() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        r.start(db, Default::default(), port, "h".repeat(32), 0, None).unwrap();
        let mut s = (0..50)
            .find_map(|_| TcpStream::connect(("127.0.0.1", port)).ok().or_else(|| {
                std::thread::sleep(Duration::from_millis(100));
                None
            }))
            .unwrap();
        s.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
        // more than any request may be, no line break, and the connection stays open
        let t = std::time::Instant::now();
        s.write_all(&vec![b'A'; MAX_HEAD as usize + 4096]).unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        assert!(out.starts_with("HTTP/1.1 400"), "{out}");
        assert!(t.elapsed() < Duration::from_secs(5), "answered at once, not after the read timeout: {:?}", t.elapsed());
        r.stop();
    }

    #[test]
    fn messages_photos_and_speech_come_from_the_owner_only() {
        let db = Arc::new(Db::new(crate::db::open_in_memory().unwrap()));
        let r = Remote::default();
        let got: Arc<Mutex<Vec<(String, Value)>>> = Default::default();
        let sink = got.clone();
        r.on_hq_input(Arc::new(move |k: &str, v| sink.lock().push((k.into(), v))), Arc::new(|s: &[f32]| Ok(format!("{} Werte", s.len()))));
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (own, view) = ("s".repeat(32), "z".repeat(32));
        r.start(db, Default::default(), port, own.clone(), 0, Some((view.clone(), 0))).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        let post = |k: &str, path: &str, body: &str| request(port, &format!("POST /api/{path}?k={k} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len()));
        let say = r#"{"to":"assistant:a1","text":" Wie weit? "}"#;
        assert!(post(&own, "say", say).contains("\"ok\":false"), "nobody is shared yet");
        r.share_hq(PhoneHq { parties: vec![PhoneParty { id: "assistant:a1".into(), name: "Jana".into() }], ..Default::default() });
        assert!(post(&view, "say", say).starts_with("HTTP/1.1 403"));
        assert!(post(&own, "say", r#"{"to":"assistant:b2","text":"x"}"#).contains("\"ok\":false"), "only who is on the list");
        assert!(post(&own, "say", say).contains("\"ok\":true"));
        // a photo bigger than an ordinary request: the owner may, a colleague and a stranger may not
        let photo = format!(r#"{{"data":"/9j/{}","caption":"Tafel"}}"#, "A".repeat(400_000));
        assert!(post(&own, "photo", &photo).contains("\"ok\":true"));
        assert!(post(&view, "photo", &photo).starts_with("HTTP/1.1 400"));
        assert!(post(&"n".repeat(32), "photo", &photo).starts_with("HTTP/1.1 400"));
        assert!(post(&own, "photo", r#"{"data":"javascript:alert(1)"}"#).contains("\"ok\":false"));
        assert!(post(&own, "voice", "abcdef").contains("3 Werte"));
        assert!(post(&own, "voice", "abc").contains("\"ok\":false"), "half a sample");
        assert!(post(&view, "voice", "abcd").starts_with("HTTP/1.1 403"));
        let got = got.lock();
        assert_eq!(got.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["say", "photo"]);
        assert!(got[0].1["text"] == "Wie weit?" && got[1].1["src"].as_str().unwrap().starts_with("data:image/jpeg;base64,/9j/") && got[0].1["id"] != got[1].1["id"]);
        r.stop();
    }

    #[test]
    fn only_home_network_peers() {
        for ok in ["127.0.0.1", "10.1.2.3", "172.16.0.9", "172.31.255.1", "192.168.178.23", "169.254.1.1", "::1", "fe80::1", "fd12:3456::1", "::ffff:192.168.0.5"] {
            assert!(is_lan_peer(ok.parse().unwrap()), "{ok}");
        }
        for bad in ["8.8.8.8", "172.32.0.1", "100.64.0.1", "2a00:1450::1", "::ffff:8.8.8.8"] {
            assert!(!is_lan_peer(bad.parse().unwrap()), "{bad}");
        }
    }
}
