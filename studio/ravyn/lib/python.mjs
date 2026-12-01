// Which Python runs Whisper, and how to start it. One answer for ravyn, its setup check,
// "Install Whisper for me" and tools/ingest.mjs. Start Python ONLY through pyCmd()/spawnPy().
// A Mac often has two or three Pythons (Apple's, Homebrew's, python.org's) and Whisper is only in
// one of them; there is also an unrelated pip package called "whisper". So, in order:
//   1. PYTHON=... (picked by hand)
//   2. the Python the installer checked (python.txt next to kit.txt, written by the installers)
//   3. the first Python on this machine that has the real openai-whisper
//   4. the usual default (python on Windows, python3 elsewhere)
// Apple chip Macs: if ravyn itself runs in Intel mode (an Intel build of Node, or Rosetta), every
// program it starts inherits Intel mode, and Python then can't load torch's Apple chip files
// ("incompatible architecture (have 'arm64', need 'x86_64')"). So on an Apple chip Python is always
// started with `arch -arm64` when it can run that way.
import { spawnSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const WIN = process.platform === "win32";
export const SAVED = WIN
  ? join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "ravyn", "python.txt")
  : process.platform === "darwin"
    ? join(homedir(), "Library", "Application Support", "ravyn", "python.txt")
    : join(homedir(), ".config", "ravyn", "python.txt");

// the real chip, even when this process is translated by Rosetta (process.arch would say x64)
export const APPLE_CHIP = process.platform === "darwin" &&
  (() => { try { return spawnSync("sysctl", ["-n", "hw.optional.arm64"], { encoding: "utf8" }).stdout.trim() === "1"; } catch { return false; } })();
export const INTEL_MAC = process.platform === "darwin" && !APPLE_CHIP;

const armCache = new Map();
const armOk = (py) => {   // can this Python run as an Apple chip program? (an Intel-only Python can't)
  if (!APPLE_CHIP) return false;
  if (!armCache.has(py)) { let ok = false; try { ok = spawnSync("arch", ["-arm64", py, "--version"], { timeout: 15000 }).status === 0; } catch {} armCache.set(py, ok); }
  return armCache.get(py);
};
/** [command, args] that starts this Python (in Apple chip mode on an Apple chip Mac) */
export function pyCmd(args, py = PY) { return armOk(py) ? ["arch", ["-arm64", py, ...args]] : [py, args]; }
export const spawnPySync = (args, opts = {}, py = PY) => { const [c, a] = pyCmd(args, py); return spawnSync(c, a, { windowsHide: true, ...opts }); };
export const spawnPy = (args, opts = {}, py = PY) => { const [c, a] = pyCmd(args, py); return spawn(c, a, { windowsHide: true, ...opts }); };

// 0 = real openai-whisper, 1 = no whisper, 2 = the wrong "whisper" package, 3 = this Python doesn't run
// files only: find_spec of a top-level name does not run it (find_spec("whisper.transcribe") WOULD import
// whisper, i.e. torch: slow on a Mac, and a load error then looked like "not installed")
const PROBE = "import importlib.util as u,sys,os\ns=u.find_spec('whisper')\nif s is None: sys.exit(1)\nd=list(s.submodule_search_locations or [])\nsys.exit(0 if d and os.path.exists(os.path.join(d[0],'transcribe.py')) else 2)";
export function whisperIn(py = PY) {
  try { const r = spawnPySync(["-c", PROBE], { timeout: 15000 }, py); return r.status ?? 3; } catch { return 3; }
}
const runs = (py) => { try { return spawnPySync(["--version"], { timeout: 15000 }, py).status === 0; } catch { return false; } };

function pick() {
  if (process.env.PYTHON) return process.env.PYTHON;
  try { const s = readFileSync(SAVED, "utf8").trim(); if (s && (existsSync(s) || runs(s)) && whisperIn(s) === 0) return s; } catch {}
  const cands = WIN ? ["python", "py", "python3"]
    : ["python3", "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3",
       "/Library/Frameworks/Python.framework/Versions/Current/bin/python3", "python"];
  const live = cands.filter(runs);
  return live.find((p) => whisperIn(p) === 0) || live[0] || (WIN ? "python" : "python3");
}
export let PY = pick();
// after "Install Whisper for me": everyone that imported PY sees the new one (a live binding)
export function usePython(p) { PY = p; }
