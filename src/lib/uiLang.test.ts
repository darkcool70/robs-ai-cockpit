import { afterEach, describe, expect, it } from "vitest";
import { setSystemLanguage, uiEn } from "./uiLang";

describe("the interface language", () => {
  afterEach(() => setSystemLanguage("de-DE"));
  it("its own setting wins over voice and Windows", () => {
    setSystemLanguage("en-US");
    expect(uiEn({ uiLanguage: "de", voiceLanguage: "en" })).toBe(false);
    setSystemLanguage("de-DE");
    expect(uiEn({ uiLanguage: "en", voiceLanguage: "de" })).toBe(true);
  });
  it("automatic: an English voice as before, else Windows' language", () => {
    expect(uiEn({ voiceLanguage: "en" })).toBe(true);
    expect(uiEn({ uiLanguage: "auto", voiceLanguage: "de" })).toBe(false);
    setSystemLanguage("en-GB");
    expect(uiEn({})).toBe(true);
    setSystemLanguage("de-AT");
    expect(uiEn({})).toBe(false);
    setSystemLanguage(undefined);
    expect(uiEn(null)).toBe(false);
  });
});
