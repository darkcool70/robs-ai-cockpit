import { useApp } from "../store";
import { uiEn } from "./uiLang";

/** In the interface language (AL.9, `uiLang.ts`): `t("Speichern", "Save")`. */
export function useT(): { en: boolean; t: (de: string, english: string) => string } {
  const en = useApp((s) => uiEn(s.settings));
  return { en, t: (de, english) => (en ? english : de) };
}

/** The same outside components (toasts, confirms, callbacks): reads the setting when called. */
export function tr(de: string, english: string): string {
  return uiEn(useApp.getState().settings) ? english : de;
}
