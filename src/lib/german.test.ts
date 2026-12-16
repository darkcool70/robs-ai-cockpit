// Plan step 0.9 „Deutsch überall“: no view or component keeps fixed English text.
import { describe, expect, it } from "vitest";
import { untranslated } from "./untranslated";

// Node's fs without Node type definitions in this project (tests run in Node; the open-source
// build has no ./pro that would bring them) – as settingsKeys.test.ts does it.
type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fsName = "node:fs";
const fs = (await import(/* @vite-ignore */ fsName)) as Fs;
const src = new URL("../", import.meta.url);

/** Every view and component (relative to src/), except what has a reason below. */
const SKIP: Record<string, string> = {
  // „KEY 1“ is the name of the field in the Azure portal
  "views/VoiceEngines.tsx": "Azure label",
};
const GERMAN = ["components", "views"]
  .flatMap((dir) => fs.readdirSync(new URL(`${dir}/`, src)).filter((f: string) => f.endsWith(".tsx")).map((f) => `${dir}/${f}`))
  .filter((f) => !SKIP[f])
  .sort();

describe("Deutsch überall", () => {
  it("looks at the whole app", () => {
    expect(GERMAN.length).toBeGreaterThan(40);
  });
  it("finds a fixed English text", () => {
    expect(untranslated(`<Button onClick={x}>Save</Button> <Field label="Goal"> {t("Ziel", "Goal")}`)).toEqual(["Save", `label="Goal"`]);
    expect(untranslated(`<b>{name}</b> <span>Jarvis</span> <code>soul.md</code> <code className="x">--settings</code> <Field label="Name"> <b>Limit</b>`)).toEqual([]);
    expect(untranslated(`{en ? (<b>Fast start</b>) : (<b>Schnell starten</b>)}`)).toEqual([]);
    expect(untranslated(`{en ? <><b>Voice</b> has its own tab now.</> : <><b>Stimme</b> hat eine eigene Seite.</>}`)).toEqual([]);
  });

  for (const file of GERMAN) {
    it(`${file} has no fixed English text`, () => {
      expect(untranslated(fs.readFileSync(new URL(file, src), "utf8"))).toEqual([]);
    });
  }
});
