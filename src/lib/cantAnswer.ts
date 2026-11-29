// The assistant cannot answer right now (its account hit the usage limit, its login expired, the
// provider is down): what it says — once, plainly — and for how long nothing more is sent to it.
// Pure (unit tested).
//
// Rob, 14.11.2026: „das Guthaben war alle und er ist immer weiter in einer Schleife gelaufen und
// hat gesagt ‚warte noch kurz, ich gebe dir gleich Bescheid‘ — anstatt dass er sagt, dass das
// Guthaben leer ist.“ A limit ends no turn the usual way, so the fillers („Moment.“, „Ich bin noch
// dran.“) ran on, and every new sentence started them again.
import type { Account, QuotaWindow, Session } from "./api";
import { pickFailoverAccount } from "./failover";
import { PROVIDERS } from "./providers";

export type Trouble = "limit" | "auth" | "model" | "server" | "network" | "request" | "unknown";

export interface CantAnswer {
  kind: Trouble;
  message: string;
  /** when it happened (ms) — one failure is told once */
  at: number;
}

/** The session's turn failed or it is rate-limited: why it cannot answer, else null. */
export function cantAnswer(s: Pick<Session, "runtime"> | undefined | null): CantAnswer | null {
  const rt = s?.runtime;
  if (!rt) return null;
  const message = rt.error?.message ?? rt.attention ?? "";
  const at = rt.error?.at ?? rt.turnEndedAt ?? 0;
  if (rt.status === "rate-limited") return { kind: "limit", message, at };
  if (rt.status === "error") return { kind: (rt.error?.kind as Trouble) ?? "unknown", message, at };
  return null;
}

/**
 * When a limit resets, from the CLI's own words („resets 2:20am (Europe/Berlin)“, „resets 11am“,
 * „resets at 14:30“): the next time the clock shows that after `at`. Null when it does not say.
 */
export function limitResetAt(message: string, at: number): number | null {
  const m = message.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  const base = new Date(at || Date.now());
  const t = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, min, 0, 0).getTime();
  return t > base.getTime() ? t : t + 24 * 3600_000;
}

const clock = (ms: number, en: boolean) => {
  const d = new Date(ms);
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (!en) return `${d.getHours()}:${mm} Uhr`;
  const h = d.getHours() % 12 || 12;
  return `${h}:${mm} ${d.getHours() < 12 ? "am" : "pm"}`;
};

/** One plain sentence (two at most) for the ear: what is wrong and what helps. No waiting phrases. */
export function cantAnswerSpeech(c: CantAnswer, en = false, offer?: Pick<LimitOffer, "label"> | null): string {
  switch (c.kind) {
    case "limit": {
      if (offer) return en ? `My usage limit is used up. I can go on right away with ${offer.label} — just say yes.` : `Mein Kontingent ist aufgebraucht. Ich kann sofort mit ${offer.label} weitermachen – sag einfach ja.`;
      const reset = limitResetAt(c.message, c.at);
      if (en) return reset ? `My usage limit is used up. I can go on at ${clock(reset, true)}.` : "My usage limit is used up, so I cannot answer right now.";
      return reset ? `Mein Kontingent ist aufgebraucht. Ab ${clock(reset, false)} kann ich weitermachen.` : "Mein Kontingent ist aufgebraucht, ich kann gerade nicht antworten.";
    }
    case "auth":
      return en ? "I am not logged in any more. Please log my account in again under Accounts." : "Ich bin nicht mehr angemeldet. Bitte melde mein Konto unter Accounts neu an.";
    case "model":
      return en ? "My account cannot use the model that is set. Please choose another model for me." : "Mein Konto darf das eingestellte Modell nicht nutzen. Bitte wähl ein anderes Modell für mich.";
    case "server":
      return en ? "The provider is overloaded right now. Please try again in a minute." : "Der Anbieter ist gerade überlastet. Versuch es bitte in einer Minute noch einmal.";
    case "network":
      return en ? "I have no connection right now. Please try again when the network is back." : "Ich habe gerade keine Verbindung. Versuch es bitte noch einmal, wenn das Netz wieder da ist.";
    case "request":
      return en ? "The provider rejected that request. A fresh chat usually helps." : "Der Anbieter hat die Anfrage abgelehnt. Ein neuer Chat hilft meistens.";
    default:
      return en ? "Something went wrong, I cannot answer right now." : "Da ist etwas schiefgegangen, ich kann gerade nicht antworten.";
  }
}

/**
 * Hold a new spoken message back? Only while a limit is in force — it would wait in the queue and
 * be carried out hours later, when nobody expects it. Other failures are often over a minute
 * later: the message goes out and the answer shows whether it works again.
 */
export function holdsMessages(c: CantAnswer | null, now = Date.now()): boolean {
  if (!c || c.kind !== "limit") return false;
  const reset = limitResetAt(c.message, c.at);
  return reset == null || now < reset;
}

// ---------------------------------------------------------------------------
// A used-up limit: go on right away with another account (if the user says yes)
// ---------------------------------------------------------------------------

/** Providers that can run the operator with the board tools (cockpit_tools, commands.rs). */
const BOARD_PROVIDERS: Account["provider"][] = ["claude", "codex"];

/** Another account the assistant could go on with. */
export interface LimitOffer {
  accountId: string;
  accountName: string;
  provider: Account["provider"];
  /** what is said: the provider's name, or the account's name when it is the same provider */
  label: string;
}

/**
 * The account to go on with when `current`'s limit is used up: logged in, not limited or avoided
 * (`avoid`: accounts whose model / login failed lately), of a provider that has the board tools —
 * the same provider first, the one with the most quota left. Null when there is none. Pure (unit tested).
 */
export function limitAlternative(
  current: { provider: Account["provider"]; accountId: string | null },
  accounts: Account[],
  quota: Record<string, QuotaWindow[]>,
  sessions: Pick<Session, "accountId" | "runtime" | "status">[],
  now = Date.now(),
  avoid?: ReadonlySet<string>,
): LimitOffer | null {
  const order = [current.provider, ...BOARD_PROVIDERS].filter((p, i, all) => BOARD_PROVIDERS.includes(p) && all.indexOf(p) === i);
  for (const provider of order) {
    const pick = pickFailoverAccount({ provider, accountId: current.accountId }, accounts, quota, sessions, now, avoid);
    if (!pick) continue;
    const label = provider === current.provider ? pick.name : PROVIDERS[provider as "claude" | "codex"].label;
    return { accountId: pick.id, accountName: pick.name, provider, label };
  }
  return null;
}

/** The toast button for the offer. */
export function continueLabel(offer: Pick<LimitOffer, "accountName">, en = false): string {
  return en ? `Continue with ${offer.accountName}` : `Mit ${offer.accountName} weitermachen`;
}

/** An open offer, as the speaking code sees it (the Pro operator fills `failoverHooks`). */
export interface OpenOffer extends LimitOffer {
  /** the button: carries the switch out */
  accept: () => void;
}

export const failoverHooks: {
  /**
   * The limit of this session was just said: open the offer for it (once per limit event; the same
   * open offer again when asked again). `heard`: a message that was held back and is re-sent on yes.
   */
  offer?: (sessionId: string, c: CantAnswer, heard?: string) => OpenOffer | null;
  /** An offer waits for exactly this answer: "yes" / "no" must reach the confirmation, not be held back. */
  answers?: (sessionId: string, text: string) => boolean;
} = {};
