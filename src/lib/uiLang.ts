/** The interface language (plan AL.9): its own setting, else Windows' language. Spoken words and
 *  what the assistant writes keep following the voice language. No store import here – the store
 *  itself uses it. */
export type UiLanguage = "auto" | "de" | "en";

let system: "de" | "en" = "de";

/** Windows' language, read once at start (`navigator.language`); unknown or tests: German. */
export function setSystemLanguage(tag: string | undefined | null): void {
  system = tag && !/^de\b/i.test(tag) ? "en" : "de";
}

export function systemLanguage(): "de" | "en" {
  return system;
}

/** English interface? "de" / "en" as set; otherwise an English voice (how it was before 0.5.1)
 *  or Windows decides. */
export function uiEn(settings: Record<string, unknown> | null | undefined): boolean {
  const ui = settings?.uiLanguage;
  if (ui === "en" || ui === "de") return ui === "en";
  if (settings?.voiceLanguage === "en") return true;
  return system === "en";
}
