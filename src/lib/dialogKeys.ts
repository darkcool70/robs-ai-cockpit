// Answering a CLI's select dialog (trust this folder, permission …) from its terminal screen.
// Claude Code 2.1 puts the cursor on "No, exit" in its trust dialog: a plain Enter would end it.
// So: find the options and the cursor, then move to the wanted answer and confirm.

import { api } from "./api";
import { answerApprovalOf } from "./approvals";

const MARK = /^(\s*)([❯›>])\s+(\S.*)$/;
const YES = /^(yes|ja|allow|trust|proceed|continue|accept)\b/i;
const NO = /^(no|nein|deny|exit|quit|cancel|reject)\b/i;

/** The options of the dialog on the screen (the cursor's block) and which one the cursor is on. */
export function dialogOptions(screen: string): { options: string[]; cursor: number } | null {
  const rows = screen.split(/\r?\n/).map((r) => r.replace(/\s+$/, ""));
  let at = -1;
  for (let i = rows.length - 1; i >= 0; i--) if (MARK.test(rows[i])) { at = i; break; }
  if (at < 0) return null;
  const m = rows[at].match(MARK)!;
  const col = rows[at].length - m[3].length; // where an option's text begins
  const option = (r: string) => {
    const t = r.trimStart();
    return !!t && r.length - t.length === col && !/^(enter|esc)\b.*(confirm|cancel)/i.test(t);
  };
  let top = at, end = at;
  while (top > 0 && option(rows[top - 1])) top--;
  while (end + 1 < rows.length && option(rows[end + 1])) end++;
  const label = (r: string) => (r.match(MARK)?.[3] ?? r.trim()).replace(/^\d+\.\s*/, "").trim();
  return { options: rows.slice(top, end + 1).map(label), cursor: at - top };
}

/** The key presses that pick "yes" (or "no") in the dialog: arrows to it, then Enter. Null when
 *  the screen shows no such answer (the caller falls back to Enter / Esc). */
export function dialogKeys(screen: string, yes: boolean): string[] | null {
  const d = dialogOptions(screen);
  if (!d || d.options.length < 2) return null;
  const want = d.options.findIndex((o) => (yes ? YES : NO).test(o));
  if (want < 0) return null;
  const step = want > d.cursor ? "\x1b[B" : "\x1b[A";
  return [...Array(Math.abs(want - d.cursor)).fill(step), "\r"];
}

/** Claude's or Codex' "do you trust this folder" question is on the screen. */
export function isTrustDialog(screen: string): boolean {
  return /trust (the files|this folder|the contents|this directory)|one you trust/i.test(screen) && !!dialogOptions(screen);
}

/** Answer the dialog of session `id`: reads its screen, presses the keys one by one (a CLI reads a
 *  burst of keys as one), Enter / Esc when the screen shows no options it understands. */
export async function answerDialog(id: string, yes: boolean): Promise<void> {
  // the question waits at the approval broker (plan 1.8): no dialog on the screen, answer it there
  if (answerApprovalOf(id, yes, "chat")) return;
  const screen = await api.ptyScreen(id).catch(() => "");
  const keys = dialogKeys(screen, yes) ?? [yes ? "\r" : "\x1b"];
  for (const [i, k] of keys.entries()) {
    if (i) await new Promise((ok) => setTimeout(ok, 140));
    await api.ptyWrite(id, k);
  }
}
