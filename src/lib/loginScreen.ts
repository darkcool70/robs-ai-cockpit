// What a login CLI shows or asks right now, read from its terminal screen, so the login dialog can
// offer it as a code, a field or a button and nobody has to read the terminal.

import { dialogOptions } from "./dialogKeys";

/** What the CLI waits for. */
export type LoginAsk =
  | { kind: "choice"; question: string; options: string[]; cursor: number }
  | { kind: "yesno"; question: string }
  | { kind: "paste" }
  | { kind: "enter" };

export interface LoginScreen {
  /** The one-time code to enter in the browser. */
  code: string | null;
  ask: LoginAsk | null;
  /** The code was refused, or it ran out. */
  problem: "code" | "expired" | null;
}

const CODE = /(?<![\w-])[A-Z0-9]{4,5}-[A-Z0-9]{4,5}(?![\w-])/;
const PASTE = /\bpaste\b.{0,60}\bcode\b|\b(?:enter|type)\b.{0,30}\b(?:authori[sz]ation|verification) code\b|\bauthori[sz]ation code\b.{0,20}[:>]\s*$/i;
const ENTER = /\b(?:press|hit)\b.{0,12}\b(?:enter|return|any key)\b/i;
const YES_NO = /\s*[[(]y(?:es)?\/no?[\])]\s*[:?>]?\s*$/i;
const REFUSED = /\binvalid (?:\w+ )?code\b|\bincorrect code\b|\bcode (?:is |was )?(?:invalid|incorrect)\b|\bfull code was copied\b|\binvalid_grant\b/i;
const EXPIRED = /\bcode (?:has |is )?expired\b|\bexpired (?:\w+ )?code\b/i;

const lines = (screen: string) => screen.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** The one-time code: behind the word "code" in its line, or alone in one of the next lines. The
 *  last one counts (a new code is printed below the old one). */
export function loginCode(screen: string): string | null {
  const rows = lines(screen.replace(/https?:\/\/\S+/g, " "));
  for (let i = rows.length - 1; i >= 0; i--) {
    const at = rows[i].search(/\bcode\b/i);
    if (at < 0) continue;
    const same = rows[i].slice(at).match(CODE);
    if (same) return same[0];
    for (const r of rows.slice(i + 1, i + 4)) {
      const m = r.match(CODE);
      if (m && r.replace(m[0], "").replace(/[\s│|*]/g, "") === "") return m[0];
    }
  }
  return null;
}

/** The select menu near the end of the screen, with the lines above it as its question. */
function choice(screen: string): LoginAsk | null {
  const d = dialogOptions(screen);
  if (!d || d.options.length < 2) return null;
  const rows = lines(screen);
  let at = rows.length - 1;
  while (at >= 0 && !/^[❯›>]\s/.test(rows[at])) at--;
  const end = at - d.cursor + d.options.length;
  // further up it is an answered menu or an example, not the question of the moment
  if (rows.length - end > 4) return null;
  return { kind: "choice", question: rows.slice(Math.max(0, at - d.cursor - 6), at - d.cursor).join("\n"), ...d };
}

export function readLoginScreen(screen: string): LoginScreen {
  const rows = lines(screen);
  const end = rows.slice(-6);
  const code = loginCode(screen);
  const last = rows[rows.length - 1] ?? "";
  const ask: LoginAsk | null =
    choice(screen)
    ?? (YES_NO.test(last) ? { kind: "yesno", question: last.replace(YES_NO, "") } : null)
    // with a code of its own on the screen the CLI gives one, it does not want one
    ?? (!code && rows.some((r) => PASTE.test(r)) ? { kind: "paste" } : null)
    ?? (end.some((r) => ENTER.test(r)) ? { kind: "enter" } : null);
  const problem = end.some((r) => EXPIRED.test(r)) ? "expired" : end.some((r) => REFUSED.test(r)) ? "code" : null;
  return { code, ask, problem };
}

/** The arrow keys from the cursor to option `want`. */
export function arrowsTo(cursor: number, want: number): string[] {
  return Array(Math.abs(want - cursor)).fill(want > cursor ? "\x1b[B" : "\x1b[A");
}

/** A pasted code without the spaces and line breaks that come along when copying. */
export const cleanCode = (s: string): string => s.replace(/\s+/g, "");
