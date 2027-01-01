// What the cockpit itself says about a session that waits (src-tauri/src/monitor.rs), in the room's
// words: the backend's notices are English constants, the user reads and hears their own language.

/** The CLI never reported its session (monitor.rs NOT_STARTED_NOTICE). */
export const isNotStarted = (notice: string | null | undefined) => /^Not started yet\b/.test(notice ?? "");

/** A question on the CLI's screen (monitor.rs DIALOG_NOTICE); `runtime.dialog` has its words. */
export const isDialogNotice = (notice: string | null | undefined) => /^It asks something before\b/.test(notice ?? "");

/** Typed, but still in the input box (monitor.rs NOT_SUBMITTED_NOTICE). */
export const isNotSubmitted = (notice: string | null | undefined) => /^Your text is in the input box\b/.test(notice ?? "");

/** One of the cockpit's own notices with the session's name; null for anything else (the CLI's own words). */
export function ownNotice(notice: string, name: string, de: boolean): string | null {
  const t = notice.trim();
  if (isNotStarted(t)) return de ? `${name} kommt nicht hoch. Ein Neustart hilft meistens.` : `${name} does not come up. A restart usually helps.`;
  if (isDialogNotice(t)) return de ? `${name} fragt dich etwas, bevor es weitergeht` : `${name} asks you something before going on`;
  if (isNotSubmitted(t)) return de ? `Dein Text steht bei ${name} in der Eingabezeile, ist aber nicht abgeschickt.` : `Your text is in ${name}'s input box but was not sent.`;
  if (/^Claude has a question for you/.test(t)) return de ? `${name} fragt dich etwas` : `${name} asks you something`;
  if (/^Claude has a plan for you/.test(t)) return de ? `${name} hat einen Plan für dich` : `${name} has a plan for you`;
  return null;
}
