// Updates: is there a newer ravyn, and getting it. Asks first, never by itself.
//   check({ force })   once a day (or now): { current, latest, available, notes, how }
//   apply()            gets the new version, keeps a backup, never touches your own work
// Two ways in, picked from how the kit got onto this computer:
//   git  the kit folder is a git clone (e.g. a private beta): git fetch / git pull, with your own login
//   zip  anything else: the latest GitHub release of the repo in update-source.json, its zip
// Nothing about you is sent: one request to GitHub for the latest release, like opening the page.
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, copyFileSync, chmodSync, renameSync, rmSync, createWriteStream } from "node:fs";
import { join, dirname, relative } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CACHE, TOOL } from "./node-ops.mjs";
import { KIT } from "./agent.mjs";

const STATE = join(CACHE, "update.json");
const DAY = 24 * 60 * 60 * 1000;
const source = () => { try { return JSON.parse(readFileSync(join(TOOL, "update-source.json"), "utf8")); } catch { return {}; } };
export const currentVersion = () => { try { return readFileSync(join(KIT, "VERSION"), "utf8").trim(); } catch { return "0.0.0"; } };
const how = () => (existsSync(join(KIT, ".git")) ? "git" : "zip");

/* "2.10.0" is newer than "2.9.1" */
export function newer(a, b) {
  const p = (v) => String(v || "").replace(/^v/i, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

/* ---------------------------------------------------------------- your own work: never replaced */
const SFX_KEEP = new Set(["README.md", "click.wav", "tick.wav", "slide.wav", "paper.wav"]);
export function yours(rel) {
  const t = rel.split("/");
  if (["CLAUDE.md", "rules/TASTE.md", "rules/PENDING.md", "rules/switches.json", "rules/active.md"].includes(rel)) return true;
  if (["scripts", "briefs", "breakdowns"].includes(t[0]) && t.length >= 2) return t[1] !== "README.md";
  if (t[0] === "studio" && t.length >= 2 && ["projects", "renders", "boards", "variants", "posts", ".ravyn", "node_modules", "index.html"].includes(t[1])) return true;
  if (t[0] === "studio" && t[1] === "assets" && t.length >= 3) return !(t[2] === "README.md" || t[2] === "example");
  if (t[0] === "studio" && t[1] === "sfx" && t.length >= 3) return !SFX_KEEP.has(t[2]);
  if (t[0] === ".git") return true;
  return false;
}

/* ---------------------------------------------------------------- check */
function git(args, timeout = 30000) {
  const r = spawnSync("git", ["-C", KIT, ...args], { encoding: "utf8", timeout, windowsHide: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "git failed").trim().split("\n").pop());
  return r.stdout.trim();
}
async function checkGit() {
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  git(["fetch", "--quiet", "origin", branch], 45000);
  const behind = +git(["rev-list", "--count", `HEAD..origin/${branch}`]) || 0;
  let latest = currentVersion(); try { latest = git(["show", `origin/${branch}:VERSION`]).trim() || latest; } catch {}
  const notes = behind ? git(["log", "--format=- %s", `HEAD..origin/${branch}`]).split("\n").slice(0, 30).join("\n") : "";
  return { latest, available: behind > 0, notes, behind };
}
async function checkZip() {
  const repo = process.env.RAVYN_UPDATE_REPO || source().repo;
  if (!repo) throw new Error("no update source (studio/ravyn/update-source.json)");
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { "User-Agent": "ravyn-updater", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404) return { latest: currentVersion(), available: false, notes: "" };   // no release yet
  if (!r.ok) throw new Error(`GitHub said ${r.status}`);
  const j = await r.json();
  // the kit by name: a release can carry other zips, never take the first .zip blindly
  const asset = (j.assets || []).find((a) => a.name === "ravyn-reel-kit.zip");
  const latest = String(j.tag_name || "").replace(/^v/i, "");
  return { latest, available: newer(latest, currentVersion()), notes: String(j.body || "").trim(), zip: asset?.browser_download_url || j.zipball_url, page: j.html_url, name: j.name || `ravyn ${latest}` };
}
let checking = null;
export async function check({ force = false } = {}) {
  let st = {}; try { st = JSON.parse(readFileSync(STATE, "utf8")); } catch {}
  const current = currentVersion(), mode = how();
  if (!force && st.checked && Date.now() - st.checked < DAY && st.current === current && st.how === mode) return st;
  if (!checking) checking = (async () => {
    try {
      const r = mode === "git" ? await checkGit() : await checkZip();
      const out = { ...r, current, how: mode, checked: Date.now() };
      mkdirSync(CACHE, { recursive: true }); writeFileSync(STATE, JSON.stringify(out, null, 2));
      return out;
    } catch (e) { return { current, how: mode, available: false, error: e.message, checked: Date.now() }; }
    finally { setTimeout(() => (checking = null), 0); }
  })();
  return checking;
}

/* ---------------------------------------------------------------- apply */
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); e.isDirectory() ? walk(f, out) : out.push(f); } return out; };
function unzip(zip, dir) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const r = process.platform === "win32"
    ? spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${dir.replace(/'/g, "''")}' -Force`], { encoding: "utf8", windowsHide: true, timeout: 180000 })
    : spawnSync("unzip", ["-q", "-o", zip, "-d", dir], { encoding: "utf8", timeout: 180000 });
  // Mac/Linux unzip exits 1 for warnings only (e.g. "\" paths in a zip made on Windows): still unpacked
  if (r.status !== 0 && !(process.platform !== "win32" && r.status === 1)) throw new Error("could not unpack the update: " + (r.stderr || "").trim().split("\n").pop());
  // a GitHub source zip has one top folder; a kit zip has the files at the top
  let root = dir;
  while (!existsSync(join(root, "VERSION")) && !existsSync(join(root, "studio"))) { const kids = readdirSync(root); if (kids.length !== 1 || !statSync(join(root, kids[0])).isDirectory()) break; root = join(root, kids[0]); }
  if (!existsSync(join(root, "studio", "ravyn", "server.mjs"))) throw new Error("the download is not a ravyn kit");
  return root;
}
function place(src, dst, backup) {
  mkdirSync(dirname(dst), { recursive: true });
  if (existsSync(dst)) { mkdirSync(dirname(backup), { recursive: true }); copyFileSync(dst, backup); }
  try { copyFileSync(src, dst); }
  catch (e) {
    // a running app (ravyn.exe) can't be overwritten on Windows, but it can be renamed out of the way
    if (!/EBUSY|EPERM|EACCES/.test(e.code || "")) throw e;
    const old = dst.replace(/(\.\w+)?$/, ".old$1"); try { rmSync(old, { force: true }); } catch {}
    renameSync(dst, old); copyFileSync(src, dst);
  }
}
async function applyZip(info) {
  if (!info?.zip) throw new Error("no download for this release");
  const work = join(CACHE, "update"); mkdirSync(work, { recursive: true });
  const zip = join(work, `ravyn-${info.latest}.zip`);
  const r = await fetch(info.zip, { headers: { "User-Agent": "ravyn-updater" }, redirect: "follow", signal: AbortSignal.timeout(10 * 60000) });
  if (!r.ok) throw new Error(`download failed (${r.status})`);
  await pipeline(Readable.fromWeb(r.body), createWriteStream(zip));
  const root = unzip(zip, join(work, "new"));
  const from = currentVersion(), backup = join(work, `backup-${from}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`);
  const files = walk(root).map((f) => relative(root, f).replace(/\\/g, "/")).filter((rel) => !yours(rel));
  const done = [];
  try {
    for (const rel of files) { place(join(root, rel), join(KIT, rel), join(backup, rel)); done.push(rel); }
  } catch (e) {
    // put back what was replaced, so a half update never stays
    for (const rel of done) { const b = join(backup, rel); try { if (existsSync(b)) copyFileSync(b, join(KIT, rel)); } catch {} }
    throw new Error(`the update stopped and was undone: ${e.message}`);
  }
  // Mac/Linux: launchers must stay runnable (a file that is new in this update gets no run bit from copy)
  if (process.platform !== "win32") for (const rel of done) if (/\.(command|sh)$|^ravyn\.app\/Contents\/MacOS\//.test(rel)) { try { chmodSync(join(KIT, rel), 0o755); } catch {} }
  rmSync(join(work, "new"), { recursive: true, force: true }); rmSync(zip, { force: true });
  return { files: done.length, backup: relative(KIT, backup).replace(/\\/g, "/") };
}
function applyGit() {
  const before = git(["rev-parse", "--short", "HEAD"]);
  try { git(["pull", "--ff-only", "--quiet"], 120000); }
  catch (e) { throw new Error(`git could not update this folder: ${e.message}. Your files are unchanged.`); }
  return { from: before, to: git(["rev-parse", "--short", "HEAD"]) };
}
export async function apply() {
  const info = await check();
  if (!info.available) return { ok: true, nothing: true, current: info.current };
  const r = info.how === "git" ? applyGit() : await applyZip(info);
  try { rmSync(STATE, { force: true }); } catch {}
  return { ok: true, from: info.current, to: currentVersion(), ...r };
}

/* ravyn.exe / ravyn.app / Open ravyn start the server again when it stops with this code */
export const RESTART_CODE = 75;
