import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
const { offered } = await import("./releaseUpdate");

describe("offering a new version", () => {
  it("a version that is there and not put off", () => {
    expect(offered(null, null)).toBe(false);
    expect(offered({ version: "0.6.0", notes: null, date: null }, null)).toBe(true);
    expect(offered({ version: "0.6.0", notes: null, date: null }, "0.6.0")).toBe(false);
    expect(offered({ version: "0.6.1", notes: null, date: null }, "0.6.0")).toBe(true);
  });
});
