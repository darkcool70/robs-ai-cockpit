import type { Session } from "./api";

/**
 * The interrupted sessions the banner may still offer: known, an agent (not a login/status
 * terminal), still open and not running again (the user may have resumed one by hand).
 * Order of `ids` is kept — the backend lists them in start order.
 */
export function resumable(ids: string[], sessions: Record<string, Session>): Session[] {
  const seen = new Set<string>();
  const out: Session[] = [];
  for (const id of ids) {
    const s = sessions[id];
    if (!s || seen.has(id)) continue;
    seen.add(id);
    if (s.kind === "agent" && !s.closed && !s.runtime?.running) out.push(s);
  }
  return out;
}

/**
 * How many sessions can be shown at once without asking which pane to give up: free panes plus
 * the room the grid may still grow to (Settings → max panes). Tabs mode shows one at a time.
 */
export function paneCapacity(tabs: boolean, freePanes: number, slots: number, max: number): number {
  if (tabs) return 1;
  return Math.max(0, freePanes) + Math.max(0, max - slots);
}

/** Resume at most `capacity` now (at least one, so a full workspace still moves on); the rest stay offered. */
export function splitForResume<T>(items: T[], capacity: number): { now: T[]; later: T[] } {
  const n = Math.max(1, capacity);
  return { now: items.slice(0, n), later: items.slice(n) };
}

export function resumeTexts(names: string[], en: boolean) {
  const n = names.length;
  const list = names.join(", ");
  return en
    ? {
        text: `${n === 1 ? "1 agent was" : `${n} agents were`} running when the cockpit closed: ${list}`,
        all: "Resume all",
        single: "Look at them",
        dismiss: "Dismiss",
        left: (k: number) => `${k} more waiting — press again once there is room.`,
      }
    : {
        text: `${n === 1 ? "1 Agent lief" : `${n} Agenten liefen`} beim Beenden: ${list}`,
        all: "Alle fortsetzen",
        single: "Einzeln ansehen",
        dismiss: "Ausblenden",
        left: (k: number) => `${k} weitere warten – nochmal drücken, sobald Platz ist.`,
      };
}
