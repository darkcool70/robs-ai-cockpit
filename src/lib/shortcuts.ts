// Which keys does the cockpit take, and which belong to the shell? Pure, so it can be tested.
//
// In a terminal, Ctrl+N / Ctrl+P / Ctrl+W (and every other plain Ctrl+letter) are readline / CLI keys:
// they go to the shell. The cockpit's own action for such a key is Ctrl+Shift+<same key> there.
// Outside a terminal nothing changes.

export type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export type AppAction = "help" | "new-session" | "new-pane" | "zoom" | "mute" | "palette" | "close" | "overview" | `pane-${number}`;

/** The cockpit action for this key event, or null when the key is not the cockpit's (it then goes on to the page / the shell). */
export function appAction(ev: KeyLike, inTerminal: boolean): AppAction | null {
  if (ev.key === "F1" && !ev.ctrlKey && !ev.altKey) return "help";
  if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return null;
  const k = ev.key.toLowerCase();
  if (ev.shiftKey) {
    if (k === "n") return "new-pane";
    if (k === "f") return "zoom";
    if (k === "m") return "mute";
    // the shell keeps plain Ctrl+P / Ctrl+W: in a terminal these are the cockpit's way in
    if (inTerminal && k === "p") return "palette";
    if (inTerminal && k === "w") return "close";
    return null;
  }
  if (!inTerminal) {
    if (k === "n") return "new-session";
    if (k === "p") return "palette";
    if (k === "w") return "close";
  }
  if (k === "0") return "overview";
  if (/^[1-9]$/.test(k)) return `pane-${Number(k) - 1}`;
  return null;
}

/** True when the event comes from inside a terminal (xterm's hidden textarea has focus). */
export function inTerminalTarget(target: EventTarget | null): boolean {
  const el = target as Element | null;
  return !!el?.closest?.(".xterm");
}
