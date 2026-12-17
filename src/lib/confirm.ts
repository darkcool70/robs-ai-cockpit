import { create } from "zustand";

export type ConfirmOpts = { title: string; text?: string; ok?: string; cancel?: string; danger?: boolean };
type Item = { opts: ConfirmOpts; resolve: (v: boolean) => void };

/** Pure FIFO of pending confirmations: only the first is shown, later ones wait their turn. */
export function enqueue(queue: Item[], item: Item): Item[] {
  return [...queue, item];
}

/** Answers the front item and returns the rest. */
export function answerFront(queue: Item[], value: boolean): Item[] {
  if (queue.length === 0) return queue;
  queue[0].resolve(value);
  return queue.slice(1);
}

type ConfirmState = { queue: Item[]; push: (item: Item) => void; answer: (v: boolean) => void };

export const useConfirm = create<ConfirmState>((set) => ({
  queue: [],
  push: (item) => set((s) => ({ queue: enqueue(s.queue, item) })),
  answer: (v) => set((s) => ({ queue: answerFront(s.queue, v) })),
}));

/** Async replacement for window.confirm. Two calls at once: the second waits until the first is answered. */
export function confirmDialog(o: ConfirmOpts): Promise<boolean> {
  return new Promise((resolve) => useConfirm.getState().push({ opts: o, resolve }));
}
