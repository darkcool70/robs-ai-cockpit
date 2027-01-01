import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ sessionNeeds: vi.fn(), sessionAllow: vi.fn(async () => {}) }));
vi.mock("./api", () => ({ api }));
vi.mock("../store", () => ({ useApp: { getState: () => ({ toast: vi.fn() }) } }));
const { answerReady, asked, ensureReady, useReady } = await import("./ready");

const tool = (name: string) => ({ name, runs: "npx x", file: "C:/p/.mcp.json" });
beforeEach(() => { useReady.setState({ waiting: [] }); vi.clearAllMocks(); });

describe("asked once before the start", () => {
  it("nothing open: starts at once; an error stops no start", async () => {
    api.sessionNeeds.mockResolvedValueOnce({ folders: [], tools: [] });
    expect(await ensureReady("a")).toBe(true);
    api.sessionNeeds.mockRejectedValueOnce(new Error("x"));
    expect(await ensureReady("a")).toBe(true);
    expect(useReady.getState().waiting).toEqual([]);
  });
  it("three starts in one folder are one question with one answer", async () => {
    api.sessionNeeds.mockResolvedValue({ folders: ["C:/p"], tools: [tool("wetter"), tool("lager")] });
    const all = ["a", "b", "c"].map(ensureReady);
    await vi.waitFor(() => expect(useReady.getState().waiting).toHaveLength(3));
    expect(asked(useReady.getState().waiting)).toEqual({ folders: ["C:/p"], tools: [tool("wetter"), tool("lager")] });
    await answerReady(true, ["wetter"]);
    expect(await Promise.all(all)).toEqual([true, true, true]);
    expect(api.sessionAllow).toHaveBeenCalledWith("b", ["C:/p"], { wetter: true, lager: false });
  });
  it("no: nothing is allowed and nothing starts", async () => {
    api.sessionNeeds.mockResolvedValue({ folders: ["C:/p"], tools: [] });
    const go = ensureReady("a");
    await vi.waitFor(() => expect(useReady.getState().waiting).toHaveLength(1));
    await answerReady(false);
    expect(await go).toBe(false);
    expect(api.sessionAllow).not.toHaveBeenCalled();
  });
});
