// Plan step 0.9 „Deutsch überall“: no view or component keeps fixed English text.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { untranslated } from "./untranslated";

/** Every view and component (relative to src/), except what has a reason below. */
const SKIP: Record<string, string> = {
  // „KEY 1“ is the name of the field in the Azure portal
  "views/VoiceEngines.tsx": "Azure label",
};
const GERMAN = ["components", "views"]
  .flatMap((dir) => fs.readdirSync(path.join(__dirname, "..", dir)).filter((f) => f.endsWith(".tsx")).map((f) => `${dir}/${f}`))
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
      expect(untranslated(fs.readFileSync(path.join(__dirname, "..", file), "utf8"))).toEqual([]);
    });
  }
});
