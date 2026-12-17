import { describe, expect, it } from "vitest";
import { answerFront, confirmDialog, enqueue, useConfirm } from "./confirm";

describe("confirm queue", () => {
  it("answers the front item and keeps the rest", () => {
    const got: boolean[] = [];
    let q = enqueue([], { opts: { title: "a" }, resolve: (v) => got.push(v) });
    q = enqueue(q, { opts: { title: "b" }, resolve: (v) => got.push(v) });
    q = answerFront(q, true);
    expect(got).toEqual([true]);
    expect(q.map((i) => i.opts.title)).toEqual(["b"]);
    q = answerFront(q, false);
    expect(got).toEqual([true, false]);
    expect(answerFront(q, true)).toEqual([]);
  });

  it("confirmDialog resolves in order for two calls at once", async () => {
    const a = confirmDialog({ title: "A" });
    const b = confirmDialog({ title: "B", danger: true });
    expect(useConfirm.getState().queue[0].opts.title).toBe("A");
    useConfirm.getState().answer(true);
    expect(await a).toBe(true);
    expect(useConfirm.getState().queue[0].opts.title).toBe("B");
    useConfirm.getState().answer(false);
    expect(await b).toBe(false);
    expect(useConfirm.getState().queue).toHaveLength(0);
  });
});
