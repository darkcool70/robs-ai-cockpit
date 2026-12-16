import type { Autonomy } from "./api";

export const AUTONOMY: { value: Autonomy; label: string; de: string; hint: Record<"claude" | "codex", string>; hintDe: Record<"claude" | "codex", string> }[] = [
  { value: "", label: "CLI default", de: "Standard des CLIs", hint: { claude: "Whatever your Claude settings say", codex: "Whatever your Codex config says" }, hintDe: { claude: "Was deine Claude-Einstellungen sagen", codex: "Was deine Codex-Konfiguration sagt" } },
  { value: "manual", label: "Manual", de: "Manuell", hint: { claude: "Asks before edits and commands", codex: "Read-only sandbox, asks for everything" }, hintDe: { claude: "Fragt vor Änderungen und Befehlen", codex: "Nur-Lese-Sandbox, fragt bei allem" } },
  { value: "plan", label: "Plan", de: "Erst planen", hint: { claude: "Plans first, changes nothing until approved", codex: "Read-only sandbox (analyse & plan)" }, hintDe: { claude: "Plant zuerst, ändert nichts bis zur Freigabe", codex: "Nur-Lese-Sandbox (untersuchen & planen)" } },
  { value: "accept-edits", label: "Edits auto", de: "Änderungen automatisch", hint: { claude: "File edits without asking, commands ask", codex: "Writes in the workspace, asks for the rest" }, hintDe: { claude: "Ändert Dateien ohne zu fragen, Befehle fragen", codex: "Schreibt im Arbeitsordner, fragt beim Rest" } },
  { value: "auto", label: "Auto mode", de: "Automatisch", hint: { claude: "Claude's auto mode: a classifier approves safe actions", codex: "Codex reviews approvals automatically (workspace-write)" }, hintDe: { claude: "Automatik von Claude: ein Klassifikator erlaubt sichere Schritte", codex: "Codex prüft Freigaben selbst (workspace-write)" } },
  { value: "full", label: "Full access", de: "Voller Zugriff", hint: { claude: "Skips ALL permission checks — only in sandboxes", codex: "No sandbox, no approvals — only in sandboxes" }, hintDe: { claude: "Überspringt ALLE Rückfragen – nur in Sandboxen", codex: "Keine Sandbox, keine Freigaben – nur in Sandboxen" } },
];

export function autonomyLabel(a: Autonomy | null | undefined, de = false): string | null {
  if (!a) return null;
  const x = AUTONOMY.find((y) => y.value === a);
  return (de ? x?.de : x?.label) ?? a;
}
