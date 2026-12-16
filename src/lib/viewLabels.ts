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

export function viewLabel(view: View, en: boolean): string {
  const l = LABELS[view];
  return l ? l[en ? 1 : 0] : view;
}
