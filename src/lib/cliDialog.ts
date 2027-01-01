// What a CLI asks on its screen (src-tauri/src/dialog.rs), in the user's words. Pure.
import type { CliDialog, Session } from "./api";
import { isNotStarted, isNotSubmitted } from "./notices";

export interface Ask {
  title: string;
  /** more about it, in the CLI's own words */
  detail: string;
  /** `n`: the choice in the CLI's list */
  options: { n: number; label: string; full: string; tone: "yes" | "no" | "plain" }[];
}

const WORDS: [RegExp, string][] = [
  [/^yes,? (i trust|trust)|^trust and continue/i, "Ja, vertrauen"],
  [/^yes, add it/i, "Ja, dazunehmen"],
  [/^no, start without it/i, "Nein, ohne starten"],
  [/^no, exit|^quit$|^exit$/i, "Nein, beenden"],
  [/^yes, i accept/i, "Ja, verstanden"],
  [/^use this and all future/i, "Alle Werkzeuge des Projekts nutzen"],
  [/^use this mcp/i, "Dieses Werkzeug nutzen"],
  [/^continue without/i, "Ohne weitermachen"],
  [/^yes\b.*don.t ask again/i, "Ja, nicht mehr fragen"],
  [/^yes\b/i, "Ja"],
  [/^no\b.*(tell|differently)/i, "Nein"],
  [/^no\b/i, "Nein"],
  [/^stop and wait/i, "Anhalten und warten"],
  [/^cancel$/i, "Abbrechen"],
];

export function askOf(d: CliDialog, name: string, de: boolean): Ask {
  const body = d.text.join(" ").replace(/\s+/g, " ").replace(/Learn more:? \S+/gi, "").trim();
  const title: Record<CliDialog["kind"], [string, string]> = {
    folder: [`Darf ${name} in diesem Ordner arbeiten?`, `May ${name} work in this folder?`],
    tools: [`Das Projekt bringt Werkzeuge mit. Soll ${name} sie nutzen?`, `The project brings tools. Should ${name} use them?`],
    access: [`${name} soll ohne Rückfragen arbeiten. Wirklich?`, `${name} is to work without asking. Really?`],
    login: [`${name} braucht ein angemeldetes Konto`, `${name} needs a signed-in account`],
    theme: [`${name} startet zum ersten Mal: Welche Farben?`, `${name} starts for the first time: which colours?`],
    permission: [`${name} bittet um Erlaubnis`, `${name} asks for permission`],
    limit: [`${name} ist am Kontingent angekommen`, `${name} has reached the quota`],
    other: [`${name} fragt`, `${name} asks`],
  };
  // the folder question is known: what it means in plain words, and which folder
  const dir = d.kind === "folder" ? d.text.find((l) => /^([A-Z]:[\\/]|\/|~)/i.test(l)) : undefined;
  return {
    title: title[d.kind][de ? 0 : 1],
    detail: dir ? `${de ? "Agenten können dort Dateien lesen und ändern und Programme starten." : "Agents can read and change files and run programs there."} ${dir}` : body.length > 400 ? `${body.slice(0, 400)} …` : body,
    options: d.options.map((full, n) => ({
      n,
      full,
      label: (de && WORDS.find(([re]) => re.test(full))?.[1]) || full.replace(/\s*\((?:[a-z]|esc)\)$/i, "").slice(0, 70),
      tone: /^(no|quit|exit|cancel)\b/i.test(full) ? "no" : /^(yes|trust|allow|proceed)\b/i.test(full) ? "yes" : "plain",
    })),
  };
}

/** What the user can settle for this session outside the approvals: a question on its screen, text
 *  that was not sent, a start that hangs, a login that
 *  is no longer valid. Null: nothing. */
export function stuckOf(s: Session | undefined): "ask" | "unsent" | "slow" | "login" | null {
  const r = s?.runtime;
  if (!r?.running || s?.kind !== "agent") return null;
  if (r.dialog) return "ask";
  if (r.status === "error" && r.error?.kind === "auth" && s.accountId) return "login";
  return isNotSubmitted(r.notice) ? "unsent" : isNotStarted(r.notice) ? "slow" : null;
}
