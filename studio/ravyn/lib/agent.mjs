// The agent bridge: ravyn runs YOUR coding agent (Claude Code, Codex, Command Code, Gemini CLI, or
// any agent with a terminal command) in the background, on your own account, so you can ask for
// edits from the editor instead of a terminal. Agents that only live inside an app's chat box
// (no terminal command) use "copy and paste": ravyn writes the full request, you paste it.
//   findAgents()            which agents are installed, and where
//   runAgent(opts)          one request; streams plain-English events; resolves when it finishes
//   stopAgent()             stop the running request
//   pastePrompt(opts)       the full request text for copy and paste
// The agent always works in the kit folder (where CLAUDE.md, AGENTS.md, rules/ and the skills
// live), so it follows the same brain it would in a terminal. One request at a time.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, appendFileSync, unlinkSync, statSync } from "node:fs";
import { join, resolve, dirname, relative } from "node:path";
import { homedir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { TOOL, CACHE, REELS } from "./node-ops.mjs";
const REELS_DIR = () => REELS;

export const KIT = resolve(TOOL, "..", "..");            // the kit root: CLAUDE.md, rules/, .claude/
const SETTINGS = join(CACHE, "agent.json");             // { agent, sessions: { <projectId>: <sessionId> } }

/* What the agent may do without asking. Edits to files, and the kit's own tools. Anything else
   (installing things, deleting folders, the internet) is refused in this mode, and the agent says
   so in its reply; you can still do those from a terminal. */
/* Ravyn's own code is off-limits: a style brings its look in its own folder (look.json, look.css), so
   an update never wipes an agent's change and everyone's Ravyn stays the same. */
const RAVYN_OFF = ["Edit(studio/ravyn/**)", "Write(studio/ravyn/**)", "MultiEdit(studio/ravyn/**)", "NotebookEdit(studio/ravyn/**)"];
const CLAUDE_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "Skill",
  "WebSearch", "WebFetch",   // the topic radar and the script's fact checks search the web (read-only)
  "Bash(node:*)", "Bash(npx hyperframes:*)", "Bash(npx --yes hyperframes:*)", "Bash(ffmpeg:*)", "Bash(ffprobe:*)",
  "Bash(python:*)", "Bash(python3:*)", "Bash(ls:*)", "Bash(cat:*)", "Bash(head:*)", "Bash(tail:*)", "Bash(grep:*)", "Bash(wc:*)", "Bash(cd:*)"];

export const AGENTS = {
  claude: { name: "Claude Code", exe: ["claude.exe", "claude.cmd", "claude"], stream: "claude", experimental: false },
  codex:  { name: "Codex",       exe: ["codex.cmd", "codex.exe", "codex"],    stream: "codex",  experimental: false },
  commandcode: { name: "Command Code", exe: ["cmdc.cmd", "commandcode.cmd", "command-code.cmd", "cmdc"], stream: "cmdc", experimental: true },
  gemini: { name: "Gemini CLI",  exe: ["gemini.cmd", "gemini.exe", "gemini"], stream: "text",   experimental: true },
  // editors whose built-in agent only takes requests typed into its own chat box (their `chat`
  // command feeds the stock chat view, not the agent: tested on one editor, three sends, nothing
  // arrived). ravyn copies the request and brings the window forward; the creator presses Ctrl+V, Enter.
  antigravity: { name: "Antigravity agent", jump: { proc: ["Antigravity IDE", "Antigravity"], app: "Antigravity" } },
  cursor: { name: "Cursor agent", jump: { proc: ["Cursor"], app: "Cursor" } },
  vscode: { name: "Copilot (VS Code)", jump: { proc: ["Code"], app: "VS Code" } },
  custom: { name: "Add another agent (a terminal command)", exe: [], stream: "text", experimental: true },
  paste:  { name: "Copy and paste (any other chat)", exe: [], stream: "none", experimental: false },
};
/* where each editor installs on Windows (per-user first, then machine-wide) */
const LOCAL = join(process.env.LOCALAPPDATA || "", "Programs"), PF = process.env.PROGRAMFILES || "C:\\Program Files";
const EDITOR_EXE = {
  antigravity: [join(LOCAL, "Antigravity IDE", "_", "Antigravity IDE.exe"), join(LOCAL, "Antigravity IDE", "Antigravity IDE.exe"), join(LOCAL, "antigravity", "Antigravity.exe")],
  cursor: [join(LOCAL, "cursor", "Cursor.exe"), join(PF, "cursor", "Cursor.exe")],
  vscode: [join(LOCAL, "Microsoft VS Code", "Code.exe"), join(PF, "Microsoft VS Code", "Code.exe")],
};
/* on a Mac the editors are apps in /Applications (or ~/Applications) */
const MAC_APP = { antigravity: ["Antigravity.app", "Antigravity IDE.app"], cursor: ["Cursor.app"], vscode: ["Visual Studio Code.app"] };
const macApp = (id) => (MAC_APP[id] || []).flatMap((a) => [join("/Applications", a), join(homedir(), "Applications", a)]).find(existsSync) || null;
const editorExe = (id) => (process.platform === "darwin" ? macApp(id) : (EDITOR_EXE[id] || []).find(existsSync) || null);

/* bring the editor's window to the front (it is usually already open); open it if it is not */
export function focusEditor(id) {
  const a = AGENTS[id]; if (!a?.jump) return { ok: false };
  // Mac: "open -a" brings the app forward (and opens it on the kit folder if it was closed)
  if (process.platform === "darwin") { const app = macApp(id); if (!app) return { ok: false }; try { spawn("open", ["-a", app, KIT], { detached: true, stdio: "ignore" }).unref(); return { ok: true, focused: true }; } catch { return { ok: false }; } }
  const names = a.jump.proc.map((n) => `'${n}'`).join(",");
  const ps = `$p = Get-Process -Name ${names} -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { if ((New-Object -ComObject WScript.Shell).AppActivate($p.Id)) { 'focused' } else { 'found' } } else { 'none' }`;
  let r = "none";
  try { r = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, encoding: "utf8", timeout: 10000 }).trim(); } catch {}
  if (r === "none") { const exe = editorExe(id); if (exe) { spawn(exe, [KIT], { detached: true, stdio: "ignore" }).unref(); return { ok: true, opened: true }; } return { ok: false }; }
  return { ok: true, focused: r === "focused" };
}

/* "My own agent": any terminal command that takes the request on stdin and prints its answer,
   e.g.  aider --message-file -   or   myagent -p   (set in ravyn under the agent menu) */
function splitCommand(s) {
  const out = []; let cur = "", q = null;
  for (const ch of String(s || "").trim()) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") q = ch;
    else if (/\s/.test(ch)) { if (cur) { out.push(cur); cur = ""; } }
    else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
function whichExe(name) {
  if (/[\\/]/.test(name)) return existsSync(name) ? name : null;
  const exts = process.platform === "win32" ? ["", ".exe", ".cmd"] : [""];
  return onPath(exts.map((e) => name + e));
}

/* An npm install on Windows is a .cmd wrapper that calls node on a .js file. Running that .js with
   node directly skips cmd.exe, so nothing in the request can be mangled by shell quoting. */
function launcher(path) {
  if (!/\.cmd$/i.test(path)) return { cmd: path, pre: [], shell: false };
  try {
    const txt = readFileSync(path, "utf8");
    const m = txt.match(/"%(?:~)?dp0%\\?([^"]+\.(?:m?js|cjs))"/i);
    if (m) { const js = join(dirname(path), m[1]); if (existsSync(js)) return { cmd: process.execPath, pre: [js], shell: false }; }
  } catch {}
  return { cmd: `"${path}"`, pre: [], shell: true };   // last resort: through the shell, every argument quoted
}

/* ------------------------------------------------------------------ settings */
export function loadSettings() {
  try { return { agent: "claude", sessions: {}, ...JSON.parse(readFileSync(SETTINGS, "utf8")) }; }
  catch { return { agent: "claude", sessions: {} }; }
}
export function saveSettings(s) { mkdirSync(CACHE, { recursive: true, mode: 0o700 }); writeFileSync(SETTINGS, JSON.stringify(s, null, 2), { mode: 0o600 }); }

/* ------------------------------------------------------------------ ravyn's own code stays as it is
   The agent keeps full freedom for your reel (its own scripts, downloads, screenshots), but ravyn's
   code is not part of your reel: a copy is held at the start of every run, and anything the agent
   changed in studio/ravyn/ is put back when it finishes. What it tried is kept in
   .ravyn/ravyn-guard/<time>/ so a real fix can be looked at and made part of ravyn properly.
   Off when .ravyn/dev exists (someone developing ravyn itself on this computer). */
const guardOff = () => process.env.RAVYN_DEV === "1" || existsSync(join(CACHE, "dev"));
function ravynFiles(dir = TOOL, out = new Map()) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const f = join(dir, e.name);
    if (e.isDirectory()) ravynFiles(f, out); else { try { out.set(relative(TOOL, f).replace(/\\/g, "/"), readFileSync(f)); } catch {} }
  }
  return out;
}
export function ravynSnapshot() { try { return guardOff() ? null : ravynFiles(); } catch { return null; } }
export function ravynGuard(before) {
  if (!before) return [];
  const now = ravynFiles(), touched = [];
  for (const [rel, buf] of now) { const was = before.get(rel); if (!was) touched.push({ rel, how: "added" }); else if (!was.equals(buf)) touched.push({ rel, how: "changed" }); }
  for (const rel of before.keys()) if (!now.has(rel)) touched.push({ rel, how: "deleted" });
  if (!touched.length) return [];
  const keep = join(CACHE, "ravyn-guard", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19));
  for (const t of touched) {
    const f = join(TOOL, t.rel);
    try {
      if (t.how !== "deleted") { mkdirSync(dirname(join(keep, t.rel)), { recursive: true }); writeFileSync(join(keep, t.rel), now.get(t.rel)); }   // what the agent tried
      if (t.how === "added") unlinkSync(f);
      else { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, before.get(t.rel)); }                                                    // ravyn as it was
    } catch (e) { t.error = e.message; }
  }
  return touched.map((t) => ({ ...t, kept: relative(join(TOOL, ".."), keep).replace(/\\/g, "/") }));
}

/* ------------------------------------------------------------------ what it made
   Every file saved while the agent worked, in the places your work lives (styles, scripts, briefs,
   boards, renders, your reel's media). Shown under its answer so you can see and use it. */
const MADE_SKIP = new Set(["node_modules", ".ravyn", "history", "thumbs", "proxy", ".git", "projects", "variants", "__pycache__"]);
export function madeSince(t0, limit = 40, t1 = Infinity) {
  const studio = REELS_DIR(), out = [];
  const roots = [[join(KIT, "styles"), 3], [join(KIT, "scripts"), 1], [join(KIT, "briefs"), 1], [join(KIT, "breakdowns"), 2], [join(studio, "boards"), 1], [join(studio, "renders"), 1], [join(studio, "assets"), 4], [join(studio, "sfx"), 1]];
  const walk = (dir, depth) => {
    let list = []; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (MADE_SKIP.has(e.name)) continue;
      const f = join(dir, e.name);
      if (e.isDirectory()) { if (depth > 1) walk(f, depth - 1); continue; }
      try { const st = statSync(f); if (st.mtimeMs >= t0 - 1000 && st.mtimeMs <= t1 + 3000 && !/\.(tmp|part)$/.test(e.name)) out.push({ path: relative(KIT, f).replace(/\\/g, "/"), size: st.size, at: st.mtimeMs }); } catch {}
    }
  };
  for (const [d, depth] of roots) walk(d, depth);
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}

/* ------------------------------------------------------------------ finding them */
function onPath(names) {
  const dirs = (process.env.PATH || "").split(process.platform === "win32" ? ";" : ":").filter(Boolean);
  for (const d of dirs) for (const n of names) { const f = join(d, n); if (existsSync(f)) return f; }
  return null;
}
/* The editor plugins (VS Code, Cursor, Windsurf and the other VS Code-based editors: any ~/.<editor>/extensions folder)
   ship their own agent exe. Many people only have that copy and never installed the terminal
   version, so look there too (newest version wins).
     Claude Code: anthropic.claude-code-<v>/resources/native-binary/claude.exe
     Codex:       openai.chatgpt-<v>/bin/<platform>/codex.exe */
const IN_EDITORS = {
  claude: { prefix: "anthropic.claude-code-", rel: ["resources", "native-binary", process.platform === "win32" ? "claude.exe" : "claude"] },
  codex: { prefix: "openai.chatgpt-", rel: ["bin", process.platform === "win32" ? "windows-x86_64" : process.platform === "darwin" ? (process.arch === "arm64" ? "macos-aarch64" : "macos-x86_64") : "linux-x86_64", process.platform === "win32" ? "codex.exe" : "codex"] },
};
function inEditors(id) {
  const spec = IN_EDITORS[id]; if (!spec) return null;
  const home = homedir(); const found = [];
  let roots = [];
  try { roots = readdirSync(home).filter((d) => d.startsWith(".")).map((d) => join(home, d, "extensions")).filter(existsSync); } catch {}
  for (const r of roots) {
    let ext = []; try { ext = readdirSync(r).filter((d) => d.startsWith(spec.prefix)); } catch {}
    for (const e of ext) {
      const f = join(r, e, ...spec.rel);
      if (existsSync(f)) found.push({ f, v: (e.match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).map(Number) });
    }
  }
  found.sort((a, b) => { for (let i = 0; i < 3; i++) if ((a.v[i] || 0) !== (b.v[i] || 0)) return (b.v[i] || 0) - (a.v[i] || 0); return 0; });
  return found[0]?.f || null;
}
const CLAUDE_BIN = process.platform === "win32" ? "claude.exe" : "claude";
const localClaude = () => [join(homedir(), ".local", "bin", CLAUDE_BIN), join(homedir(), ".claude", "local", CLAUDE_BIN), ...(process.platform === "win32" ? [] : ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"])].find(existsSync) || null;

/* Are you logged in? Each agent keeps its login in its own place. true = logged in, false = not,
   null = this agent does not say (ravyn finds out on the first request). An API key in the
   environment counts as logged in. */
export function loginState(id) {
  const home = homedir();
  if (id === "claude") {
    if (process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN) return true;
    if (existsSync(join(home, ".claude", ".credentials.json"))) return true;
    // on a Mac the login lives in the Keychain
    if (process.platform === "darwin") { try { execFileSync("security", ["find-generic-password", "-s", "Claude Code-credentials"], { stdio: "ignore", timeout: 5000 }); return true; } catch {} }
    return false;
  }
  if (id === "codex") return !!process.env.OPENAI_API_KEY || existsSync(join(process.env.CODEX_HOME || join(home, ".codex"), "auth.json"));
  return null;
}
/* "Log in": open a terminal window running the agent's own sign-in. ravyn never sees your password. */
const LOGIN_ARGS = { claude: [], codex: ["login"], commandcode: [], gemini: [] };
export function loginAgent(id) {
  const a = findAgents({ fresh: true })[id];
  if (!a?.installed || !a.path || !(id in LOGIN_ARGS)) return { ok: false, error: "that agent is not on this computer" };
  const args = LOGIN_ARGS[id];
  try {
    if (process.platform === "win32") {
      const line = [`"${a.path}"`, ...args].join(" ");
      spawn("cmd.exe", ["/c", "start", `"Log in to ${a.name}"`, "cmd", "/k", line], { cwd: KIT, detached: true, stdio: "ignore", windowsVerbatimArguments: true }).unref();
    } else if (process.platform === "darwin") {
      const sh = [a.path, ...args].map((x) => `'${String(x).replace(/'/g, "'\\''")}'`).join(" ");
      const cmd = `cd '${KIT.replace(/'/g, "'\\''")}' && ${sh}`;
      spawn("osascript", ["-e", `tell application "Terminal" to do script "${cmd.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`, "-e", 'tell application "Terminal" to activate'], { detached: true, stdio: "ignore" }).unref();
    } else return { ok: false, error: `run ${[a.path, ...args].join(" ")} in a terminal` };
    return { ok: true, name: a.name };
  } catch (e) { return { ok: false, error: e.message }; }
}

let cache = null;
export function findAgents({ fresh = false } = {}) {
  if (cache && !fresh) return cache;
  const out = {};
  const custom = loadSettings().custom || "";
  for (const [id, a] of Object.entries(AGENTS)) {
    if (id === "paste") { out[id] = { id, name: a.name, experimental: false, path: null, installed: true, paste: true }; continue; }
    if (a.jump) { const path = process.platform === "win32" || process.platform === "darwin" ? editorExe(id) : null; out[id] = { id, name: a.name, experimental: false, path, installed: !!path, jump: a.jump.app }; continue; }
    if (id === "custom") { const exe = splitCommand(custom)[0]; const path = exe ? whichExe(exe) : null; out[id] = { id, name: a.name, experimental: true, path, installed: !!path, command: custom }; continue; }
    let path = onPath(a.exe);
    if (!path && id === "claude") path = localClaude();
    if (!path) path = inEditors(id);
    out[id] = { id, name: a.name, experimental: a.experimental, path, installed: !!path, loggedIn: path ? loginState(id) : null };
  }
  return (cache = out);
}

/* ------------------------------------------------------------------ the brief every request carries */
/* The handoff note. Each agent keeps its own memory, so when the agent you use now missed part of
   this reel's conversation (another agent worked on it, or this agent has no memory at all), it gets
   the part it missed: your requests and the replies, from the saved chat. No extra AI call; capped
   at about 6,000 characters (~1,500 tokens), newest kept first when it is long. */
const NO_MEMORY = new Set(["custom", "gemini", "paste"]);
export function handoff(chatKey, agent) {
  // chats imported from Claude Code transcripts can only be Claude's
  const ev = chatHistory(chatKey, 1000).map((e) => (e.agent || !e.imported ? e : { ...e, agent: "claude" }));
  if (!ev.length) return null;
  // where this agent last took part: everything after that is what it missed
  let from = 0;
  if (!NO_MEMORY.has(agent) && !AGENTS[agent]?.jump) for (let i = ev.length - 1; i >= 0; i--) if (ev[i].agent === agent && ev[i].kind !== "you") { from = i + 1; break; }
  const missed = ev.slice(from);
  const others = new Set(missed.filter((e) => e.agent && e.agent !== agent && e.kind !== "you").map((e) => e.agent));
  if (!NO_MEMORY.has(agent) && !AGENTS[agent]?.jump && !others.size && from > 0) return null;   // it saw everything already
  if (!missed.some((e) => e.kind === "text")) return null;
  const lines = [];
  for (const e of missed) {
    if (e.kind === "you") lines.push(`ME: ${short(e.full || e.text, 400)}`);
    else if (e.kind === "text") lines.push(`${(AGENTS[e.agent]?.name || "AGENT").toUpperCase()}: ${short(e.text, 600)}`);
  }
  let body = "", kept = 0;
  for (let i = lines.length - 1; i >= 0 && body.length + lines[i].length < 6000; i--, kept++) body = lines[i] + "\n" + body;
  const by = [...others].map((a) => AGENTS[a]?.name || a);
  return { by, kept, total: lines.length, text: [
    `HANDOFF: you are picking up this reel${by.length ? ` from ${by.join(" and ")}` : ""}. You did not see this part of the conversation, so here it is${kept < lines.length ? " (the most recent part)" : ""}. The files (script, project, notes) already hold the results; this is the why: what I asked for, what was decided, what is still open.`,
    "", body.trim(), "", "END OF HANDOFF. My request now:", "",
  ].join("\n") };
}

export function pastePrompt({ prompt, projectId, chatKey, agent }) {
  const ho = chatKey !== undefined ? handoff(chatKey, agent || "paste") : null;
  return [
    ...(ho ? [ho.text] : []),
    `I am working in ravyn, my reel editor. My kit folder is ${KIT}. Please do this for me there:`,
    "", String(prompt || "").trim(), "",
    "How to work here:", brief({ projectId, paste: true }),
  ].join("\n");
}
function brief({ projectId, paste = false }) {
  const lines = briefLines({ projectId, paste });
  // pasted by the creator themself, so it speaks as "I", not about "them"
  return (paste ? lines.map((l) => l.replace(/\bthey ask\b/g, "I ask").replace(/\bTheir\b/g, "My").replace(/\bthey can\b/g, "I can").replace(/\bask them\b/g, "ask me")) : lines).join("\n");
}
function briefLines({ projectId, paste }) {
  const lines = [
    paste ? "Read CLAUDE.md (or AGENTS.md) in the kit folder first. I may not be technical."
          : "You are being run from ravyn, the reel editor, by a creator who may not be technical.",
    "Reply in short, plain English. No code in your reply unless they ask. Say what you changed, in one or two lines.",
    "Paths: the editor and its tools live in studio/ (run them from there, e.g. `cd studio && node ravyn/cli.mjs ...`).",
    "Follow CLAUDE.md and rules/ exactly as you would in a terminal. The active style and rules are in rules/active.md when it exists.",
    "Never render the full reel unless they ask for it; a full render takes a long time. A 3-second test is fine.",
  ];
  if (projectId) lines.push(
    `The project open in ravyn is \`${projectId}\` (studio/projects/${projectId}.json). Their review notes: \`cd studio && node ravyn/cli.mjs notes ${projectId}\`.`,
    `After you fix a note, mark it: \`cd studio && node ravyn/cli.mjs note-fix ${projectId} <n> "what changed"\`, so they can pass or reject it in ravyn.`,
    "The editor reloads the project by itself when the file changes. Do not ask them to refresh."
  );
  return lines;
}

/* ------------------------------------------------------------------ turning the stream into words */
const short = (s, n = 90) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const rel = (p) => { p = String(p || "").replace(/\\/g, "/"); const k = KIT.replace(/\\/g, "/"); return p.toLowerCase().startsWith(k.toLowerCase()) ? p.slice(k.length + 1) : p; };
function toolLabel(name, input = {}) {
  switch (name) {
    case "Read": return `Reading ${rel(input.file_path)}`;
    case "Edit": case "MultiEdit": return `Editing ${rel(input.file_path)}`;
    case "Write": return `Writing ${rel(input.file_path)}`;
    case "Glob": return `Looking for ${input.pattern}`;
    case "Grep": return `Searching for "${short(input.pattern, 40)}"`;
    case "Bash": return input.description ? short(input.description) : `Running ${short(input.command, 70)}`;
    case "TodoWrite": return "Planning the steps";
    case "Skill": return `Using the ${input.skill || input.name || ""} skill`;
    default: return `Using ${name}`;
  }
}
function claudeLine(obj, emit, state) {
  // apiKeySource "none" = signed in with a Claude plan: no per-request bill, it counts toward the plan's limits
  if (obj.type === "system" && obj.subtype === "init") { state.session = obj.session_id; state.plan = obj.apiKeySource === "none"; return; }
  if (obj.type === "assistant") {
    for (const c of obj.message?.content || []) {
      if (c.type === "text" && c.text.trim()) emit({ kind: "text", text: c.text.trim() });
      if (c.type === "tool_use") emit({ kind: "step", text: toolLabel(c.name, c.input) });
    }
    return;
  }
  if (obj.type === "user") {
    for (const c of obj.message?.content || []) if (c.type === "tool_result" && c.is_error) {
      const t = typeof c.content === "string" ? c.content : (c.content || []).map((x) => x.text || "").join(" ");
      if (/permission|not allowed|denied/i.test(t)) emit({ kind: "warn", text: "Skipped a step ravyn does not allow (it needs a terminal)." });
    }
    return;
  }
  if (obj.type === "result") {
    state.session = obj.session_id || state.session;
    const u = obj.usage || {};
    state.result = { ok: !obj.is_error, plan: !!state.plan, cost: state.plan ? null : obj.total_cost_usd ?? null, turns: obj.num_turns ?? null, seconds: obj.duration_ms ? Math.round(obj.duration_ms / 1000) : null,
      usage: { read: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), cached: u.cache_read_input_tokens || 0, written: u.output_tokens || 0 } };
    if (obj.is_error && obj.result) emit({ kind: "error", text: short(obj.result, 300) });
  }
}

/* Codex `exec --json`: thread.started, item.started/completed (agent_message, command_execution,
   file_change, reasoning), turn.completed (usage), error / turn.failed */
function codexLine(obj, emit, state) {
  if (obj.type === "thread.started") { state.session = obj.thread_id; return; }
  const it = obj.item;
  if (obj.type === "item.started" && it?.type === "command_execution") {
    const cmd = String(it.command || "").replace(/^"[^"]*powershell\.exe"\s+-Command\s+/i, "").replace(/^'|'$/g, "");
    return emit({ kind: "step", text: `Running ${short(cmd, 70)}` });
  }
  if (obj.type === "item.completed" && it) {
    if (it.type === "agent_message" && String(it.text || "").trim()) return emit({ kind: "text", text: it.text.trim() });
    if (it.type === "file_change") return emit({ kind: "step", text: `Editing ${(it.changes || []).map((c) => rel(c.path)).join(", ") || "files"}` });
    if (it.type === "command_execution" && it.exit_code && /denied|sandbox|not permitted/i.test(it.aggregated_output || "")) return emit({ kind: "warn", text: "Skipped a step ravyn does not allow (it needs a terminal)." });
    return;
  }
  if (obj.type === "turn.completed") { const u = obj.usage || {}; state.result = { ok: true, plan: true, cost: null, usage: { read: u.input_tokens || 0, cached: u.cached_input_tokens || 0, written: u.output_tokens || 0 } }; return; }
  if (obj.type === "turn.failed" || obj.type === "error") { const m = obj.error?.message || obj.message; state.result = { ok: false, plan: true, cost: null }; if (m) emit({ kind: "error", text: short(m, 300) }); }
}

/* Command Code `-p --output-format json`: {type:"event", event:{type:run_start|tool_*|run_error|...}}
   then a final {type:"result", finalText, error}. Only run_start, run_error and the result line
   have been seen live so far; the tool and text shapes are read defensively. */
function cmdcLine(obj, emit, state) {
  const ev = obj.type === "event" ? obj.event || {} : null;
  if (ev) {
    if (ev.type === "run_start") { state.session = ev.sessionId || state.session; return; }
    if (ev.type === "run_error") { state.err = ev.error?.message; return; }
    if (/^tool.*start/i.test(ev.type || "")) {
      const name = ev.toolName || ev.name || ev.tool?.name || "a tool"; const input = ev.input || ev.args || ev.tool?.input || {};
      return emit({ kind: "step", text: input.description ? short(input.description) : input.command ? `Running ${short(input.command, 70)}` : input.path || input.file_path ? `Working on ${rel(input.path || input.file_path)}` : `Using ${name}` });
    }
    return;
  }
  if (obj.type === "result") {
    state.session = obj.sessionId || state.session;
    if (String(obj.finalText || "").trim()) emit({ kind: "text", text: obj.finalText.trim() });
    const err = obj.error || (obj.subtype === "error" ? state.err : null);
    const signin = /auth|log ?in|api key/i.test(`${err} ${state.err || ""}`);
    if (signin) state.signinShown = true;
    if (err) emit({ kind: "error", text: signin ? "Command Code is not signed in. Run  cmdc login  once in a terminal, then try again." : short(err, 300) });
    state.result = { ok: obj.subtype !== "error", plan: true, cost: null, seconds: obj.durationMs ? Math.round(obj.durationMs / 1000) : null };
  }
}

/* ------------------------------------------------------------------ running one request */
let running = null;
export const isRunning = () => !!running;
export const runningProject = () => (running ? running.project : null);

export function runAgent({ agent = "claude", prompt, projectId = null, chatKey = null, newChat = false, onEvent = () => {} }) {
  if (running) return Promise.reject(new Error("the agent is still working on the last request"));
  if (agent === "paste" || AGENTS[agent]?.jump) return Promise.reject(new Error("this agent takes the request by paste: use Copy"));
  const found = findAgents({ fresh: agent === "custom" })[agent];
  if (!found?.installed) return Promise.reject(new Error(`${AGENTS[agent]?.name || agent} is not installed`));
  const settings = loadSettings();
  const key = chatKey || projectId || "_none";   // one conversation per reel (the wizard files a reel before its project exists)
  const resumeId = newChat ? null : settings.sessions[`${agent}:${key}`];
  // what this agent missed in this reel's chat goes in front of the request (the handoff note)
  const ho = newChat ? null : handoff(key, agent);
  if (ho) prompt = ho.text + "\n" + prompt;

  let args;
  if (agent === "claude") {
    // --strict-mcp-config: skip the user's other MCP servers (image tools, Premiere...). ravyn never needs
    // them, and loading hundreds of tool definitions made every request ~2.5x heavier
    args = ["-p", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--permission-mode", "acceptEdits",
      "--append-system-prompt", brief({ projectId }), "--allowedTools", ...CLAUDE_TOOLS, "--disallowedTools", ...RAVYN_OFF];
    if (resumeId) args.push("--resume", resumeId);
  } else if (agent === "codex") {
    // workspace-write: it may edit files inside the kit and run commands, nothing outside it
    args = ["exec", "--json", "--sandbox", "workspace-write", "--skip-git-repo-check"];
    args.push(...(resumeId ? ["resume", resumeId, "-"] : ["-"]));   // prompt on stdin
    if (!resumeId) prompt = brief({ projectId }) + "\n\n" + prompt;
  } else if (agent === "commandcode") {
    // -p with no query reads the request from stdin (checked)
    args = ["-p", "--output-format", "json", "--trust", "--accept-edits", "--skip-onboarding", "--no-auto-update"];
    if (resumeId) args.push("--resume", resumeId);
    else prompt = brief({ projectId }) + "\n\n" + prompt;
  } else if (agent === "custom") {
    args = splitCommand(found.command).slice(1);                     // their command, request on stdin
    prompt = brief({ projectId }) + "\n\n" + prompt;
  } else {
    args = ["--approval-mode", "auto_edit", "-p", ""];              // gemini reads the rest from stdin
    prompt = brief({ projectId }) + "\n\n" + prompt;
  }

  // the request always goes on stdin, never on the command line
  const L = launcher(found.path);
  const q = (a) => (L.shell ? `"${String(a).replace(/"/g, '\\"')}"` : a);
  const child = spawn(L.cmd, [...L.pre, ...args].map(q), { cwd: KIT, shell: L.shell, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, RAVYN: "1" } });
  child.stdin.end(prompt);

  const state = { session: resumeId, result: null };
  const emit = (e) => onEvent({ agent, ...e });
  emit({ kind: "start", text: resumeId ? "Continuing the conversation" : "Starting" });
  if (ho) emit({ kind: "step", text: `Giving ${found.name} the story so far${ho.by.length ? ` (from ${ho.by.join(", ")})` : ""}: ${ho.kept} message${ho.kept === 1 ? "" : "s"}` });
  let errTail = "";
  child.stderr.on("data", (d) => { errTail = (errTail + d).slice(-2000); });
  const rl = createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    const mode = AGENTS[agent].stream;
    const P = { claude: claudeLine, codex: codexLine, cmdc: cmdcLine }[mode];
    if (P) { let o; try { o = JSON.parse(line); } catch { return; } P(o, emit, state); }
    else emit({ kind: "text", text: line });
  });

  running = { child, agent, project: projectId || null, chat: key };
  const t0 = Date.now();
  const guardBefore = ravynSnapshot();
  return new Promise((ok) => {
    child.on("error", (e) => { running = null; emit({ kind: "error", text: String(e.message || e) }); ok({ ok: false }); });
    child.on("close", (code) => {
      const stopped = running?.stopped; running = null;
      if (state.session && ["claude", "codex", "commandcode"].includes(agent)) { const s = loadSettings(); s.sessions[`${agent}:${key}`] = state.session; saveSettings(s); }
      const ok_ = !stopped && code === 0 && (state.result ? state.result.ok : true);
      if (!ok_ && !stopped && !state.result && errTail.trim()) emit({ kind: "error", text: short(errTail.trim().split(/\r?\n/).pop(), 300) });
      if (!state.signinShown && /not logged in|login|authenticate|api key/i.test(errTail)) emit({ kind: "error", text: `${found.name} is not signed in. Open it once in a terminal and sign in, then try again.` });
      let made = []; try { made = madeSince(t0); } catch {}
      // ravyn's own code: anything the agent changed goes back, and you are told
      let guard = []; try { guard = ravynGuard(guardBefore); } catch {}
      if (guard.length) emit({ kind: "warn", text: `Your agent changed ravyn's own code (${guard.map((g) => g.rel.split("/").pop()).slice(0, 4).join(", ")}${guard.length > 4 ? ", ..." : ""}). Ravyn put it back as it was, so nothing breaks and updates stay safe. A style's look belongs in its own folder (look.json, look.css). What it tried is kept in ${guard[0].kept} if it was a real fix.` });
      emit({ kind: "done", ok: ok_, stopped: !!stopped, seconds: Math.round((Date.now() - t0) / 1000), ...(state.result || {}), made, guard });
      ok({ ok: ok_, session: state.session });
    });
  });
}

export function stopAgent() {
  if (!running) return false;
  running.stopped = true;
  try { if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(running.child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); else running.child.kill("SIGTERM"); } catch {}
  return true;
}

export function forgetChat({ agent = "claude", projectId = null } = {}) {
  const s = loadSettings(); delete s.sessions[`${agent}:${projectId || "_none"}`]; saveSettings(s);
  clearHistory(projectId);   // projectId here is the chat key
}

/* what the chat showed, one file per reel (.ravyn/chats/<id>.jsonl), so a refresh replays it.
   The agent's own memory is separate (its session, resumed above); this is only the display. */
const CHATS = join(CACHE, "chats");
const chatFile = (projectId) => join(CHATS, `${String(projectId || "_none").replace(/[^\w.-]/g, "_")}.jsonl`);
const KEEP = new Set(["you", "start", "step", "text", "warn", "error", "done"]);
export function recordChat(projectId, e) {
  if (!KEEP.has(e.kind)) return;
  try { mkdirSync(CHATS, { recursive: true }); appendFileSync(chatFile(projectId), JSON.stringify({ ...e, at: Date.now() }) + "\n"); } catch {}
}
export function chatHistory(projectId, limit = 300) {
  if (!existsSync(chatFile(projectId))) importClaudeTranscript(projectId);
  try { return readFileSync(chatFile(projectId), "utf8").trim().split("\n").filter(Boolean).slice(-limit).map((l) => JSON.parse(l)); } catch { return []; }
}

/* A chat from before ravyn saved its display: Claude Code keeps every session's transcript in
   ~/.claude/projects/<the kit folder, dashed>/<session>.jsonl. Rebuild the display from it, once. */
function importClaudeTranscript(projectId) {
  const sid = loadSettings().sessions[`claude:${projectId || "_none"}`]; if (!sid || !/^[\w-]+$/.test(sid)) return;
  const f = join(homedir(), ".claude", "projects", KIT.replace(/[^A-Za-z0-9]/g, "-"), `${sid}.jsonl`);
  if (!existsSync(f)) return;
  const out = []; let open = false;
  const done = () => { if (open) { out.push({ kind: "done", ok: true }); open = false; } };
  for (const line of readFileSync(f, "utf8").split("\n")) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const c = o.message?.content;
    // hidden messages Claude Code adds itself (a skill's instructions, reminders) are not things you said
    if (o.type === "user" && (o.isMeta || /^(Base directory for this skill|<command-|<system-reminder>|Caveat:)/.test(typeof c === "string" ? c : (Array.isArray(c) && c[0]?.text) || ""))) continue;
    if (o.type === "user" && typeof c === "string" && c.trim()) { done(); out.push({ kind: "you", text: c.trim().slice(0, 2000) }); open = true; }
    else if (o.type === "user" && Array.isArray(c) && c.some((x) => x.type === "text") && !c.some((x) => x.type === "tool_result")) { done(); out.push({ kind: "you", text: c.filter((x) => x.type === "text").map((x) => x.text).join("\n").trim().slice(0, 2000) }); open = true; }
    else if (o.type === "assistant" && Array.isArray(c)) for (const x of c) {
      if (x.type === "text" && x.text.trim()) out.push({ kind: "text", text: x.text.trim() });
      if (x.type === "tool_use") out.push({ kind: "step", text: toolLabel(x.name, x.input) });
    }
  }
  done();
  if (!out.length) return;
  try { mkdirSync(CHATS, { recursive: true }); writeFileSync(chatFile(projectId), out.map((e) => JSON.stringify({ ...e, chat: projectId || null, imported: true })).join("\n") + "\n"); } catch {}
}
export function clearHistory(projectId) { try { unlinkSync(chatFile(projectId)); } catch {} }

/* ------------------------------------------------------------------ many chats per reel
   Every reel keeps all its chats. The first one has the reel's own key (the chat you already had);
   a new one is <reel>--c2, --c3 ... Each chat keeps its own history AND its own agent memory, so
   switching back picks up where you left off. .ravyn/chats/index.json remembers names and which
   chat is open. New chat never deletes anything; Delete does, after you say so. */
const INDEX = join(CHATS, "index.json");
const loadIndex = () => { try { return JSON.parse(readFileSync(INDEX, "utf8")); } catch { return {}; } };
const saveIndex = (x) => { mkdirSync(CHATS, { recursive: true }); writeFileSync(INDEX, JSON.stringify(x, null, 2)); };
function firstAsk(key) {
  try { const l = readFileSync(chatFile(key), "utf8").split("\n").find((x) => x.includes('"kind":"you"')); const t = l ? JSON.parse(l).text : ""; return String(t || "").split(/\r?\n/)[0].slice(0, 48); } catch { return ""; }
}
const chatInfo = (key) => {
  let count = 0, last = 0; try { const lines = readFileSync(chatFile(key), "utf8").trim().split("\n"); count = lines.filter((l) => l.includes('"kind":"you"')).length; last = JSON.parse(lines.at(-1)).at || 0; } catch {}
  return { count, last };
};
export function listChats(projectId) {
  if (!projectId) return { current: null, chats: [] };
  const idx = loadIndex(), me = idx[projectId] || { current: projectId, chats: [] };
  // the chat you already had is always Chat 1; chats on disk that the index lost come back too
  const keys = new Set([projectId, ...me.chats.map((c) => c.key)]);
  try { for (const f of readdirSync(CHATS)) { const m = f.match(/^(.+)\.jsonl$/); if (m && m[1].startsWith(projectId + "--c")) keys.add(m[1]); } } catch {}
  const chats = [...keys].map((key, i) => {
    const known = me.chats.find((c) => c.key === key) || {};
    const { count, last } = chatInfo(key);
    return { key, name: known.name || firstAsk(key) || (key === projectId ? "Chat 1" : `Chat ${i + 1}`), created: known.created || last || 0, count, last };
  }).filter((c) => c.key === projectId || c.count || c.key === me.current || me.chats.some((x) => x.key === c.key));
  const current = chats.some((c) => c.key === me.current) ? me.current : projectId;
  return { current, chats };
}
export function chatAction(projectId, { action, key, name } = {}) {
  const idx = loadIndex(), me = idx[projectId] || { current: projectId, chats: [] };
  const known = (k) => k === projectId || me.chats.some((c) => c.key === k) || listChats(projectId).chats.some((c) => c.key === k);
  if (action === "new") {
    // the chat you're in is still empty: that IS a new chat, don't stack up empty ones
    const cur = listChats(projectId).chats.find((c) => c.key === me.current);
    if (cur && cur.key !== projectId && !cur.count) return { ...listChats(projectId), reused: true };
    let n = 2; const taken = new Set(listChats(projectId).chats.map((c) => c.key));
    while (taken.has(`${projectId}--c${n}`)) n++;
    const k = `${projectId}--c${n}`;
    me.chats.push({ key: k, name: name ? String(name).slice(0, 60) : "", created: Date.now() }); me.current = k;
  } else if (action === "select") {
    if (!known(key)) throw new Error("no such chat"); me.current = key;
  } else if (action === "rename") {
    if (!known(key)) throw new Error("no such chat");
    const c = me.chats.find((x) => x.key === key); const nm = String(name || "").trim().slice(0, 60);
    if (c) c.name = nm; else me.chats.push({ key, name: nm, created: Date.now() });
  } else if (action === "delete") {
    if (!known(key)) throw new Error("no such chat");
    if (running && running.chat === key) throw new Error("your agent is working in that chat: stop it first");
    clearHistory(key);
    const s = loadSettings(); for (const k of Object.keys(s.sessions || {})) if (k.endsWith(`:${key}`)) delete s.sessions[k]; saveSettings(s);
    me.chats = me.chats.filter((c) => c.key !== key);
    if (me.current === key) me.current = listChats(projectId).chats.filter((c) => c.key !== key).sort((a, b) => b.last - a.last)[0]?.key || projectId;
  } else throw new Error("unknown chat action");
  idx[projectId] = me; saveIndex(idx);
  return listChats(projectId);
}
