// Writes latest.json for a release built on this machine (the CI writes it itself when the
// signing secrets are set). Installed cockpits read it from
// https://github.com/<owner>/<repo>/releases/latest/download/latest.json and offer the update.
//
// 1. Build signed: set TAURI_SIGNING_PRIVATE_KEY (the key's text) and
//    TAURI_SIGNING_PRIVATE_KEY_PASSWORD, then
//    npm run tauri -- build [--features pro] --config src-tauri/updater.conf.json
//    → bundle/nsis/<name>_<version>_x64-setup.exe and .exe.sig
// 2. node scripts/updater-manifest.mjs [--notes "…"] [--bundle <dir>]
//    → latest.json beside the installer
// 3. Upload the installer, its .sig and latest.json to the release v<version>.
//
// GitHub stores an asset named "Robs AI Cockpit_0.8.0_x64-setup.exe" as
// "Robs.AI.Cockpit_0.8.0_x64-setup.exe"; the address in latest.json uses that name.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** GitHub's name for an uploaded asset: spaces (and other unsafe characters) become dots. */
export function githubAssetName(name) {
  return name.replace(/[^A-Za-z0-9._+-]/g, ".");
}

/** The release download folder from the updater endpoint ".../releases/latest/download/latest.json". */
export function downloadBase(endpoint, version) {
  const m = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases)\/latest\/download\/latest\.json$/.exec(endpoint);
  if (!m) throw new Error(`Not a GitHub releases endpoint: ${endpoint}`);
  return `${m[1]}/download/v${version}`;
}

/** The manifest the Tauri updater reads. */
export function manifest({ version, notes, date, signature, url }) {
  return { version, notes, pub_date: date, platforms: { "windows-x86_64": { signature, url } } };
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const conf = JSON.parse(fs.readFileSync(path.join(root, "src-tauri", "tauri.conf.json"), "utf8"));
  const version = conf.version;
  const endpoint = conf.plugins?.updater?.endpoints?.[0];
  if (!endpoint) throw new Error("tauri.conf.json has no updater endpoint");
  const target = process.env.CARGO_TARGET_DIR || path.join(os.homedir(), ".cache", "ai-cockpit-target");
  const candidates = [arg("bundle"), path.join(target, "release", "bundle", "nsis"), path.join(root, "src-tauri", "target", "release", "bundle", "nsis")].filter(Boolean);
  const dir = candidates.find((d) => fs.existsSync(d));
  if (!dir) throw new Error(`No NSIS bundle folder found (tried: ${candidates.join(", ")})`);
  const setup = fs.readdirSync(dir).find((f) => f.endsWith(`_${version}_x64-setup.exe`));
  if (!setup) throw new Error(`No installer for ${version} in ${dir}`);
  const sigFile = path.join(dir, `${setup}.sig`);
  if (!fs.existsSync(sigFile)) throw new Error(`${setup}.sig is missing: build with --config src-tauri/updater.conf.json and the signing key set`);
  const out = manifest({
    version,
    notes: arg("notes", `Robs AI Cockpit ${version}`),
    date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    signature: fs.readFileSync(sigFile, "utf8").trim(),
    url: `${downloadBase(endpoint, version)}/${githubAssetName(setup)}`,
  });
  const file = path.join(dir, "latest.json");
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`latest.json → ${file}`);
  console.log(`Upload: ${setup} (as ${githubAssetName(setup)}), ${setup}.sig, latest.json`);
}
