import type { View } from "../store";

/** Names of the main views: German unless the voice language is English (as elsewhere in the app). */
const LABELS: Partial<Record<View, [de: string, en: string]>> = {
  chat: ["Chat", "Chat"],
  overview: ["Übersicht", "Overview"],
  workspace: ["Arbeitsbereich", "Workspace"],
  assistants: ["Assistenten", "Assistants"],
  voice: ["Stimme", "Voice"],
  tasks: ["Aufgaben", "Tasks"],
  review: ["Prüfen & Commit", "Review & commit"],
  pins: ["Angeheftet", "Pins"],
  loops: ["Schleifen & Vorlagen", "Loops & templates"],
  accounts: ["Konten", "Accounts"],
  usage: ["Verbrauch", "Usage"],
  history: ["Verlauf", "History"],
  security: ["Sicherheit", "Security"],
  settings: ["Einstellungen", "Settings"],
};

/** The sidebar (AL.6): two groups; the other views live as a tab inside a page of it. */
export const NAV_GROUPS: { de: string; en: string; views: View[] }[] = [
  { de: "Täglich", en: "Every day", views: ["chat", "overview", "workspace", "assistants", "tasks", "review", "history"] },
  { de: "Verwalten", en: "Manage", views: ["voice", "accounts", "settings"] },
];

/** A page with tabs: its own view first, then the views that moved into it. */
export const VIEW_TABS: Partial<Record<View, View[]>> = {
  tasks: ["tasks", "loops"],
  history: ["history", "pins"],
  accounts: ["accounts", "usage"],
  settings: ["settings", "security"],
};

/** The sidebar entry that is lit for a view (a moved view lights its page). */
export function navOf(view: View): View {
  for (const [page, tabs] of Object.entries(VIEW_TABS)) if (tabs!.includes(view)) return page as View;
  return view;
}

/** The tabs shown above a view, or null when its page has none. */
export function tabsOf(view: View): View[] | null {
  return VIEW_TABS[navOf(view)] ?? null;
}

export function viewLabel(view: View, en: boolean): string {
  const l = LABELS[view];
  return l ? l[en ? 1 : 0] : view;
}
