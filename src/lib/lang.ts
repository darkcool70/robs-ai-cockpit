import { useApp } from "../store";

/** German unless the voice language is English (plan step 0.9): `t("Speichern", "Save")`. */
export function useT(): { en: boolean; t: (de: string, english: string) => string } {
  const en = useApp((s) => s.settings.voiceLanguage === "en");
  return { en, t: (de, english) => (en ? english : de) };
}

/** The same outside components (toasts, confirms, callbacks): reads the setting when called. */
export function tr(de: string, english: string): string {
  return useApp.getState().settings.voiceLanguage === "en" ? english : de;
}
