// Approvals as cards (plan 1.8): the permission requests the broker holds (approvals.rs) – listed
// here as they come and go, answered by card, J / N, voice or the phone; the first answer counts.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import { useApp } from "../store";

export interface ApprovalAsk {
  id: number;
  session: string;
  name: string;
  room: string;
  tool: string;
  what: string;
  detail: string;
  risk: "low" | "mid" | "high";
  rule: string;
  at: number;
  deadline: number;
  /** „permit“: may it? (also when missing) · „question“: which one? · „plan“: go ahead like this? (plan 5.5) */
  kind?: "permit" | "question" | "plan";
  questions?: AskQuestion[];
  plan?: string;
  /** asked although a standing yes would cover it (plan 5.7): what it does, what the agent read before, and what private things it can see */
  guard?: { effect: string; after: string; private: string; /** an instruction smuggled into what it read */ quote?: string } | null;
}
export interface AskQuestion {
  question: string;
  header: string;
  options: { label: string; description: string }[];
  multi: boolean;
}
export const isPermit = (a: Pick<ApprovalAsk, "kind">) => !a.kind || a.kind === "permit";
export type ApprovalChoice = "once" | "session" | "room" | "no" | "terminal";

export const useApprovals = create<{ asks: ApprovalAsk[]; last: { id: number; choice: string; by?: string } | null }>(() => ({ asks: [], last: null }));

let started = false;
export function startApprovals() {
  if (started) return;
  started = true;
  void listen<ApprovalAsk>("approval-asked", (e) => useApprovals.setState((s) => ({ asks: [...s.asks.filter((a) => a.id !== e.payload.id), e.payload] })));
  void listen<{ id: number; choice: string; by?: string }>("approval-gone", (e) => useApprovals.setState((s) => ({ asks: s.asks.filter((a) => a.id !== e.payload.id), last: e.payload })));
  // what was asked before the window listened (a reload)
  void api.approvalsPending().then((asks) => useApprovals.setState({ asks })).catch(() => {});
}

export async function decideApproval(id: number, choice: ApprovalChoice, by = "card"): Promise<boolean> {
  useApprovals.setState((s) => ({ asks: s.asks.filter((a) => a.id !== id) }));
  return api.approvalDecide(id, choice, by).catch(() => false);
}

/** The user's own words: the answers to a question, or what a plan should do differently. */
export async function replyApproval(id: number, words: { answers?: Record<string, string>; change?: string }, by = "card"): Promise<boolean> {
  const kept = useApprovals.getState().asks;
  useApprovals.setState((s) => ({ asks: s.asks.filter((a) => a.id !== id) }));
  const ok = await api.approvalReply(id, words, by).catch(() => false);
  // not taken (an answer missing): what still waits comes back
  if (!ok) await api.approvalsPending().then((asks) => useApprovals.setState({ asks })).catch(() => useApprovals.setState({ asks: kept }));
  return ok;
}

/** Question text → answer; own words count instead of the pick, with several possible they come on top. Null: one is open. Pure. */
export function answersOf(qs: AskQuestion[], picks: string[][], texts: string[]): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const [i, q] of qs.entries()) {
    const own = (texts[i] ?? "").trim();
    // in the order of the options, whatever was clicked first
    const chosen = q.options.map((o) => o.label).filter((l) => picks[i]?.includes(l));
    const a = q.multi ? [...chosen, ...(own ? [own] : [])].join(", ") : own || chosen[0] || "";
    if (!a) return null;
    out[q.question] = a;
  }
  return qs.length ? out : null;
}

/** What a written answer to a question means: a number is that option, anything else the words; „a | b“ for several questions. Pure. */
export function writtenAnswers(qs: AskQuestion[], text: string): Record<string, string> | null {
  const parts = qs.length > 1 ? text.split("|") : [text];
  if (parts.length !== qs.length) return null;
  return answersOf(qs, qs.map(() => []), parts.map((p, i) => (/^\s*[1-9]\s*$/.test(p) ? qs[i].options[Number(p) - 1]?.label ?? "" : p)));
}

/** The request this session waits on at the broker (its CLI shows no dialog meanwhile), or null. */
export function approvalOf(sessionId: string): ApprovalAsk | null {
  return useApprovals.getState().asks.find((a) => a.session === sessionId) ?? null;
}

/** What a session's waiting question or plan says, as one sentence to speak or to send: „Anna fragt: … Blau oder Orange?“; null when none waits. */
export function askSentence(sessionId: string, name: string, de: boolean): string | null {
  const a = approvalOf(sessionId);
  if (!a || isPermit(a)) return null;
  if (a.kind === "plan") return de ? `${name} hat einen Plan: ${a.what}. Los, ändern oder nein?` : `${name} has a plan: ${a.what}. Go, change or no?`;
  const qs = a.questions ?? [];
  if (qs.length !== 1) return de ? `${name} hat ${qs.length} Fragen, die erste: ${a.what}` : `${name} has ${qs.length} questions, the first: ${a.what}`;
  const labels = qs[0].options.map((o) => o.label);
  const list = labels.length > 1 ? `${labels.slice(0, -1).join(", ")} ${de ? "oder" : "or"} ${labels[labels.length - 1]}?` : labels.join("");
  return `${name} ${de ? "fragt" : "asks"}: ${a.what} ${list}`.trim();
}

/** The answers of a waiting request, numbered like a CLI dialog's (for the operator and the agents' views). */
export const APPROVAL_OPTIONS: { n: string; choice: ApprovalChoice; label: string; de: string }[] = [
  { n: "1", choice: "once", label: "Yes", de: "Ja, einmal" },
  { n: "2", choice: "session", label: "Yes, for this session", de: "Diese Sitzung" },
  { n: "3", choice: "room", label: "Always in this room", de: "Immer in diesem Raum" },
  { n: "4", choice: "no", label: "No", de: "Nein" },
];

/** Why the user has to say yes themself, in one sentence; null: an ordinary request. Pure. */
export function guardLine(a: Pick<ApprovalAsk, "guard">, de: boolean): string | null {
  const g = a.guard;
  if (!g) return null;
  const [what, ...rest] = g.after.split(":");
  const who = rest.join(":");
  const after = ({
    message: de ? `eine Nachricht${who ? ` von ${who}` : ""}` : `a message${who ? ` from ${who}` : ""}`,
    pack: de ? "ein mitgegebenes Paket" : "a pack handed over",
    web: de ? `eine Webseite${who ? ` (${who})` : ""}` : `a web page${who ? ` (${who})` : ""}`,
    tool: de ? `Inhalte aus „${who}“` : `content from “${who}”`,
  } as Record<string, string>)[what];
  const does = ({
    delete: de ? "Das löscht etwas." : "This deletes something.",
    push: de ? "Das verändert etwas auf dem Server." : "This changes something on the server.",
    publish: de ? "Das veröffentlicht etwas." : "This publishes something.",
    send: de ? "Das schickt etwas nach draußen." : "This sends something outside.",
    setup: de ? "Das ändert etwas, das später von selbst läuft." : "This changes something that runs by itself later.",
    hidden: de ? "Der Befehl zeigt nicht offen, was er tut." : "The command does not show what it does.",
    tool: de ? "Das nutzt ein fremdes Werkzeug." : "This uses another server's tool.",
    web: de ? "Das ruft eine Adresse im Netz auf." : "This opens an address on the web.",
  } as Record<string, string>)[g.effect] ?? "";
  // started by itself (plan 7.4): nobody was there when it began
  if (what === "auto") return `${does} ${de ? `Die Automation „${who}“ will das tun.` : `The automation “${who}” wants to do it.`}`.trim();
  const read = after ? (de ? `Vorher gelesen: ${after}.` : `Read before: ${after}.`) : de ? "In diesem Raum kommen fremde Inhalte herein." : "Foreign content can come into this room.";
  const secret = !g.private ? "" : g.private === "room" ? (de ? " Der Raum ist vertraulich." : " The room is confidential.") : de ? ` Vertrauliches ist im Spiel (${g.private}).` : ` Something private is involved (${g.private}).`;
  const quote = !g.quote ? "" : de ? ` Darin stand eine Anweisung, die nicht von dir ist: „${g.quote}“` : ` It held an instruction that is not from you: “${g.quote}”`;
  return `${does} ${read}${quote}${secret}`.trim();
}

/** The numbered answers to this request: a permission's four, a plan's two, a (single) question's options. */
export function optionsOf(a: ApprovalAsk): { n: string; label: string; de: string }[] {
  if (a.kind === "plan") return [{ n: "1", label: "Go", de: "Los" }, { n: "2", label: "No", de: "Nein" }];
  if (a.kind === "question") return a.questions?.length === 1 ? a.questions[0].options.map((o, i) => ({ n: String(i + 1), label: o.label, de: o.label })) : [];
  // asked every time: no standing yes
  return a.guard ? APPROVAL_OPTIONS.filter((o) => o.choice === "once" || o.choice === "no") : APPROVAL_OPTIONS;
}

/** Answer a session's waiting request – by number (1–4) or yes / no, a question also in words; false when none waits. */
export function answerApprovalOf(sessionId: string, answer: string | boolean, by: string): boolean {
  const a = approvalOf(sessionId);
  if (!a) return false;
  if (a.kind === "question") {
    if (answer === false) void decideApproval(a.id, "no", by);
    const answers = typeof answer === "string" ? writtenAnswers(a.questions ?? [], answer) : null;
    if (answers) void replyApproval(a.id, { answers }, by);
    // a bare yes answers no question: it keeps waiting on its card
    return true;
  }
  if (a.kind === "plan") {
    const go = answer === true || answer === "1" ? "once" : answer === false || answer === "2" ? "no" : null;
    if (go) void decideApproval(a.id, go, by);
    else if (String(answer).trim()) void replyApproval(a.id, { change: String(answer).trim() }, by);
    return true;
  }
  const choice = typeof answer === "boolean" ? (answer ? "once" : "no") : APPROVAL_OPTIONS.find((o) => o.n === answer.trim())?.choice ?? "once";
  void decideApproval(a.id, choice, by);
  return true;
}

/** „ja“ / „nein“ / „immer“ said while a request waits: the answer to the oldest one. Pure. */
export function spokenApproval(text: string): ApprovalChoice | null {
  const t = text.toLowerCase().replace(/[.!?,]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(ja|jap|jo|ok|okay|yes|mach|erlaubt|einverstanden|ja klar|ja bitte|ja mach|freigeben)( (das|es|bitte|ruhig|nur einmal|einmal))*$/.test(t)) return "once";
  if (/^(ja )?(für |in )?(diese|der) sitzung( erlauben)?$|^(yes )?for this session$/.test(t)) return "session";
  if (/^(ja )?immer( (hier|in diesem raum|erlauben))?$|^(yes )?always( here)?$/.test(t)) return "room";
  if (/^(nein|nö|no|nope|lieber nicht|nicht erlauben|ablehnen|stopp?)( (danke|bitte|das nicht))*$/.test(t)) return "no";
  return null;
}

const plain = (s: string) => s.toLowerCase().replace(/[.!?,;:„“"'()]/g, " ").replace(/\s+/g, " ").trim();
const NTH = [/^(eins|1|erstens|(der|die|das) erste|(the )?first( one)?|one)$/, /^(zwei|2|zweitens|(der|die|das) zweite|(the )?second( one)?|two)$/, /^(drei|3|drittens|(der|die|das) dritte|(the )?third( one)?|three)$/, /^(vier|4|viertens|(der|die|das) vierte|(the )?fourth( one)?|four)$/];

/** What was said as the answer to a question or a plan: an option by its name or number, „Antwort: …“ in own words. Pure. */
export function spokenAsk(text: string, a: ApprovalAsk): { answers: Record<string, string> } | { change: string } | ApprovalChoice | null {
  const t = plain(text);
  if (a.kind === "plan") {
    const change = text.match(/^\s*(?:(?:den )?plan ändern|ändere? (?:den|am) plan|change the plan)\s*[:,.–-]?\s*(.+)$/is)?.[1]?.trim();
    if (change) return { change };
    if (/^(los|los gehts|los geht s|leg los|go|go ahead)$/.test(t)) return "once";
    const c = spokenApproval(text);
    return c === "once" || c === "no" ? c : null;
  }
  if (/^(entscheide?|entscheid) (du )?(es )?selbst$|^(you decide|decide yourself)$/.test(t)) return "no";
  // several questions at once: on the card
  if (a.questions?.length !== 1) return null;
  const q = a.questions[0];
  const own = text.match(/^\s*(?:meine )?(?:antwort|answer)(?: ist| is)?\s*[:,–-]?\s+(.+)$/is)?.[1]?.trim();
  const said = plain(own ?? text).replace(/^(ich (nehme|will|möchte)|nimm|nehmen wir|wir nehmen|lieber|i take|take)\s+/, "").replace(/\s+(bitte|please)$/, "").replace(/^(option|nummer|number|variante)\s+/, "");
  const bare = (s: string) => s.replace(/^(der|die|das|den|the)\s+/, "");
  const hit = q.options.find((o) => plain(o.label) === said || bare(plain(o.label)) === bare(said)) ?? q.options[NTH.findIndex((r) => r.test(said))];
  const answer = hit?.label ?? own;
  return answer ? { answers: { [q.question]: answer } } : null;
}

/** A spoken answer for the oldest waiting request it fits; true when it was one. */
/** What may ask you now: in the focus mode only your job (or all, while you look at them). Pure. */
export const askable = (asks: ApprovalAsk[], focus: { sid: string; peek: boolean } | null) => (!focus || focus.peek ? asks : asks.filter((a) => a.session === focus.sid));

export function answerApprovalBySpeech(text: string): boolean {
  const open = askable(useApprovals.getState().asks, useApp.getState().focusJob);
  for (const a of open.filter((x) => !isPermit(x))) {
    const s = spokenAsk(text, a);
    if (!s) continue;
    void (typeof s === "string" ? decideApproval(a.id, s, "voice") : replyApproval(a.id, s, "voice"));
    return true;
  }
  const first = open.find(isPermit);
  const c = first ? spokenApproval(text) : null;
  if (!first || !c) return false;
  void decideApproval(first.id, c, "voice");
  return true;
}
