// The setup check: is everything ravyn needs installed? One row per tool, green or red, and a
// red row says how to fix it (a step in docs/SETUP.md). The editor shows this on first launch.
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { REELS } from "./node-ops.mjs";
import { findAgents, loadSettings } from "./agent.mjs";

function run(cmd, args, timeout = 20000) {
  return new Promise((ok) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) =>
      ok({ ok: !err, out: String(stdout || "") + String(stderr || "") }));
  });
}
const firstLine = (s) => String(s || "").split(/\r?\n/).find((l) => l.trim()) || "";

/* Python: the one that has Whisper (lib/python.mjs: PYTHON=..., the installer's pick, or a search) */
import { PY, whisperIn, pyCmd } from "./python.mjs";
const CHROME = [
  join(process.env["PROGRAMFILES"] || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
  join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
  join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  join(process.env.HOME || "", "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
];

let last = null;
export async function setupCheck({ fresh = false } = {}) {
  if (last && !fresh) return last;
  const [ffmpeg, ffprobe, python] = await Promise.all([run("ffmpeg", ["-version"]), run("ffprobe", ["-version"]), run(...pyCmd(["--version"]))]);
  // Whisper: the real openai-whisper in the Python ravyn uses, and it must load. Its first load on a
  // Mac can take minutes (macOS checks every torch file once), so a slow load is not a missing one.
  let whisper = { ok: false, detail: "not installed" };
  if (python.ok) {
    const has = whisperIn(PY);
    if (has === 2) whisper.detail = `a different package called "whisper" is installed, not openai-whisper. Run: ${PY} -m pip uninstall -y whisper, then ${PY} -m pip install openai-whisper`;
    else if (has === 0) {
      const r = await new Promise((ok) => execFile(...pyCmd(["-c", "import whisper; print(getattr(whisper,'__version__','ok'))"]), { timeout: 180000, windowsHide: true },
        (err, so, se) => ok({ err, out: String(so || ""), tail: String(se || "").trim().split(/\r?\n/).pop() || "" })));
      if (!r.err) whisper = { ok: true, detail: `openai-whisper ${firstLine(r.out)}` };
      else if (r.err.killed) whisper = { ok: true, detail: "openai-whisper (its first start is slow; it gets faster)" };
      else whisper.detail = `installed but it won't start: ${r.tail}`;
    }
    if (!whisper.ok && process.platform !== "win32") whisper.detail += ` (Python: ${PY})`;
  }
  const nodeMajor = +process.versions.node.split(".")[0];
  const agents = findAgents({ fresh: true });
  const anyAgent = Object.values(agents).some((a) => a.installed);
  // the agent you use (or the first one found) must be logged in, or every request fails
  const chosen = agents[loadSettings().agent]?.installed ? agents[loadSettings().agent] : Object.values(agents).find((a) => a.installed && a.loggedIn !== undefined && !a.paste && !a.jump);
  const needLogin = chosen && chosen.loggedIn === false ? chosen : null;
  let fonts = 0; try { fonts = readdirSync(join(REELS, "fonts")).length; } catch {}

  const rows = [
    { id: "node", label: "Node.js 18 or newer", why: "runs ravyn and the tools", ok: nodeMajor >= 18, detail: `v${process.versions.node}`, fix: "Step 1: Node.js" },
    { id: "ffmpeg", label: "ffmpeg", why: "reads and writes video", ok: ffmpeg.ok && ffprobe.ok, detail: ffmpeg.ok ? firstLine(ffmpeg.out).replace(/ Copyright.*/, "") : "not found", fix: "Step 2: ffmpeg" },
    { id: "python", label: "Python", why: "runs Whisper", ok: python.ok, detail: python.ok ? firstLine(python.out) : "not found", fix: "Step 3: Python + Whisper" },
    { id: "whisper", label: "Whisper", why: "turns your voice into timed words for captions and cuts", ok: whisper.ok, detail: whisper.detail, install: !whisper.ok && python.ok ? "whisper" : null, fix: "Step 3: Python + Whisper" },
    { id: "chrome", label: "Google Chrome", why: "draws every frame of the render", ok: CHROME.some(existsSync), detail: CHROME.some(existsSync) ? "found" : "not found", fix: "Step 4: Google Chrome", optional: true },
    { id: "agent", label: "An AI agent (Claude Code)", why: "the editor behind the Agent panel", ok: anyAgent && !needLogin,
      detail: !anyAgent ? "none found" : needLogin ? `${needLogin.name} is installed but you are not logged in` : Object.values(agents).filter((a) => a.installed).map((a) => a.name + (a.loggedIn ? " (logged in)" : "")).join(", "),
      fix: needLogin ? `press Log in, sign in in the window that opens, then Check again` : "Step 5: Claude Code", login: needLogin ? { id: needLogin.id, name: needLogin.name } : null },
    { id: "fonts", label: "Fonts", why: "the caption and title type", ok: fonts > 0, detail: `${fonts} files`, fix: "Step 6: open the kit" },
  ];
  const ready = rows.every((r) => r.ok || r.optional);
  return (last = { ready, rows, agents, checked: new Date().toISOString() });
}
