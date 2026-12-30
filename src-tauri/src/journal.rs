//! The cockpit's journal: an append-only table in `cockpit.db` that records what became of every
//! message sent to a session — queued, typed into its terminal, arrived (the CLI began a turn with
//! it), answered, or dropped and why. No message can vanish unseen, the chat shows each one's way,
//! and the record outlives a restart of the app. Later kinds (tool use, approvals, card changes,
//! costs) go into the same table.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::{json, Value};

use crate::error::AppResult;

/// The steps of a message, in order; it ends answered, failed (an error ended its turn) or dropped.
pub const QUEUED: &str = "queued";
pub const TYPED: &str = "typed";
pub const ARRIVED: &str = "arrived";
pub const ANSWERED: &str = "answered";
pub const FAILED: &str = "failed";
pub const DROPPED: &str = "dropped";

/// Who wrote a message: you (typed, spoken or from the phone) or the cockpit itself (news of your
/// agents and results it passes on start with 📡).
pub const USER: &str = "user";
pub const COCKPIT: &str = "cockpit";

const MESSAGE: &str = "message";
/// How much of a message's words the journal keeps, and how much the live view carries.
const TEXT_KEEP: usize = 2000;
const TEXT_SHOWN: usize = 400;
/// Marks in front of a message: a voice turn, a message from the phone.
const VOICE_MARK: char = '🎙';
const PHONE_MARK: &str = "[Vom Handy]";

/// One row of the journal.
#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub ts: i64,
    pub kind: &'static str,
    pub actor: Option<String>,
    /// the session the message went to
    pub target: String,
    /// the message's id
    pub reference: String,
    pub state: &'static str,
    pub body: Value,
}

/// A message on its way, as the chat shows it until it was answered.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inflight {
    pub id: String,
    /// "user" or "cockpit"
    pub actor: String,
    /// its words, without what the cockpit adds for the AI
    pub text: String,
    /// queued | typed | arrived
    pub state: &'static str,
    /// since when it is in that state (epoch ms)
    pub since: i64,
    pub queued_at: i64,
    /// the whole text typed with it into the terminal (typed again after a restart if it did not
    /// arrive); messages typed together share it
    #[serde(skip)]
    pub delivery: Option<Arc<str>>,
}

/// The messages of one session on their way, and the journal rows their steps produce (the
/// monitor tick stores them).
#[derive(Debug, Default, Clone)]
pub struct Ways {
    pub inflight: Vec<Inflight>,
    pub out: Vec<Row>,
}

static SEQ: AtomicU64 = AtomicU64::new(0);

fn new_id(now: i64) -> String {
    format!("m{now:x}{:04x}", SEQ.fetch_add(1, Ordering::Relaxed) & 0xffff)
}

impl Ways {
    /// A message joined the queue; its id.
    pub fn queued(&mut self, session: &str, text: &str, now: i64) -> String {
        let id = new_id(now);
        let actor = actor_of(text);
        let mut body = json!({ "text": words(text, TEXT_KEEP) });
        if let Some(via) = via_of(text) {
            body["via"] = via.into();
        }
        self.out.push(Row { ts: now, kind: MESSAGE, actor: Some(actor.into()), target: session.into(), reference: id.clone(), state: QUEUED, body });
        self.inflight.push(Inflight { id: id.clone(), actor: actor.into(), text: words(text, TEXT_SHOWN), state: QUEUED, since: now, queued_at: now, delivery: None });
        id
    }

    /// Every message in state `from` goes on to `to`; returns how many did.
    fn step(&mut self, session: &str, from: &str, to: &'static str, now: i64, note: &Value) -> usize {
        self.step_where(session, |m| m.state == from, to, now, note)
    }

    /// Every message `pick` chooses goes on to `to`; returns how many did.
    fn step_where(&mut self, session: &str, pick: impl Fn(&Inflight) -> bool, to: &'static str, now: i64, note: &Value) -> usize {
        let mut n = 0;
        for m in self.inflight.iter_mut().filter(|m| pick(m)) {
            m.state = to;
            m.since = now;
            n += 1;
            self.out.push(Row { ts: now, kind: MESSAGE, actor: Some(m.actor.clone()), target: session.into(), reference: m.id.clone(), state: to, body: note.clone() });
        }
        n
    }

    /// The queue (`text`, everything waiting) was typed into the terminal.
    pub fn typed(&mut self, session: &str, text: &str, now: i64) {
        let delivery: Arc<str> = Arc::from(text);
        for m in self.inflight.iter_mut().filter(|m| m.state == QUEUED) {
            m.delivery = Some(delivery.clone());
        }
        self.step(session, QUEUED, TYPED, now, &Value::Null);
    }

    /// The deliveries (by when they were typed) in which one of the texts shows a typed message's
    /// words: everything typed with it went in with it (a long prompt may be reported cut short).
    /// A text with a time counts only from the typing on (two seconds' leeway for clocks): the
    /// same words said earlier — a second „weiter“ — are not this message.
    fn deliveries_in(&self, texts: &[(Option<i64>, String)]) -> Vec<i64> {
        let mut out: Vec<i64> = self
            .inflight
            .iter()
            .filter(|m| m.state == TYPED && texts.iter().any(|(ts, t)| ts.is_none_or(|ts| ts >= m.since - 2000) && found_in(&probe(&m.text), t)))
            .map(|m| m.since)
            .collect();
        out.dedup();
        out
    }

    /// The CLI began a turn after the typing: what was typed arrived. `prompt` is what the CLI
    /// reports as the turn's prompt, if anything: then only the deliveries whose words are in it
    /// arrived (one typed on top of another that was not sent yet may be lost), and if none is
    /// — the words were rewritten — everything typed until then.
    pub fn turn_started(&mut self, session: &str, prompt: Option<&str>, now: i64) {
        if !self.typed_until(now) {
            return;
        }
        let found = prompt.map(|p| self.deliveries_in(&[(None, p.to_string())])).unwrap_or_default();
        if found.is_empty() {
            self.step_where(session, |m| m.state == TYPED && now >= m.since - 500, ARRIVED, now, &json!({ "by": "turn" }));
        } else {
            self.step_where(session, |m| m.state == TYPED && found.contains(&m.since), ARRIVED, now, &json!({ "by": "prompt" }));
        }
    }

    /// The turn ended: what had arrived is answered and leaves the live view.
    pub fn turn_ended(&mut self, session: &str, now: i64) {
        self.step(session, ARRIVED, ANSWERED, now, &Value::Null);
        self.inflight.retain(|m| m.state != ANSWERED);
    }

    /// An error ended the turn (`kind` as in failure.rs): what had arrived got no answer.
    pub fn turn_failed(&mut self, session: &str, now: i64, kind: &str) {
        self.step(session, ARRIVED, FAILED, now, &json!({ "why": kind }));
        self.inflight.retain(|m| m.state != FAILED);
    }

    /// The process ended or the session was closed: nothing still on its way can arrive now.
    pub fn dropped(&mut self, session: &str, now: i64, why: &str) {
        for from in [QUEUED, TYPED, ARRIVED] {
            self.step(session, from, DROPPED, now, &json!({ "why": why, "was": from }));
        }
        self.inflight.clear();
    }

    /// Before the session starts again (its old process has ended). What was typed but not seen
    /// arriving is typed again in the new process — unless the conversation shows the CLI took it.
    /// What had arrived and was not answered yet was cut off (said, not repeated: the resumed
    /// conversation has it). Returns the text to queue in front of what waits.
    pub fn restart(&mut self, session: &str, now: i64, transcript: Option<&Path>) -> Option<String> {
        let typed = self.inflight.iter().any(|m| m.state == TYPED);
        let said = if typed { transcript.map(user_texts).unwrap_or_default() } else { Vec::new() };
        let took = self.deliveries_in(&said);
        self.step_where(session, |m| m.state == TYPED && took.contains(&m.since), ARRIVED, now, &json!({ "by": "transcript" }));
        self.step(session, ARRIVED, DROPPED, now, &json!({ "why": "restart", "was": ARRIVED }));
        self.inflight.retain(|m| m.state != DROPPED);
        // each delivery that did not arrive, once, in the order it was typed
        let mut again: Vec<Arc<str>> = Vec::new();
        for m in self.inflight.iter().filter(|m| m.state == TYPED) {
            if let Some(d) = &m.delivery {
                if !again.iter().any(|x| Arc::ptr_eq(x, d)) {
                    again.push(d.clone());
                }
            }
        }
        for m in self.inflight.iter_mut().filter(|m| m.state == TYPED) {
            m.delivery = None;
        }
        self.step(session, TYPED, QUEUED, now, &json!({ "again": "restart" }));
        (!again.is_empty()).then(|| again.iter().map(|d| d.as_ref()).collect::<Vec<_>>().join("\n\n"))
    }

    /// Something typed that a turn starting at `t` took (a turn can begin only after the typing;
    /// half a second of leeway for clocks).
    pub fn typed_until(&self, t: i64) -> bool {
        self.inflight.iter().any(|m| m.state == TYPED && t >= m.since - 500)
    }

    /// Something arrived that a turn ending at `t` answered.
    pub fn arrived_until(&self, t: i64) -> bool {
        self.inflight.iter().any(|m| m.state == ARRIVED && t >= m.since)
    }
}

/// Who wrote a queued text.
pub fn actor_of(text: &str) -> &'static str {
    if text.trim_start().starts_with('📡') { COCKPIT } else { USER }
}

fn via_of(text: &str) -> Option<&'static str> {
    let t = text.trim_start();
    if t.starts_with(PHONE_MARK) {
        Some("phone")
    } else if t.starts_with(VOICE_MARK) {
        Some("voice")
    } else {
        None
    }
}

/// The words of a message as the chat shows them: without the live snapshot and the notes the
/// cockpit adds for the AI, without the marks in front, line breaks kept; at most `n` characters.
pub fn words(text: &str, n: usize) -> String {
    let clean = crate::activity::clean_prompt(text).replace("\r\n", "\n");
    let mut s = match clean.find("[📡 Cockpit") {
        Some(i) => &clean[..i],
        None => &clean[..],
    }
    .trim();
    loop {
        let before = s;
        s = s.trim_start_matches(|c| c == VOICE_MARK || c == '\u{FE0F}').trim_start();
        if let Some(rest) = s.strip_prefix(PHONE_MARK) {
            s = rest.trim_start();
        }
        if s == before {
            break;
        }
    }
    if s.chars().count() <= n {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(n.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

/// What a session has cost so far (USD), written down when its turn is over.
pub fn cost_row(session: &str, usd: f64, now: i64) -> Row {
    Row { ts: now, kind: "cost", actor: None, target: session.into(), reference: String::new(), state: "total", body: json!({ "usd": usd }) }
}

fn flat(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// How a message is found again in what the CLI reports: its first words, flattened.
pub fn probe(words: &str) -> String {
    flat(words).chars().take(40).collect()
}

pub fn found_in(probe: &str, text: &str) -> bool {
    !probe.is_empty() && flat(text).contains(probe)
}

/// Your messages in the last part of a Claude transcript (flattened), with when they were said.
fn user_texts(transcript: &Path) -> Vec<(Option<i64>, String)> {
    let Ok(mut f) = std::fs::File::open(transcript) else { return Vec::new() };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    if f.seek(SeekFrom::Start(len.saturating_sub(256 * 1024))).is_err() {
        return Vec::new();
    }
    let mut buf = Vec::new();
    if f.read_to_end(&mut buf).is_err() {
        return Vec::new();
    }
    String::from_utf8_lossy(&buf)
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(|v| v.get("type").and_then(|t| t.as_str()) == Some("user"))
        .filter_map(|v| {
            let text = match v.pointer("/message/content") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Array(parts)) => {
                    let t: Vec<&str> = parts.iter().filter_map(|p| p.get("text").and_then(|x| x.as_str())).collect();
                    if t.is_empty() {
                        return None;
                    }
                    t.join("\n")
                }
                _ => return None,
            };
            let ts = v.get("timestamp").and_then(|t| t.as_str()).and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()).map(|d| d.timestamp_millis());
            Some((ts, flat(&text)))
        })
        .collect()
}

pub fn insert(c: &Connection, r: &Row) -> AppResult<()> {
    c.execute(
        "INSERT INTO journal(ts, kind, actor, target, ref, state, body) VALUES(?1,?2,?3,?4,?5,?6,?7)",
        params![r.ts, r.kind, r.actor, r.target, r.reference, r.state, (!r.body.is_null()).then(|| r.body.to_string())],
    )?;
    Ok(())
}

/// One step of a message's way.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub state: String,
    pub ts: i64,
    /// how it arrived ("prompt", "turn", "transcript"), why it was dropped ("exit", "restart",
    /// "app", "closed") and what it was then
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub was: Option<String>,
}

/// A message and its way.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Way {
    pub id: String,
    pub actor: Option<String>,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub via: Option<String>,
    pub steps: Vec<Step>,
}

/// The last `limit` messages sent to a session, oldest first, each with its way.
pub fn messages(c: &Connection, session: &str, limit: usize) -> AppResult<Vec<Way>> {
    let mut st = c.prepare(
        "SELECT ref, ts, actor, state, body FROM journal
         WHERE kind='message' AND target=?1 AND ref IN (
           SELECT ref FROM journal WHERE kind='message' AND target=?1 AND state='queued'
           GROUP BY ref ORDER BY MIN(ts) DESC LIMIT ?2)
         ORDER BY id",
    )?;
    let rows = st.query_map(params![session, limit as i64], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, String>(3)?, r.get::<_, Option<String>>(4)?))
    })?;
    let mut out: Vec<Way> = Vec::new();
    for row in rows {
        let (id, ts, actor, state, body) = row?;
        let body: Value = body.and_then(|b| serde_json::from_str(&b).ok()).unwrap_or(Value::Null);
        let s = |k: &str| body.get(k).and_then(|x| x.as_str()).map(str::to_string);
        let step = Step { state: state.clone(), ts, by: s("by"), why: s("why"), was: s("was") };
        match out.iter_mut().find(|w| w.id == id) {
            Some(w) => w.steps.push(step),
            None => out.push(Way { id, actor, text: s("text").unwrap_or_default(), via: s("via"), steps: vec![step] }),
        }
    }
    // the first step tells the order (a message queued again keeps its place)
    out.sort_by_key(|w| w.steps.first().map(|s| s.ts).unwrap_or(0));
    Ok(out)
}

/// When the app starts no process of the last run is alive: every message still on its way then
/// is dropped now — said in the journal, so the chat can offer to send it again.
pub fn close_open(c: &Connection, now: i64) -> AppResult<usize> {
    let open: Vec<(String, Option<String>, String, String)> = c
        .prepare(
            "SELECT j.ref, j.actor, j.target, j.state FROM journal j
             WHERE j.kind='message' AND j.state IN ('queued','typed','arrived')
               AND j.id = (SELECT MAX(id) FROM journal WHERE kind='message' AND ref=j.ref)",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Result<_, _>>()?;
    for (reference, actor, target, was) in &open {
        insert(c, &Row { ts: now, kind: MESSAGE, actor: actor.clone(), target: target.clone(), reference: reference.clone(), state: DROPPED, body: json!({ "why": "app", "was": was }) })?;
    }
    Ok(open.len())
}

/// Keep the journal for `days` days (90 unless set otherwise).
pub fn prune(c: &Connection, now: i64, days: i64) {
    let _ = c.execute("DELETE FROM journal WHERE ts < ?1", [now - days.max(1) * 86_400_000]);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn states(w: &Ways) -> Vec<(&str, &str)> {
        w.out.iter().map(|r| (r.reference.as_str(), r.state)).collect()
    }

    #[test]
    fn a_message_goes_queued_typed_arrived_answered() {
        let mut w = Ways::default();
        w.queued("s", "Räum das Board auf\n\n[📡 Cockpit 04.12. · board “Plan”\nAgents: none\n]", 1);
        assert_eq!(w.inflight[0].text, "Räum das Board auf");
        assert_eq!(w.inflight[0].actor, USER);
        w.typed("s", "Räum das Board auf …", 5);
        assert_eq!(w.inflight[0].state, TYPED);
        w.turn_started("s", Some("räum das   Board auf\n[📡 Cockpit"), 7);
        assert_eq!(w.inflight[0].state, ARRIVED);
        assert_eq!(w.out[2].body, json!({ "by": "prompt" }));
        w.turn_ended("s", 30);
        assert!(w.inflight.is_empty());
        let id = w.out[0].reference.clone();
        assert_eq!(states(&w), vec![(id.as_str(), QUEUED), (id.as_str(), TYPED), (id.as_str(), ARRIVED), (id.as_str(), ANSWERED)]);
        assert_eq!(w.out[0].body["text"], "Räum das Board auf", "the journal keeps your words, not the snapshot");
    }

    #[test]
    fn a_turn_ending_before_the_typing_answers_nothing_typed_later() {
        let mut w = Ways::default();
        w.queued("s", "eins", 1);
        // the previous turn ends while it still waits
        w.turn_ended("s", 2);
        assert_eq!(w.inflight[0].state, QUEUED);
        w.typed("s", "eins", 3);
        w.turn_ended("s", 4);
        assert_eq!(w.inflight[0].state, TYPED, "only what arrived is answered");
    }

    #[test]
    fn messages_typed_together_arrive_together() {
        let mut w = Ways::default();
        w.queued("s", "erste", 1);
        w.queued("s", "zweite", 2);
        w.typed("s", "erste\n\nzweite", 3);
        w.turn_started("s", None, 4);
        assert!(w.inflight.iter().all(|m| m.state == ARRIVED));
        assert_eq!(w.out.last().unwrap().body, json!({ "by": "turn" }));
    }

    #[test]
    fn a_prompt_with_only_some_deliveries_leaves_the_others_typed() {
        let mut w = Ways::default();
        w.queued("s", "Szenario 02", 1);
        w.queued("s", "Szenario 03", 1);
        w.typed("s", "Szenario 02\n\nSzenario 03", 2);
        w.queued("s", "Szenario 12", 3);
        // typed on top while the first was still in the input box: the CLI got only this one
        w.typed("s", "Szenario 12", 4);
        w.turn_started("s", Some("Szenario 12"), 5);
        let st: Vec<&str> = w.inflight.iter().map(|m| m.state).collect();
        assert_eq!(st, vec![TYPED, TYPED, ARRIVED]);
        // a restart types the lost delivery again, whole and once
        w.turn_ended("s", 6);
        assert_eq!(w.restart("s", 7, None).as_deref(), Some("Szenario 02\n\nSzenario 03"));
        assert!(w.inflight.iter().all(|m| m.state == QUEUED));
    }

    #[test]
    fn a_long_prompt_cut_short_still_takes_its_whole_delivery() {
        let mut w = Ways::default();
        w.queued("s", "vorne", 1);
        w.queued("s", "hinten, nicht mehr im Auszug", 1);
        w.typed("s", "vorne\n\nhinten, nicht mehr im Auszug", 2);
        w.turn_started("s", Some("vorne\n\nhin"), 3);
        assert!(w.inflight.iter().all(|m| m.state == ARRIVED));
    }

    #[test]
    fn several_deliveries_before_a_restart_are_all_typed_again() {
        let mut w = Ways::default();
        for (i, t) in ["eins", "zwei", "drei"].iter().enumerate() {
            w.queued("s", t, i as i64 * 10);
            w.typed("s", t, i as i64 * 10 + 1);
        }
        assert_eq!(w.restart("s", 50, None).as_deref(), Some("eins\n\nzwei\n\ndrei"));
    }

    #[test]
    fn news_of_the_cockpit_and_the_marks_in_front() {
        assert_eq!(actor_of("📡 Event: Agent fertig"), COCKPIT);
        assert_eq!(actor_of("🎙 Wie spät ist es?"), USER);
        assert_eq!(words("🎙 [Vom Handy] Wie spät?", 100), "Wie spät?");
        assert_eq!(words(&"x".repeat(10), 5), "xxxx…");
        let mut w = Ways::default();
        w.queued("s", "[Vom Handy] Bin unterwegs", 1);
        assert_eq!(w.out[0].body, json!({ "text": "Bin unterwegs", "via": "phone" }));
    }

    #[test]
    fn an_ending_process_drops_what_is_on_its_way_and_says_what_it_was() {
        let mut w = Ways::default();
        w.queued("s", "a", 1);
        w.typed("s", "a", 2);
        w.queued("s", "b", 3);
        w.dropped("s", 9, "exit");
        assert!(w.inflight.is_empty());
        let dropped: Vec<&Value> = w.out.iter().filter(|r| r.state == DROPPED).map(|r| &r.body).collect();
        assert_eq!(dropped, vec![&json!({ "why": "exit", "was": QUEUED }), &json!({ "why": "exit", "was": TYPED })]);
    }

    #[test]
    fn a_restart_types_again_what_did_not_arrive() {
        let mut w = Ways::default();
        w.queued("s", "noch nicht angekommen", 1);
        w.typed("s", "noch nicht angekommen", 2);
        w.queued("s", "wartet noch", 3);
        let again = w.restart("s", 5, None);
        assert_eq!(again.as_deref(), Some("noch nicht angekommen"));
        assert!(w.inflight.iter().all(|m| m.state == QUEUED));
        assert_eq!(w.out.last().unwrap().body, json!({ "again": "restart" }));
        // nothing typed twice: the second restart has nothing to type again
        assert_eq!(w.restart("s", 6, None), None);
    }

    #[test]
    fn a_restart_does_not_type_again_what_the_conversation_has() {
        let dir = tempfile::tempdir().unwrap();
        let t = dir.path().join("t.jsonl");
        std::fs::write(&t, "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"Mach  ein\\nDiagramm\"}}\n{\"type\":\"assistant\"}\n").unwrap();
        let mut w = Ways::default();
        w.queued("s", "Mach ein Diagramm", 1);
        w.typed("s", "Mach ein Diagramm", 2);
        assert_eq!(w.restart("s", 5, Some(&t)), None);
        assert!(w.inflight.is_empty(), "it arrived, its answer was cut off: said, not repeated");
        assert_eq!(w.out.last().unwrap().body, json!({ "why": "restart", "was": ARRIVED }));
    }

    #[test]
    fn the_same_words_said_earlier_are_not_this_message() {
        let dir = tempfile::tempdir().unwrap();
        let t = dir.path().join("t.jsonl");
        // „weiter“ an hour before; now it was typed again and did not arrive
        std::fs::write(&t, "{\"type\":\"user\",\"timestamp\":\"2026-12-04T08:00:00.000Z\",\"message\":{\"content\":\"weiter\"}}
").unwrap();
        let typed_at = chrono::DateTime::parse_from_rfc3339("2026-12-04T09:00:00.000Z").unwrap().timestamp_millis();
        let mut w = Ways::default();
        w.queued("s", "weiter", typed_at - 10);
        w.typed("s", "weiter", typed_at);
        assert_eq!(w.restart("s", typed_at + 5000, Some(&t)).as_deref(), Some("weiter"), "typed again, not taken for the old one");
        // said after the typing: it arrived
        std::fs::write(&t, "{\"type\":\"user\",\"timestamp\":\"2026-12-04T09:00:01.000Z\",\"message\":{\"content\":\"weiter\"}}
").unwrap();
        w.typed("s", "weiter", typed_at);
        assert_eq!(w.restart("s", typed_at + 5000, Some(&t)), None);
    }

    #[test]
    fn the_journal_keeps_the_way_and_closes_what_the_last_run_left_open() {
        let c = crate::db::open_in_memory().unwrap();
        let mut w = Ways::default();
        w.queued("s", "eins", 1);
        w.typed("s", "eins", 2);
        w.turn_started("s", Some("eins"), 3);
        w.turn_ended("s", 4);
        w.queued("s", "zwei", 5);
        w.queued("other", "anderswo", 6);
        for r in &w.out {
            insert(&c, r).unwrap();
        }
        assert_eq!(close_open(&c, 100).unwrap(), 2);
        assert_eq!(close_open(&c, 101).unwrap(), 0, "closed once");
        let ways = messages(&c, "s", 10).unwrap();
        assert_eq!(ways.len(), 2);
        assert_eq!(ways[0].text, "eins");
        assert_eq!(ways[0].steps.iter().map(|s| s.state.as_str()).collect::<Vec<_>>(), vec![QUEUED, TYPED, ARRIVED, ANSWERED]);
        assert_eq!(ways[0].steps[2].by.as_deref(), Some("prompt"));
        let last = ways[1].steps.last().unwrap();
        assert_eq!((last.state.as_str(), last.why.as_deref(), last.was.as_deref()), (DROPPED, Some("app"), Some(QUEUED)));
        assert_eq!(messages(&c, "s", 1).unwrap().len(), 1, "the newest only");
        assert_eq!(messages(&c, "s", 1).unwrap()[0].text, "zwei");
        prune(&c, 90 * 86_400_000 + 5, 90);
        assert_eq!(messages(&c, "s", 10).unwrap().len(), 1, "older than 90 days: gone");
    }
}
