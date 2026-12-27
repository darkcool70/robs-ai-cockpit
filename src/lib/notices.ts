// What the cockpit itself says about a session that waits (src-tauri/src/monitor.rs), in the room's
// words: the backend's notices are English constants, the user reads and hears their own language.

/** The CLI never reported its session (monitor.rs NOT_STARTED_NOTICE). */
export const isNotStarted = (notice: string | null | undefined) => /^Not started yet\b/.test(notice ?? "");

/** One of the cockpit's own notices with the session's name; null for anything else (the CLI's own words). */
export function ownNotice(notice: string, name: string, de: boolean): string | null {
  const t = notice.trim();
  if (isNotStarted(t)) return de ? `${name} kommt nicht hoch. Sieh ins Terminal oder starte neu.` : `${name} does not come up. Look at the terminal, or restart it.`;
  if (/^Answer the dialog in the terminal\b/.test(t)) return de ? `${name} wartet auf eine Antwort im Terminal. Deine Nachricht geht gleich danach raus.` : `${name} waits for an answer in the terminal. Your message goes out right after.`;
  if (/^Your text is in the input box\b/.test(t)) return de ? `Dein Text steht bei ${name} in der Eingabezeile, ist aber nicht abgeschickt. Drück Enter im Terminal.` : `Your text is in ${name}'s input box but was not sent. Press Enter in the terminal.`;
  if (/^Claude has a question for you/.test(t)) return de ? `${name} fragt dich etwas` : `${name} asks you something`;
  if (/^Claude has a plan for you/.test(t)) return de ? `${name} hat einen Plan für dich` : `${name} has a plan for you`;
  return null;
}
