//! A question a CLI asks in its terminal – a list to choose from – read off the screen, so that it
//! is answered in the cockpit: as a card with the same choices, one click each. This is the net
//! under everything that has a better way (hooks for permissions, ready.rs for a start): whatever a
//! CLI comes up with in its next version, nobody has to open a terminal for it.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dialog {
    /// "folder", "tools", "access", "login", "theme", "permission", "limit" or "other"
    pub kind: &'static str,
    /// what it says above the choices (the last lines of it)
    pub text: Vec<String>,
    pub options: Vec<String>,
    /// the one the cursor is on
    pub cursor: usize,
}

static MARK: Lazy<Regex> = Lazy::new(|| Regex::new(r"^(\s*(?:│\s*)?)([❯›>])\s+(\S.*)$").unwrap());
static NUMBER: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\d{1,2}[.)]\s+").unwrap());
/// the line under a list that says how to answer it
static HINT: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\b(enter|return|space|esc)\b.{0,12}\b(to )?(confirm|continue|select|submit|choose|cancel|exit|quit|reject|proceed)\b|↑/↓.{0,14}(navigate|select|choose)|use (the )?arrow keys").unwrap());
/// an empty input box: whatever stands above it is over
static BOX: Lazy<Regex> = Lazy::new(|| Regex::new(r"^\s*(?:│\s*)?[❯›>]\s*│?\s*$").unwrap());
static RULE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[\s─━═╌│╭╮╰╯┌┐└┘|_-]*$").unwrap());

static FOLDER: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)trust this folder|a directory you created or one you trust|do you trust the (files|contents)|trust (the files|the contents) ").unwrap());
static TOOLS: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)new mcp servers? found|MCP servers may execute code").unwrap());
static ACCESS: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)bypass permissions mode").unwrap());
static LOGIN: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)select login method|sign in with (chatgpt|google|device code)|provide your own api key|log ?in method").unwrap());
static THEME: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)choose the text style").unwrap());
static PERMISSION: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)do you want to (proceed|make|create|allow|run|overwrite)|would you like to (run|make|apply)|requires approval|allow (this|the) (command|tool|edit)|approve|needs? (your )?(approval|permission)").unwrap());
static LIMIT: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)(usage|session|weekly|5-hour) limit|hit your .{0,20}limit|extra usage").unwrap());

fn clean(l: &str) -> String {
    l.trim_matches(|c: char| c.is_whitespace() || "│┃▎".contains(c)).to_string()
}

/// The list on the screen that waits for an answer, None when there is none. An input box with text
/// in it has the same mark in front: a list has a second choice or a line that says how to answer.
pub fn read(screen: &str) -> Option<Dialog> {
    let rows: Vec<&str> = screen.lines().map(|l| l.trim_end()).collect();
    let at = rows.iter().rposition(|r| MARK.is_match(r))?;
    let m = MARK.captures(rows[at])?;
    let col = rows[at][..m.get(3)?.start()].chars().count();
    let numbered = NUMBER.is_match(&m[3]);
    let text_at = |r: &str| -> Option<(usize, String)> {
        let t = r.trim_start_matches(|c: char| c.is_whitespace() || c == '│');
        (!t.is_empty()).then(|| (r.chars().count() - t.chars().count(), clean(t)))
    };
    // an option stands where the marked one's text stands; what is further in belongs to the one above
    let option = |r: &str| text_at(r).filter(|(c, t)| *c == col && !HINT.is_match(t) && !RULE.is_match(t) && (!numbered || NUMBER.is_match(t))).map(|x| x.1);
    // (numbered lists may be set apart by empty lines)
    let gap = |r: &str| numbered && clean(r).is_empty();
    let deeper = |r: &str| text_at(r).is_some_and(|(c, t)| c > col && !HINT.is_match(&t) && !RULE.is_match(&t));
    let (mut top, mut i) = (at, at);
    while i > 0 && at - i < 40 {
        i -= 1;
        if option(rows[i]).is_some() {
            top = i;
        } else if !deeper(rows[i]) && !gap(rows[i]) {
            break;
        }
    }
    let mut list: Vec<(usize, String)> = Vec::new();
    let mut end = at;
    for (n, r) in rows.iter().enumerate().skip(top) {
        let o = if n == at { Some(clean(&m[3])) } else { option(r) };
        match o {
            Some(o) => {
                list.push((n, NUMBER.replace(&o, "").into_owned()));
                end = n;
            }
            None if deeper(r) => end = n,
            None if gap(r) => {}
            None => break,
        }
    }
    let hint = rows[end + 1..].iter().take(8).any(|r| HINT.is_match(r));
    // below a list stands only how to answer it: text in an input box has the CLI's footer under it
    if list.len() < 2 && !(hint && numbered) || !(hint || numbered) {
        return None;
    }
    // a question waits at the bottom of the screen: one with more under it was answered, and only its words are left
    let below: Vec<&&str> = rows[end + 1..].iter().filter(|r| !RULE.is_match(r)).collect();
    let after = below.iter().rposition(|r| HINT.is_match(r)).map_or(below.len(), |i| below.len() - 1 - i);
    if below.iter().any(|r| BOX.is_match(r)) || after > if hint { 2 } else { 0 } {
        return None;
    }
    let text: Vec<String> = rows[..top].iter().rev().map(|r| clean(r)).skip_while(|t| t.is_empty() || RULE.is_match(t)).take_while(|t| t.is_empty() || !RULE.is_match(t)).filter(|t| !t.is_empty()).take(14).collect::<Vec<_>>().into_iter().rev().collect();
    let all = format!("{}\n{}", text.join(" "), list.iter().map(|x| x.1.as_str()).collect::<Vec<_>>().join("\n"));
    let kind = [(&FOLDER, "folder"), (&TOOLS, "tools"), (&ACCESS, "access"), (&THEME, "theme"), (&LOGIN, "login"), (&PERMISSION, "permission"), (&LIMIT, "limit")].into_iter().find(|(r, _)| r.is_match(&all)).map_or("other", |x| x.1);
    Some(Dialog { kind, text, cursor: list.iter().position(|x| x.0 == at).unwrap_or(0), options: list.into_iter().map(|x| x.1).collect() })
}

static YES: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^(yes|ja|trust|proceed|continue|accept|allow)\b").unwrap());
static NO: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)^(no|nein|continue without|quit|exit)\b").unwrap());

/// Which choice lets the agent work in the folder – only for the folder question.
pub fn yes_to_folder(d: &Dialog) -> Option<usize> {
    (d.kind == "folder").then(|| d.options.iter().position(|o| YES.is_match(o) && !NO.is_match(o))).flatten()
}

/// The key presses that pick choice `n`: arrows to it, then Enter.
pub fn keys(d: &Dialog, n: usize) -> Vec<&'static [u8]> {
    let (step, count): (&[u8], usize) = if n > d.cursor { (b"\x1b[B", n - d.cursor) } else { (b"\x1b[A", d.cursor - n) };
    let mut k = vec![step; count];
    k.push(b"\r");
    k
}

/// Press them one by one (a CLI reads a burst of keys as one). Before Enter the screen is read again:
/// the cursor must stand on what was chosen, or nothing is confirmed.
pub fn press(h: &crate::pty::PtyHandle, d: &Dialog, n: usize) -> crate::error::AppResult<()> {
    use crate::error::AppError;
    let want = d.options.get(n).ok_or_else(|| AppError::invalid("There is no such choice"))?;
    for k in keys(d, n) {
        if k == b"\r" {
            let mut there = false;
            for _ in 0..12 {
                there = read(&h.screen_text()).is_some_and(|x| x.options.get(x.cursor) == Some(want));
                if there {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(80));
            }
            if !there {
                return Err(AppError::invalid("The question has changed meanwhile. Look at it again."));
            }
        }
        h.write(k)?;
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
    Ok(())
}

/// The user's choice in a card. `options`: what the card showed – another question is not answered.
#[tauri::command(async)]
pub fn session_pick(state: tauri::State<crate::commands::AppState>, id: String, option: usize, options: Vec<String>) -> crate::error::AppResult<()> {
    use crate::error::AppError;
    let h = state.pty.get(&id).ok_or_else(|| AppError::invalid("The session is not running"))?;
    let d = read(&h.screen_text()).filter(|d| d.options == options).ok_or_else(|| AppError::invalid("The question has changed meanwhile. Look at it again."))?;
    press(&h, &d, option)?;
    if let Some(rt) = state.runtimes.lock().get_mut(&id) {
        rt.dialog_answered();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ADD: &str = "────────\n Adding a new directory:\n C:\\Users\\x\\kit\n This session hasn't worked here before. Is this a directory you created or one you trust?\n Claude Code'll be able to read, edit, and execute files here.\n Learn more: https://code.claude.com/docs/en/permissions\n ❯ No, start without it\n   Yes, add it\n enter to confirm · esc to exit\n";
    const TRUST: &str = "──────\n Trust this folder?\n │ C:\\Users\\x\\wor\n │ k\n Files here can run code without asking. Learn more: https://x\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel";
    const CODEX: &str = "  Folder access\n\n  C:\\x\\work\n\n  Trust this folder? Codex can read, edit, and run files here.\n\n› 1. Trust and continue       \n  2. Quit\n\n  enter continue · esc quit";
    const MCP: &str = "────\n  New MCP server found in this project: foo\n\n  MCP servers may execute code or access system resources.\n\n    Use this MCP server\n    Use this and all future MCP servers in this project\n  ❯ Continue without using this MCP server\n\n  enter to confirm · esc to reject";
    const LOGIN_CODEX: &str = "  Welcome to Codex\n  Sign in with ChatGPT to use Codex as part of your paid plan\n\n> 1. Sign in with ChatGPT\n     Usage included with Plus\n\n  2. Sign in with Device Code\n     Sign in from another device\n\n  3. Provide your own API key\n     Pay for what you use\n\n  Press enter to continue";
    const RUN_CODEX: &str = "• I will push now\n\n  Would you like to run the following command?\n\n  $ git push origin main\n\n› 1. Yes, proceed (y)\n  2. Yes, and don't ask again for commands that start with `git push` (p)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel";

    #[test]
    fn reads_the_real_questions() {
        for (s, kind, options, cursor, yes) in [(ADD, "folder", 2, 0, Some(1)), (TRUST, "folder", 2, 0, Some(1)), (CODEX, "folder", 2, 0, Some(0)), (MCP, "tools", 3, 2, None), (RUN_CODEX, "permission", 3, 0, None)] {
            let d = read(s).unwrap_or_else(|| panic!("{s}"));
            assert_eq!((d.kind, d.options.len(), d.cursor, yes_to_folder(&d)), (kind, options, cursor, yes), "{d:?}");
        }
        assert_eq!(read(TRUST).unwrap().text[0], "Trust this folder?");
        assert_eq!(read(CODEX).unwrap().options, ["Trust and continue", "Quit"]);
        let l = read(LOGIN_CODEX).unwrap();
        assert_eq!((l.kind, l.options.len()), ("login", 3), "{l:?}");
    }

    #[test]
    fn an_input_box_or_an_answer_is_no_question() {
        for s in [
            "────\n❯ \n────\n  ⏵⏵ auto mode on (shift+tab to cycle)",
            "────\n❯ schreib mir eine Liste\n  und noch eine Zeile\n────\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt",
            "› Ask Codex to do anything\n\n  GPT default · ~\\work\n  ? for shortcuts",
            "❯ /kit\n────\n  ❯ /kit:demo     (kit) a demo\n    /kit:other    (kit) another",
            // answered long ago, its words are still on the screen
            " WebSearch\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\nAntwort auf: Bitte\n> ",
            " Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n esc to cancel\n\n● Done.\n  It is pushed.\n  All green.",
            "● I see two ways:\n> 1. By hand\n  2. With a script\n\n  Which one do you want?",
            "● The dialog says „Yes, I trust this folder“.\n\n────\n❯ \n────",
            "",
        ] {
            assert_eq!(read(s), None, "{s}");
        }
    }

    #[test]
    fn arrows_to_the_choice_then_enter() {
        let d = read(MCP).unwrap();
        assert_eq!(keys(&d, 0), [b"\x1b[A".as_slice(), b"\x1b[A", b"\r"]);
        assert_eq!(keys(&d, 2), [b"\r".as_slice()]);
        assert_eq!(keys(&read(ADD).unwrap(), 1), [b"\x1b[B".as_slice(), b"\r"]);
    }
}
