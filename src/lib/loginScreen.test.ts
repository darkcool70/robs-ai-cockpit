import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ api: {} }));
const { arrowsTo, cleanCode, loginCode, readLoginScreen } = await import("./loginScreen");

const CLAUDE = "Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&client_id=ABCD-EFGH&state=x\n\nPaste code here if prompted > ";
const CODEX = "Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL to authenticate:\n\nhttps://auth.openai.com/oauth/authorize?response_type=code&state=y\n\nOn a remote or headless machine? Use `codex login --device-auth` instead.";
const CODEX_DEVICE = "Follow these steps to sign in with ChatGPT using device code authorization:\n\n1. Open this link in your browser and sign in to your account\n   https://auth.openai.com/codex/device\n\n2. Enter this one-time code (expires in 15 minutes)\n   AB12-CD34E\n\nDevice codes are a common phishing target. Never share this code.";
const COPILOT = "To authenticate, visit https://github.com/login/device and enter code 1A2B-3C4D.\nPress any key to copy to clipboard and open browser...";

describe("loginCode", () => {
  it("finds the code in its line or below it", () => {
    expect(loginCode(CODEX_DEVICE)).toBe("AB12-CD34E");
    expect(loginCode(COPILOT)).toBe("1A2B-3C4D");
    expect(loginCode("Enter this one-time code\n│  1234-5678  │")).toBe("1234-5678");
  });
  it("takes the newest code", () => {
    expect(loginCode("enter code AAAA-BBBB\nThat code has expired.\nenter code CCCC-DDDD")).toBe("CCCC-DDDD");
  });
  it("takes nothing from a link or other text", () => {
    expect(loginCode(CLAUDE)).toBeNull();
    expect(loginCode(CODEX)).toBeNull();
    expect(loginCode("Build ABCD-1234 is ready")).toBeNull();
    expect(loginCode("")).toBeNull();
  });
});

describe("readLoginScreen", () => {
  it("Claude wants a code pasted", () => {
    expect(readLoginScreen(CLAUDE)).toEqual({ code: null, ask: { kind: "paste" }, problem: null });
  });
  it("Codex in the browser wants nothing", () => {
    expect(readLoginScreen(CODEX)).toEqual({ code: null, ask: null, problem: null });
  });
  it("a code to enter in the browser is not a question for one", () => {
    expect(readLoginScreen(CODEX_DEVICE)).toEqual({ code: "AB12-CD34E", ask: null, problem: null });
  });
  it("Copilot shows its code and waits for a key", () => {
    expect(readLoginScreen(COPILOT)).toEqual({ code: "1A2B-3C4D", ask: { kind: "enter" }, problem: null });
    expect(readLoginScreen("Press Enter to open the browser").ask).toEqual({ kind: "enter" });
  });
  it("a Google sign-in wants its authorization code", () => {
    expect(readLoginScreen("Open the link.\nPaste the authorization code below:\n> ").ask).toEqual({ kind: "paste" });
    expect(readLoginScreen("Enter the authorization code: ").ask).toEqual({ kind: "paste" });
  });
  it("a menu comes with its question and goes before its Enter hint", () => {
    expect(readLoginScreen(" How do you want to sign in?\n\n ❯ 1. Google OAuth\n   2. Use a Google Cloud project\n\n Press Enter to confirm").ask)
      .toEqual({ kind: "choice", question: "How do you want to sign in?", options: ["Google OAuth", "Use a Google Cloud project"], cursor: 0 });
    expect(readLoginScreen("Trust this folder?\n  Yes\n> No").ask).toMatchObject({ question: "Trust this folder?", cursor: 1 });
  });
  it("an answered menu further up is over", () => {
    expect(readLoginScreen("❯ One\n  Two\na\nb\nc\nd\nPress Enter").ask).toEqual({ kind: "enter" });
  });
  it("a yes/no question", () => {
    expect(readLoginScreen("Store the token in a plain text file? (y/N) ").ask).toEqual({ kind: "yesno", question: "Store the token in a plain text file?" });
  });
  it("notices a refused and an expired code", () => {
    expect(readLoginScreen("Paste code here if prompted > abc\nInvalid code. Please make sure the full code was copied").problem).toBe("code");
    expect(readLoginScreen("enter code AAAA-BBBB\nThe code has expired").problem).toBe("expired");
  });
});

describe("answers", () => {
  it("arrows lead from the cursor to the option", () => {
    expect(arrowsTo(0, 2)).toEqual(["\x1b[B", "\x1b[B"]);
    expect(arrowsTo(1, 0)).toEqual(["\x1b[A"]);
    expect(arrowsTo(1, 1)).toEqual([]);
  });
  it("a pasted code loses spaces and line breaks", () => {
    expect(cleanCode("  abc#de\r\nf ")).toBe("abc#def");
  });
});
