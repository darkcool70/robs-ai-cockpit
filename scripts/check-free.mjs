#!/usr/bin/env node
// Runs the CI of the free open-source edition locally, before a tag: the committed state (HEAD)
// in a temporary git worktree WITHOUT ./pro — type check, tests, web build and the Rust tests with
// the lockfile, the same steps as .github/workflows/ci.yml. Your checkout stays untouched.
//
//   node scripts/check-free.mjs            all steps
//   node scripts/check-free.mjs --no-rust  without the Rust tests (they take a while)
//
// Why: v0.5.0 passed every local check but failed CI, because a test used Node types that only
// ./pro brings in. node_modules is linked (a junction), not copied; the Rust build gets its own
// target folder so it never clashes with the Pro build.
import { execSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, rmdirSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..");
const noRust = process.argv.includes("--no-rust");
const sh = (cmd, cwd = repo) => execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const dirty = sh("git status --porcelain --untracked-files=no");
if (dirty) console.log("Hinweis: nicht committete Änderungen werden NICHT geprüft – nur der Stand von HEAD.\n");

const parent = mkdtempSync(join(tmpdir(), "cockpit-free-"));
const tree = join(parent, "free");
const head = sh("git rev-parse --short HEAD");
console.log(`Freie Edition, Stand ${head}, in ${tree}`);
sh(`git worktree add --detach "${tree}" HEAD`);
if (existsSync(join(tree, "pro"))) throw new Error("./pro is part of the commit — the free edition must not contain it");
const modules = join(tree, "node_modules");
symlinkSync(join(repo, "node_modules"), modules, "junction");

const steps = [
  ["Typprüfung", "npx tsc --noEmit", tree],
  ["Tests", "npx vitest run --maxWorkers 3", tree],
  ["Web-Build", "npx vite build", tree],
  ...(noRust ? [] : [["Rust-Tests (--locked)", "cargo test --locked --offline", join(tree, "src-tauri")]]),
];
const results = [];
try {
  for (const [name, cmd, cwd] of steps) {
    const t0 = Date.now();
    process.stdout.write(`… ${name} `);
    const r = spawnSync(cmd, {
      cwd,
      shell: true,
      encoding: "utf8",
      env: { ...process.env, CARGO_TARGET_DIR: join(process.env.USERPROFILE ?? tmpdir(), ".cache", "ai-cockpit-free-target") },
      maxBuffer: 64 * 1024 * 1024,
    });
    const ok = r.status === 0;
    results.push([name, ok]);
    console.log(`${ok ? "✓" : "✗"} (${Math.round((Date.now() - t0) / 1000)} s)`);
    if (!ok) {
      const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.split("\n").filter((l) => /error|×|FAIL|panicked|failed/i.test(l));
      console.log(out.slice(0, 30).join("\n") || (r.stdout ?? "").slice(-3000));
    }
  }
} finally {
  // the junction first (never the folder it points to), then the worktree
  if (existsSync(modules) && lstatSync(modules).isSymbolicLink()) unlinkSync(modules);
  try {
    sh(`git worktree remove --force "${tree}"`);
    rmdirSync(parent);
  } catch (e) {
    console.log(`Worktree bitte von Hand entfernen: git worktree remove --force "${tree}" (${String(e.message ?? e).split("\n")[0]})`);
  }
}
const failed = results.filter(([, ok]) => !ok);
console.log(failed.length ? `\nFreie Edition NICHT bereit: ${failed.map(([n]) => n).join(", ")}` : "\nFreie Edition bereit für den Tag ✓");
process.exit(failed.length ? 1 : 0);
