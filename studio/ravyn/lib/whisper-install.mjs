// "Install Whisper for me": the setup check's button. Installs openai-whisper into the Python ravyn
// uses, in the background, with no terminal: removes the unrelated "whisper" package if it is there,
// installs for this user only (no admin password), loads Whisper once (its first load is the slow
// one), then saves that Python (python.txt) so ravyn, the setup check and ingest all use it.
// The whole log is in studio/.ravyn/whisper-install.log.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CACHE } from "./node-ops.mjs";
import { PY, SAVED, whisperIn, usePython } from "./python.mjs";

const LOG = join(CACHE, "whisper-install.log");
let job = null;   // { running, ok, step, line, error, started }

const fits = (py) => {   // torch needs 3.9+, and on Intel Macs 3.12 or older
  const intelMac = process.platform === "darwin" && process.arch !== "arm64";
  const r = spawnSync(py, ["-c", `import sys; v=sys.version_info[:2]; sys.exit(0 if v>=(3,9) and (${intelMac ? "v<=(3,12)" : "True"}) else 1)`], { timeout: 15000, windowsHide: true });
  return r.status === 0;
};
function pickPython() {
  if (fits(PY)) return PY;
  const c = process.platform === "win32" ? ["py", "python3"]
    : ["/opt/homebrew/opt/python@3.12/bin/python3.12", "/usr/local/opt/python@3.12/bin/python3.12", "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"];
  return c.find((p) => { try { return fits(p); } catch { return false; } }) || null;
}
function run(cmd, args, timeoutMin = 40) {
  return new Promise((ok) => {
    appendFileSync(LOG, `\n$ ${cmd} ${args.join(" ")}\n`);
    let out = "";
    const ch = spawn(cmd, args, { windowsHide: true });
    const t = setTimeout(() => ch.kill(), timeoutMin * 60000);
    const take = (d) => {
      const s = String(d); out += s; appendFileSync(LOG, s);
      const last = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
      if (last && job) job.line = last.slice(0, 160);
    };
    ch.stdout.on("data", take); ch.stderr.on("data", take);
    ch.on("error", (e) => { clearTimeout(t); ok({ code: -1, out: out + e.message }); });
    ch.on("exit", (code) => { clearTimeout(t); ok({ code, out }); });
  });
}

export function whisperStatus() {
  if (!job) return { running: false };
  // the log lives in studio/.ravyn, which Finder hides: send its end with the status
  let log = ""; try { log = readFileSync(LOG, "utf8").split(/\r?\n/).slice(-60).join("\n"); } catch {}
  return { ...job, log: job.running ? "" : log };
}

export function installWhisper() {
  if (job?.running) return job;
  job = { running: true, ok: false, step: "starting", line: "", error: "", started: Date.now() };
  mkdirSync(CACHE, { recursive: true }); writeFileSync(LOG, `Install Whisper, ${new Date().toISOString()}\n`);
  (async () => {
    try {
      const py = pickPython();
      if (!py) throw new Error(process.platform === "darwin" && process.arch !== "arm64"
        ? "this Intel Mac needs Python 3.12 or older for Whisper. In Terminal: brew install python@3.12, then press Install Whisper again"
        : "no Python 3.9 or newer found. Install Python (docs/SETUP), then press Install Whisper again");
      const pip = (...a) => run(py, ["-m", "pip", ...a]);
      if (whisperIn(py) === 2) { job.step = "removing an unrelated package also called whisper"; await pip("uninstall", "-y", "whisper"); }
      job.step = "getting pip ready"; await pip("install", "--user", "--upgrade", "pip");
      const pkgs = ["openai-whisper", ...(process.platform === "darwin" && process.arch !== "arm64" ? ["numpy<2"] : [])];
      job.step = "downloading and installing Whisper (the big one: 10 to 20 minutes)";
      let r = await pip("install", "--user", ...pkgs);
      if (r.code !== 0 && /externally.managed|break-system-packages/i.test(r.out)) r = await pip("install", "--user", "--break-system-packages", ...pkgs);
      if (r.code !== 0 && /user site-packages are not visible|--user.*virtualenv/i.test(r.out)) r = await pip("install", ...pkgs);   // a virtualenv: no --user
      if (r.code !== 0) throw new Error(`pip could not install it: ${(r.out.trim().split(/\r?\n/).pop() || "").slice(0, 200)}`);
      if (whisperIn(py) !== 0) throw new Error("it installed, but this Python still can't find it");
      job.step = "getting Whisper ready (its first start takes a minute or two)";
      const w = await run(py, ["-c", "import whisper"], 15);
      if (w.code !== 0) throw new Error(`it installed but won't start: ${(w.out.trim().split(/\r?\n/).pop() || "").slice(0, 200)}`);
      const exe = (spawnSync(py, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8", windowsHide: true }).stdout || "").trim() || py;
      mkdirSync(dirname(SAVED), { recursive: true }); writeFileSync(SAVED, exe);
      usePython(exe);
      Object.assign(job, { running: false, ok: true, step: "done", line: "" });
    } catch (e) {
      Object.assign(job, { running: false, ok: false, error: String(e.message || e) });
      try { appendFileSync(LOG, `\nFAILED: ${job.error}\n`); } catch {}
    }
  })();
  return job;
}
