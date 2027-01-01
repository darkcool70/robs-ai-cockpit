// Before an agent starts: what its CLI would ask in the terminal is asked once here, in plain words
// (src-tauri/src/ready.rs keeps the answer and passes it on). Six agents started at once in one
// folder are one question, not six.
import { create } from "zustand";
import { api, type SessionNeeds } from "./api";
import { useApp } from "../store";

interface Waiting {
  id: string;
  needs: SessionNeeds;
  done: (go: boolean) => void;
}

export const useReady = create<{ waiting: Waiting[] }>(() => ({ waiting: [] }));

export const nothing = (n: SessionNeeds) => !n.folders.length && !n.tools.length;

/** All that is open right now as one question (pure): each folder and each server once. */
export function asked(list: { needs: SessionNeeds }[]): SessionNeeds {
  const folders = [...new Set(list.flatMap((w) => w.needs.folders))];
  const tools = list.flatMap((w) => w.needs.tools).filter((t, i, all) => all.findIndex((x) => x.file === t.file && x.name === t.name) === i);
  return { folders, tools };
}

/** True when the session may start. False: the user does not want agents in that folder. */
export async function ensureReady(id: string): Promise<boolean> {
  // (an error here stops no start: what the CLI then asks comes as a card)
  const needs = await Promise.resolve(api.sessionNeeds?.(id)).catch(() => null);
  if (!needs || nothing(needs)) return true;
  return new Promise((done) => useReady.setState((s) => ({ waiting: [...s.waiting, { id, needs, done }] })));
}

/** The user's answer for everything that waits. `tools`: the servers that are wanted, by name. */
export async function answerReady(go: boolean, tools: string[] = []): Promise<void> {
  const list = useReady.getState().waiting;
  if (go) {
    for (const w of list) {
      await api.sessionAllow(w.id, w.needs.folders, Object.fromEntries(w.needs.tools.map((t) => [t.name, tools.includes(t.name)]))).catch((e) => useApp.getState().toast(String(e), "error"));
    }
  }
  useReady.setState((s) => ({ waiting: s.waiting.filter((w) => !list.includes(w)) }));
  for (const w of list) w.done(go);
}
