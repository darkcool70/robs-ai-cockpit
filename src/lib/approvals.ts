// Approvals as cards (plan 1.8): the permission requests the broker holds (approvals.rs) – listed
// here as they come and go, answered by card, J / N, voice or the phone; the first answer counts.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";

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
}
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

/** The request this session waits on at the broker (its CLI shows no dialog meanwhile), or null. */
export function approvalOf(sessionId: string): ApprovalAsk | null {
  return useApprovals.getState().asks.find((a) => a.session === sessionId) ?? null;
}

/** The answers of a waiting request, numbered like a CLI dialog's (for the operator and the agents' views). */
export const APPROVAL_OPTIONS: { n: string; choice: ApprovalChoice; label: string; de: string }[] = [
  { n: "1", choice: "once", label: "Yes", de: "Ja, einmal" },
  { n: "2", choice: "session", label: "Yes, for this session", de: "Diese Sitzung" },
  { n: "3", choice: "room", label: "Always in this room", de: "Immer in diesem Raum" },
  { n: "4", choice: "no", label: "No", de: "Nein" },
];

/** Answer a session's waiting request – by number (1–4) or yes / no; false when none waits. */
export function answerApprovalOf(sessionId: string, answer: string | boolean, by: string): boolean {
  const a = approvalOf(sessionId);
  if (!a) return false;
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

/** A spoken yes / no for the oldest waiting request; true when it was one. */
export function answerApprovalBySpeech(text: string): boolean {
  const first = useApprovals.getState().asks[0];
  const c = first ? spokenApproval(text) : null;
  if (!first || !c) return false;
  void decideApproval(first.id, c, "voice");
  return true;
}
