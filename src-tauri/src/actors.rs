//! Who works in the cockpit: you, the cockpit itself, every assistant and every agent – each with
//! one lasting id, a name and one of eight tones (the colours live in the CSS, checked for dark
//! and light). And what they did to the cards of a board (journal, kind "card").
//!
//! Ids: "you", "cockpit", "assistant:<id>", "agent:<session>".
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

pub const YOU: &str = "you";
pub const COCKPIT: &str = "cockpit";
pub const CARD: &str = "card";
const TONES: i64 = 8;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Actor {
    pub id: String,
    /// empty for you and the cockpit until you give a name (the interface says „Du“ / "You")
    pub name: String,
    pub tone: i64,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub session: Option<String>,
    /// you chose the name: it no longer follows the session's
    pub custom: bool,
}

/// Enter everyone who is here now and return the register (the newest 1000).
/// A session that belongs to an assistant is that assistant, not an agent of its own.
pub fn sync(c: &mut Connection, now: &str) -> AppResult<Vec<Actor>> {
    let tx = c.transaction()?;
    tx.execute("INSERT OR IGNORE INTO actors(id,name,tone,created_at) VALUES('you','',0,?1),('cockpit','',-1,?1)", [now])?;
    // a session is created a moment before its assistant has it
    tx.execute("DELETE FROM actors WHERE id IN (SELECT 'agent:' || session_id FROM assistants WHERE session_id IS NOT NULL)", [])?;
    let mut here: Vec<(String, String, Option<String>, Option<String>, Option<String>)> = tx
        .prepare(
            "SELECT 'assistant:' || a.id, a.name, s.provider, COALESCE(s.model, a.model), a.session_id
             FROM assistants a LEFT JOIN sessions s ON s.id = a.session_id ORDER BY a.created_at",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<_, _>>()?;
    here.extend(
        tx.prepare(
            "SELECT 'agent:' || id, name, provider, COALESCE(model, requested_model), id FROM sessions
             WHERE kind='agent' AND closed=0 AND id NOT IN (SELECT session_id FROM assistants WHERE session_id IS NOT NULL)
             ORDER BY created_at",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?
        .collect::<Result<Vec<_>, _>>()?,
    );
    // a new one gets the tone that the fewest of those who are here wear (tone 0 is yours)
    let mut worn = vec![0usize; TONES as usize];
    let mut fresh = Vec::new();
    for (id, name, provider, model, session) in &here {
        // "Research prices · Codex work": the part after the dot is the account
        let short: String = name.split(" · ").next().unwrap_or(name).trim().chars().take(60).collect();
        match tx.query_row("SELECT tone FROM actors WHERE id=?1", [id], |r| r.get::<_, i64>(0)).optional()? {
            Some(t) => {
                if (1..TONES).contains(&t) {
                    worn[t as usize] += 1;
                }
                tx.execute(
                    "UPDATE actors SET name=CASE WHEN custom=1 THEN name ELSE ?2 END, provider=COALESCE(?3,provider), model=COALESCE(?4,model), session=?5 WHERE id=?1",
                    params![id, short, provider, model, session],
                )?;
            }
            None => fresh.push((id, short, provider, model, session)),
        }
    }
    for (id, name, provider, model, session) in fresh {
        let tone = (1..TONES).min_by_key(|t| (worn[*t as usize], *t)).unwrap_or(1);
        worn[tone as usize] += 1;
        tx.execute(
            "INSERT INTO actors(id,name,tone,provider,model,session,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![id, name, tone, provider, model, session, now],
        )?;
    }
    tx.commit()?;
    list(c)
}

pub fn list(c: &Connection) -> AppResult<Vec<Actor>> {
    Ok(c.prepare("SELECT id,name,tone,provider,model,session,custom FROM actors ORDER BY created_at DESC, rowid DESC LIMIT 1000")?
        .query_map([], |r| {
            Ok(Actor { id: r.get(0)?, name: r.get(1)?, tone: r.get(2)?, provider: r.get(3)?, model: r.get(4)?, session: r.get(5)?, custom: r.get::<_, i64>(6)? != 0 })
        })?
        .collect::<Result<_, _>>()?)
}

/// Your name and colour for someone. An empty name gives the own one back (at the next `sync`).
/// An assistant keeps the name it has in its room.
pub fn set(c: &Connection, id: &str, name: Option<&str>, tone: Option<i64>) -> AppResult<()> {
    if let Some(t) = tone {
        if !(0..TONES).contains(&t) {
            return Err(AppError::invalid("No such colour"));
        }
        c.execute("UPDATE actors SET tone=?2 WHERE id=?1", params![id, t])?;
    }
    if let Some(n) = name {
        if id.starts_with("assistant:") {
            return Err(AppError::invalid("An assistant is renamed in its own settings"));
        }
        let n: String = n.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
        if n.is_empty() {
            c.execute("UPDATE actors SET custom=0, name=COALESCE((SELECT s.name FROM sessions s WHERE s.id=actors.session),'') WHERE id=?1", [id])?;
        } else {
            c.execute("UPDATE actors SET custom=1, name=?2 WHERE id=?1", params![id, n])?;
        }
    }
    Ok(())
}

/// What happened to one card: "added", "changed" or "removed", and which parts of it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardStep {
    pub card: String,
    pub actor: String,
    pub state: String,
    #[serde(default)]
    pub ts: i64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub fields: Vec<String>,
}

pub fn log_cards(c: &mut Connection, board: &str, steps: &[CardStep], now: i64) -> AppResult<()> {
    let tx = c.transaction()?;
    {
        let mut st = tx.prepare("INSERT INTO journal(ts,kind,actor,board,ref,state,body) VALUES(?1,'card',?2,?3,?4,?5,?6)")?;
        for s in steps.iter().take(500) {
            if !["added", "changed", "removed"].contains(&s.state.as_str()) {
                continue;
            }
            let title: String = s.title.chars().take(80).collect();
            let ts = if s.ts > 0 && s.ts <= now { s.ts } else { now };
            st.execute(params![ts, s.actor, board, s.card, s.state, json!({ "title": title, "fields": s.fields }).to_string()])?;
        }
    }
    tx.commit()?;
    Ok(())
}

/// The last `limit` steps of a card, newest first.
pub fn card_history(c: &Connection, board: &str, card: &str, limit: usize) -> AppResult<Vec<CardStep>> {
    Ok(c.prepare("SELECT ts,actor,state,body FROM journal WHERE ref=?2 AND kind='card' AND board=?1 ORDER BY ts DESC, id DESC LIMIT ?3")?
        .query_map(params![board, card, limit as i64], |r| {
            let body: Value = r.get::<_, Option<String>>(3)?.and_then(|b| serde_json::from_str(&b).ok()).unwrap_or(Value::Null);
            Ok(CardStep {
                card: card.to_string(),
                ts: r.get(0)?,
                actor: r.get::<_, Option<String>>(1)?.unwrap_or_default(),
                state: r.get(2)?,
                title: body["title"].as_str().unwrap_or_default().to_string(),
                fields: body["fields"].as_array().map(|a| a.iter().filter_map(|f| f.as_str().map(str::to_string)).collect()).unwrap_or_default(),
            })
        })?
        .collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        crate::db::open_in_memory().unwrap()
    }
    fn session(c: &Connection, id: &str, name: &str) {
        c.execute("INSERT INTO sessions(id,name,provider,cwd,created_at) VALUES(?1,?2,'codex','/w',?1)", [id, name]).unwrap();
    }
    fn assistant(c: &Connection, id: &str, session: &str) {
        c.execute("INSERT INTO assistants(id,name,avatar,session_id,created_at,updated_at) VALUES(?1,'Nova','preset:fox',?2,'t','t')", [id, session]).unwrap();
    }
    fn by<'a>(l: &'a [Actor], id: &str) -> &'a Actor {
        l.iter().find(|a| a.id == id).unwrap_or_else(|| panic!("no {id}"))
    }

    #[test]
    fn every_session_is_exactly_one_actor() {
        let mut c = db();
        session(&c, "s1", "Nova");
        session(&c, "s2", "Prices · Codex work");
        // the assistant has its session only a moment later
        assert!(sync(&mut c, "1").unwrap().iter().any(|a| a.id == "agent:s1"));
        assistant(&c, "n", "s1");
        let l = sync(&mut c, "2").unwrap();
        for s in ["s1", "s2"] {
            assert_eq!(l.iter().filter(|a| a.session.as_deref() == Some(s)).count(), 1, "{s}");
        }
        assert_eq!(by(&l, "assistant:n").name, "Nova");
        assert_eq!(by(&l, "agent:s2").name, "Prices");
        assert_ne!(by(&l, "assistant:n").tone, by(&l, "agent:s2").tone);
        // a new session of the assistant is still the same actor
        session(&c, "s3", "Nova");
        c.execute("UPDATE assistants SET session_id='s3'", []).unwrap();
        c.execute("UPDATE sessions SET closed=1 WHERE id='s1'", []).unwrap();
        let l = sync(&mut c, "3").unwrap();
        assert_eq!(by(&l, "assistant:n").session.as_deref(), Some("s3"));
        assert!(!l.iter().any(|a| a.id == "agent:s1" || a.id == "agent:s3"));
    }

    #[test]
    fn name_and_colour_stay_also_when_the_session_is_gone() {
        let mut c = db();
        session(&c, "s1", "Codex #1");
        sync(&mut c, "1").unwrap();
        set(&c, "agent:s1", Some("  Max  "), Some(5)).unwrap();
        c.execute("UPDATE sessions SET name='Codex #2'", []).unwrap();
        let l = sync(&mut c, "2").unwrap();
        assert_eq!((by(&l, "agent:s1").name.as_str(), by(&l, "agent:s1").tone), ("Max", 5));
        c.execute("DELETE FROM sessions", []).unwrap();
        assert_eq!(by(&sync(&mut c, "3").unwrap(), "agent:s1").name, "Max");
        session(&c, "s1", "Codex #2");
        set(&c, "agent:s1", Some(""), None).unwrap();
        assert_eq!(by(&sync(&mut c, "4").unwrap(), "agent:s1").name, "Codex #2");
        assert!(set(&c, "agent:s1", None, Some(8)).is_err());
        assert!(set(&c, "assistant:n", Some("X"), None).is_err());
    }

    #[test]
    fn a_card_tells_who_did_what() {
        let mut c = db();
        let step = |card: &str, actor: &str, state: &str, ts| CardStep { card: card.into(), actor: actor.into(), state: state.into(), ts, title: "T".into(), fields: vec!["text".into()] };
        log_cards(&mut c, "b", &[step("k1", "agent:s1", "added", 5), step("k1", YOU, "changed", 9), step("k2", COCKPIT, "added", 9), step("k1", YOU, "nonsense", 9)], 10).unwrap();
        log_cards(&mut c, "other", &[step("k1", YOU, "removed", 9)], 10).unwrap();
        let h = card_history(&c, "b", "k1", 10).unwrap();
        assert_eq!(h.iter().map(|s| (s.actor.as_str(), s.state.as_str())).collect::<Vec<_>>(), [("you", "changed"), ("agent:s1", "added")]);
        assert_eq!(h[0].fields, ["text"]);
        // the messages do not see them
        assert!(crate::journal::messages(&c, "s1", 10).unwrap().is_empty());
    }
}
