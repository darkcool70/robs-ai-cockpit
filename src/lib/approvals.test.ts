import { describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock("./api", () => ({ api: { approvalDecide: vi.fn(async () => true), approvalsPending: vi.fn(async () => []) } }));
import { answerApprovalBySpeech, spokenApproval, useApprovals } from "./approvals";
import { api } from "./api";

describe("approvals by voice", () => {
  it("reads yes, no, session and always", () => {
    expect(spokenApproval("Ja.")).toBe("once");
    expect(spokenApproval("ja bitte")).toBe("once");
    expect(spokenApproval("Nein danke")).toBe("no");
    expect(spokenApproval("immer")).toBe("room");
    expect(spokenApproval("ja, immer in diesem Raum")).toBe("room");
    expect(spokenApproval("für diese Sitzung")).toBe("session");
    expect(spokenApproval("ja aber erst die Tests")).toBeNull();
    expect(spokenApproval("weiter")).toBeNull();
  });

  it("answers the oldest waiting request – and nothing when none waits", () => {
    expect(answerApprovalBySpeech("ja")).toBe(false);
    const a = { id: 7, session: "s", name: "Jana", room: "r", tool: "Bash", what: "Bash: git push", detail: "", risk: "high" as const, rule: "Bash:git", at: 0, deadline: 1 };
    useApprovals.setState({ asks: [a, { ...a, id: 8 }] });
    expect(answerApprovalBySpeech("nein")).toBe(true);
    expect(api.approvalDecide).toHaveBeenCalledWith(7, "no", "voice");
    expect(useApprovals.getState().asks.map((x) => x.id)).toEqual([8]);
  });
});
