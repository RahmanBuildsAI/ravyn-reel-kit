// The Agent panel: ask your AI agent for an edit without leaving ravyn. The server runs the agent
// in the background (lib/agent.mjs) and streams what it does; the project reloads by itself when
// the agent rebuilds it. Also the setup check shown on first launch.
import { withAt } from "/ui/footage.js";
import { S, bus, api, saveNow, setTime } from "/ui/state.js";
import { $, el, MOD, isMac } from "/ui/util.js";
import { madeStrip } from "/ui/made.js";

const PRESETS = [
  { id: "notes", label: "Apply my notes", chip: "Apply my notes", sub: "fix every open note, then mark each one so you can check it",
    prompt: () => "Apply my open review notes on this reel. Read them with the notes command, fix each one, mark each fixed note with note-fix, then tell me in one short line per note what you changed." },
  { id: "check", label: "Check it and fix problems", chip: "Check and fix", sub: "run the quality check, fix what it finds",
    prompt: () => "Run the check on this reel and fix every problem it finds. Then tell me what was wrong and what you changed, in plain words." },
  { id: "test", label: "3-second test render", chip: "3 s test", sub: "from where the playhead is now",
    prompt: () => `Make a 3-second test render of this reel starting at ${S.t.toFixed(2)} seconds, and tell me where the file is.` },
  { id: "explain", label: "What's in this reel?", chip: "What's in it?", sub: "a plain summary, scene by scene",
    prompt: () => "Give me a short plain summary of this reel, scene by scene: what is on screen and what is said. No changes." },
];

let busy = false, agents = {}, current = "claude";
const GROUPS = [
  { label: "Works inside ravyn", ids: ["claude", "codex", "commandcode", "gemini"], how: "works inside ravyn: every step shows here" },
  { label: "Opens your editor", ids: ["antigravity", "cursor", "vscode"], how: "opens in the editor: you paste the request there" },
  { label: "Other", ids: ["custom", "paste"] },
];
const RUNS = GROUPS[0].ids, EDITORS = GROUPS[1].ids;
const logEl = () => $("#agentLog");

/* the agent asked a question and listed numbered options ("What do you want to do? 1. ... 2. ..."):
   each option becomes a button. Returns [] when the text is not a question with 2 to 6 options. */
export function choices(text) {
  const lines = String(text || "").split(/\r?\n/);
  const opts = lines.map((l) => l.match(/^\s*(\d+)[.)]\s+(.+)$/)).filter(Boolean).map((m) => ({ n: +m[1], line: m[2].replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").trim() }));
  const asks = lines.some((l) => !/^\s*\d+[.)]\s/.test(l) && /\?\s*$/.test(l.trim()));
  return asks && opts.length >= 2 && opts.length <= 6 ? opts : [];
}
export const choiceReply = (o) => `Option ${o.n}: ${o.line}\nGo ahead with that.`;

/* the scenes an answer talks about ("Scene 11", "scenes 11 and 13"): their pictures under the answer,
   click one to go there */
function sceneChips(text) {
  const th = S.sceneThumbs || []; if (!th.length) return null;
  const ns = [];
  for (const m of String(text).matchAll(/\bscenes?\s+((?:\d+(?:\s*(?:,|and|&)\s*)?)+)/gi)) for (const d of m[1].match(/\d+/g) || []) if (!ns.includes(+d) && th[+d - 1]) ns.push(+d);
  if (!ns.length) return null;
  return el("div", { class: "ag-scs" }, ...ns.slice(0, 4).map((n) => { const s = th[n - 1];
    return el("button", { class: "ag-sc", title: `go to scene ${n}`, onclick: () => setTime(s.t + 0.001) }, el("img", { src: s.url, alt: "" }), el("span", {}, el("b", { text: `Scene ${n}` }), el("span", { class: "dim", text: s.line || "" }))); }));
}
const agentName = () => agents[current]?.name || "Your agent";
function bubble(kind, text) {
  const box = logEl(); if (!box) return;
  const cls = { you: "ag-you", text: "ag-text", step: "ag-step", warn: "ag-warn", error: "ag-err", done: "ag-done", start: "ag-step ag-work" }[kind] || "ag-step";
  // the agent's progress is ONE line that updates (shimmering while it works), so the panel stays calm
  const work = [...box.querySelectorAll(".ag-work")].pop();
  if (kind === "step" && work) { work.textContent = text; box.scrollTop = box.scrollHeight; return; }
  if (kind === "text") {
    const board = /BOARD-[\w.-]+\.html/.test(text) && S.project ? el("button", { class: "primary ag-board", text: "Open the board", onclick: () => bus.emit("open-wizard", { reel: S.project?.reel, view: "board" }) }) : null;
    const sayer = el("div", { class: "ag-text ag-said" }, el("span", { class: "gem" }), el("div", { class: "ag-body" }, el("div", { class: "ag-who", text: agentName() }), el("div", { text }), sceneChips(text), board));
    if (work) work.before(sayer); else box.append(sayer);
  }
  else box.append(el("div", { class: cls, text, title: kind === "you" ? "click to read it all" : null, onclick: kind === "you" ? (e) => e.currentTarget.classList.toggle("open") : null }));
  box.scrollTop = box.scrollHeight;
}
function endWork() { for (const w of logEl()?.querySelectorAll(".ag-work") || []) w.remove(); }
function setBusy(on) {
  busy = on;
  $("#agentSend").disabled = false; $("#agentStop").hidden = !on;
  $("#agentSend").textContent = on ? "Queue it" : sendLabel();
  $("#agentSend").title = on ? "your agent is working: this sends the moment it is done" : "";
  const now = $("#agentNow"); if (now) now.hidden = !on;
  for (const b of document.querySelectorAll("[data-agent-preset]")) b.disabled = on || !S.project;
  for (const b of document.querySelectorAll("[data-agent-choice]")) b.disabled = on;
  $("#agentState").textContent = on ? "working…" : "";
  const dot = $("#agentDot"); if (dot) dot.hidden = !on;
}

/* copy and paste: for agents that live only inside an app's chat box (no terminal command).
   ravyn writes the full request; when their agent changes the reel, ravyn reloads it anyway. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { const t = el("textarea", { style: { position: "fixed", opacity: "0" } }); t.value = text; document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand("copy"); } catch {} t.remove(); return ok; }
}
async function sendPaste(prompt, label, chat) {
  bubble("you", label || prompt);
  let text; try { text = (await api("/api/agent/paste", { prompt, id: S.project?.id || null, chat: chat ?? panelKey(), agent: "paste" })).text; } catch (e) { return bubble("error", e.message); }
  const ok = await copyText(text);
  const pre = el("pre", { class: "ag-paste", text });
  const again = el("button", { text: "Copy again", onclick: async () => { await copyText(text); again.textContent = "Copied"; setTimeout(() => (again.textContent = "Copy again"), 1500); } });
  const box = logEl();
  box.append(el("div", { class: "ag-text ag-keep" },
    el("div", { text: ok ? "Copied. Paste it into your agent's chat and send it. The reel reloads here by itself when your agent is done." : "Copy this and paste it into your agent's chat:" }),
    el("details", {}, el("summary", { text: "see what was copied" }), pre), again));
  box.scrollTop = box.scrollHeight;
}

/* copy + jump: for an editor's built-in agent (Antigravity, Cursor, Copilot). Copy, bring the
   editor forward, the creator pastes. The copy happens first, while this page still has focus. */
async function sendJump(prompt, label, chat) {
  const a = agents[current]; const app = a.jump;
  bubble("you", label || prompt);
  let text; try { text = (await api("/api/agent/paste", { prompt, id: S.project?.id || null, chat: chat ?? panelKey(), agent: current })).text; } catch (e) { return bubble("error", e.message); }
  const ok = await copyText(text);
  const show = el("button", { class: "primary", text: `Show ${app}`, onclick: () => api("/api/agent/focus", { agent: current }).catch(() => {}) });
  const again = el("button", { text: "Copy again", onclick: async () => { await copyText(text); again.textContent = "Copied"; setTimeout(() => (again.textContent = "Copy again"), 1500); } });
  const box = logEl();
  box.append(el("div", { class: "ag-text ag-keep ag-card" },
    el("div", {}, el("b", { text: ok ? "Copied. " : "" }), document.createTextNode(`In ${app}, click the agent's chat box, press ${MOD}+V, then Enter.`)),
    el("div", { class: "dim", text: "The reel reloads here by itself when the agent is done." }),
    el("details", {}, el("summary", { text: "see what was copied" }), el("pre", { class: "ag-paste", text })),
    el("div", { class: "row", style: { padding: "4px 0 0" } }, show, again)));
  box.scrollTop = box.scrollHeight;
  if (ok) setTimeout(() => api("/api/agent/focus", { agent: current }).catch(() => {}), 600);  // a beat to read the line first
}

/* which saved chat the panel shows: the open reel's current chat (a reel can have many), or the
   general one when no reel is open */
let chatsFor = { id: null, current: null, chats: [] };
export const currentChat = (projectId) => (projectId && chatsFor.id === projectId && chatsFor.current ? chatsFor.current : projectId || null);
const panelKey = () => currentChat(S.project?.id || null);
const sendLabel = () => (current === "paste" || agents[current]?.jump ? "Copy" : "Send");

/* ---------------------------------------------------------------- the queue
   While your agent works you can still send: the message waits ("Queued") and goes the moment the
   current job is done, in the same conversation. Edit or cancel it while it waits. "Stop and send
   now" stops the job and sends yours straight away. Kept across a refresh (this browser). */
const QK = "ravyn.agent.queue";
let queue = (() => { try { return JSON.parse(localStorage.getItem(QK) || "[]").filter((q) => q && q.prompt); } catch { return []; } })();
let sendNow = null;   // the message waiting for a stop to finish
const saveQueue = () => { try { localStorage.setItem(QK, JSON.stringify(queue)); } catch {} };
export const queuedFor = (id) => queue.some((q) => (q.id ?? null) === (id ?? null)) || (!!sendNow && (sendNow.id ?? null) === (id ?? null));
function paintQueue() {
  const box = logEl(); if (!box) return;
  for (const q of box.querySelectorAll(".ag-queued")) q.remove();
  for (const q of queue) {
    if ((q.chat ?? null) !== panelKey()) continue;
    box.append(el("div", { class: "ag-you ag-queued", title: "waiting: it sends when your agent is done" },
      el("span", { class: "ag-qtag", text: "Queued · sends when it's done" }),
      el("div", { text: q.label || q.prompt }),
      el("div", { class: "ag-qkeys" },
        el("button", { class: "quiet", text: "Edit", onclick: (e) => { e.stopPropagation(); unqueue(q); const i = $("#agentInput"); i.value = q.prompt; i.focus(); } }),
        el("button", { class: "quiet", text: "Cancel", onclick: (e) => { e.stopPropagation(); unqueue(q); } }))));
  }
  box.scrollTop = box.scrollHeight;
  bus.emit("agent-queue", queue.length);
}
function unqueue(q) { queue = queue.filter((x) => x !== q); saveQueue(); paintQueue(); }
function enqueue(prompt, { label, id, chat } = {}) {
  const pid = id !== undefined ? id : S.project?.id || null, key = chat !== undefined ? chat : panelKey();
  queue.push({ prompt, label: label || "", id: pid, chat: key, at: Date.now() }); saveQueue(); paintQueue();
}
/* the job is done: the next message goes (a stop-and-send first, then the queue in order) */
let flushing = false;
async function flush() {
  if (busy || flushing) return;
  const next = sendNow || queue[0]; if (!next) return;
  flushing = true;
  try {
    if (sendNow === next) sendNow = null; else { queue.shift(); saveQueue(); }
    paintQueue();
    // the server frees the agent just before it says "done"; a moment later is always safe
    await new Promise((ok) => setTimeout(ok, 400));
    await send(next.prompt, { label: next.label, id: next.id, chat: next.chat, fromQueue: true });
  } finally { flushing = false; }
}
async function stopAndSend(text) {
  text = String(text || "").trim(); if (!text) { $("#agentInput").focus(); return bus.emit("toast", { text: "Type what you want instead first" }); }
  sendNow = { prompt: `I stopped you mid-task on purpose. Everything you already saved stays as it is; finish or undo any half-done step so nothing is left broken. Instead, do this:\n${text}`, label: text, id: S.project?.id || null, chat: panelKey() };
  bubble("step", "Stopping your agent, then sending yours…");
  try { await api("/api/agent/stop", {}); } catch {}
  // if it had already finished, nothing else will call flush
  setTimeout(() => { if (!busy) flush(); }, 1500);
}

async function send(prompt, { label, id, chat, fromQueue = false } = {}) {
  prompt = String(prompt || "").trim(); if (!prompt) return;
  // working: copy and paste agents have no job to wait for; everything else waits its turn
  if (busy && !fromQueue && current !== "paste" && !agents[current]?.jump) return enqueue(prompt, { label, id, chat });
  if (busy) return;
  if (current === "paste") return sendPaste(prompt, label, chat);
  if (agents[current]?.jump) return sendJump(prompt, label, chat);
  if (current === "custom" && !agents.custom?.installed) { $("#agentCustomRow").hidden = false; $("#agentCustom").focus(); bubble("warn", "Type the command that starts your agent first (it gets your request on stdin)."); logEl().lastChild.classList.add("ag-keep"); return; }
  if (!agents[current]?.installed) { bus.emit("toast", { text: "That agent is not on this computer. Pick another in the agent menu, or use Copy and paste.", bad: true }); return; }
  try { await saveNow?.(); } catch {}
  const pid = id !== undefined ? id : S.project?.id || null, key = chat !== undefined ? chat : panelKey();
  if (key === panelKey()) bubble("you", label || prompt);
  setBusy(true);
  try { await api("/api/agent/run", { prompt, label: label || "", id: pid, chat: key, agent: current }); }
  catch (e) {
    setBusy(false);
    // still finishing the last one (a race at the very end): put it back first in line and try again
    if (/still working/i.test(e.message) && fromQueue) { queue.unshift({ prompt, label: label || "", id: pid, chat: key }); saveQueue(); paintQueue(); setTimeout(flush, 1200); return; }
    bubble("error", e.message);
  }
}

function onEvent(d, { replay = false } = {}) {
  if (!replay) { if (d.kind === "start") setBusy(true); if (d.kind === "done") { setBusy(false); setTimeout(flush, 0); } }
  // a request from the wizard for another reel shows in the wizard, not in this panel
  if (!replay && "chat" in d && (d.chat ?? null) !== panelKey()) return;
  if (d.kind === "you") return bubble("you", d.text);
  if (d.kind === "start") { if (!replay) { endWork(); bubble("start", d.text + "…"); } return; }
  if (d.kind === "text") {
    bubble("text", d.text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1"));   // plain text, no markdown marks
    const opts = choices(d.text);
    if (opts.length) {   // a question with options: one click answers it
      const row = el("div", { class: "ag-choices ag-keep" });
      for (const o of opts) row.append(el("button", { "data-agent-choice": "", text: `Choose ${o.n}`, title: o.line, onclick: () => send(choiceReply(o), { label: `Option ${o.n}` }) }));
      logEl().append(row); logEl().scrollTop = logEl().scrollHeight;
    }
    return;
  }
  if (d.kind === "step") { if (!replay) bubble("step", d.text); return; }
  if (d.kind === "warn") {
    // the same warning again (an agent retrying a blocked step): count it instead of repeating it
    const prev = [...logEl().querySelectorAll(".ag-warn")].pop();
    if (prev && prev.dataset.text === d.text) { prev.dataset.n = +(prev.dataset.n || 1) + 1; prev.textContent = `${d.text} (x${prev.dataset.n})`; return; }
    bubble("warn", d.text); const w = logEl().lastChild; w.classList.add("ag-keep"); w.dataset.text = d.text; return;
  }
  if (d.kind === "error") { bubble("error", d.text); logEl().lastChild.classList.add("ag-keep"); return; }
  if (d.kind === "done") {
    // what it made, under its answer (also after a refresh: the done event is saved with the chat)
    const strip = madeStrip(d.made); if (strip) { logEl().append(strip); logEl().scrollTop = logEl().scrollHeight; }
    if (replay) return;   // old runs: the answers are enough
    endWork();
    const bits = [d.stopped ? "Stopped" : d.ok ? "✓ Done" : "It did not finish"];
    if (d.seconds != null) bits.push(d.seconds >= 90 ? `${Math.round(d.seconds / 60)} min` : `${d.seconds}s`);
    // what it used: tokens read (most of them re-read from its memory, which is cheaper) and written
    const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
    if (d.usage && (d.usage.read || d.usage.written)) bits.push(`${k(d.usage.read)} tokens read${d.usage.cached ? ` (${k(d.usage.cached)} from memory)` : ""} · ${k(d.usage.written)} written`);
    if (d.agent === "claude" && d.plan) bits.push("on your Claude plan");
    else if (d.agent === "claude" && d.cost != null) bits.push(`$${d.cost.toFixed(2)} on your API key`);
    bubble("done", bits.join(" · "));
    if (!d.stopped && d.ok) bus.emit("notes-remote", { id: S.project?.id });
  }
}

/* for the new-reel wizard: send a request through whichever agent is picked. Returns how it went
   out: "run" (ravyn runs it, events follow), "jump" (copied, editor brought forward) or "paste". */
export async function askAgent(prompt, label, { id, chat } = {}) {
  const a = agents[current];
  if (busy) throw new Error("your agent is still working on the last request");
  await send(prompt, { label, id, chat });
  return current === "paste" ? { mode: "paste" } : a?.jump ? { mode: "jump", app: a.jump } : { mode: "run", name: a?.name };
}
export const agentBusy = () => busy;

/* ---------------------------------------------------------------- setup check */
// "Install Whisper for me": runs in ravyn's server (lib/whisper-install.mjs); this shows its progress
function whisperButton() {
  const wrap = el("div", { class: "setup-install" });
  const btn = el("button", { class: "primary setup-login", text: "Install Whisper for me" });
  const note = el("div", { class: "dim setup-progress" });
  const paint = (s) => {
    if (s.running) {
      const min = Math.floor((Date.now() - s.started) / 60000);
      btn.disabled = true; btn.textContent = "Installing Whisper…";
      note.textContent = `${s.step[0].toUpperCase() + s.step.slice(1)}. ${min ? `${min} min so far. ` : ""}You can leave this open.` + (s.line ? `
${s.line}` : "");
    } else if (s.ok) { btn.textContent = "Whisper is installed ✓"; note.textContent = ""; showSetup({ fresh: true }); }
    else if (s.error) {
      btn.disabled = false; btn.textContent = "Try again"; note.textContent = `It didn't work: ${s.error}.`;
      // the log lives in a hidden folder (.ravyn), so show it right here, ready to copy and send
      if (s.log) { wrap.querySelector(".setup-log")?.remove(); wrap.append(el("details", { class: "setup-log" }, el("summary", { text: "Show what happened (copy this if you ask for help)" }), el("pre", { text: s.log }))); }
    }
  };
  const poll = async () => {
    let s; try { s = await api("/api/setup/whisper"); } catch { return setTimeout(poll, 3000); }
    paint(s); if (s.running && wrap.isConnected) setTimeout(poll, 2000);
  };
  btn.onclick = async () => { btn.disabled = true; paint(await api("/api/setup/whisper", {}).catch((e) => ({ error: e.message }))); setTimeout(poll, 1500); };
  wrap.append(btn, note);
  api("/api/setup/whisper").then((s) => { if (s.running) { paint(s); setTimeout(poll, 2000); } }).catch(() => {});   // already installing: show it
  return wrap;
}
async function showSetup({ fresh = false, onlyIfBroken = false } = {}) {
  const dlg = $("#dlgSetup"); const list = $("#setupList");
  if (!onlyIfBroken) { list.textContent = "Checking…"; dlg.showModal(); }
  let r; try { r = await api(`/api/setup${fresh ? "?fresh=1" : ""}`); } catch (e) { list.textContent = e.message; return; }
  if (onlyIfBroken && r.ready) return;
  if (!dlg.open) dlg.showModal();
  list.textContent = "";
  for (const row of r.rows) {
    list.append(el("div", { class: `setup-row ${row.ok ? "ok" : row.optional ? "maybe" : "bad"}` },
      el("b", { class: "tick", text: row.ok ? "✓" : row.optional ? "?" : "✕" }),
      el("div", {}, el("div", { class: "lbl", text: row.label }), el("div", { class: "dim", text: row.ok ? `${row.detail} · ${row.why}` : row.login ? `${row.detail}. ${row.fix}.`
          : row.install ? `${row.why}. ${/^(not installed|not found)/.test(row.detail) ? "Not installed yet" : row.detail[0].toUpperCase() + row.detail.slice(1)}.`
          : `${row.why}. Fix: ${isMac ? "docs/SETUP-MAC.md" : "docs/SETUP.md"}, ${row.fix}` + (row.optional ? " (optional, the render can download its own browser)" : "") }),
        // not logged in: one click opens the agent's own sign-in in a terminal window
        row.login ? el("button", { class: "primary setup-login", text: `Log in to ${row.login.name}`, onclick: async (e) => {
          const r = await api("/api/agent/login", { agent: row.login.id }).catch((er) => ({ ok: false, error: er.message }));
          e.target.textContent = r.ok ? "Sign in in the window that opened, then press Check again" : `Could not open it: ${r.error}`;
          e.target.disabled = true;
        } }) : null,
        // Whisper missing: ravyn installs it itself (no terminal), with live progress
        row.install === "whisper" ? whisperButton() : null)));
  }
  $("#setupTitle").textContent = r.ready ? "You're all set" : "A few things to install first";
}

export function initAgent(actions) {
  const pane = $("#agentPresets");
  for (const p of PRESETS) pane.append(el("button", { "data-agent-preset": p.id, title: p.sub, onclick: () => send(p.prompt(), { label: p.label }) }, el("b", { text: p.chip || p.label }), el("span", { text: p.sub })));
  const input = $("#agentInput");
  $("#agentSend").onclick = () => { const t = input.value; input.value = ""; const full = withAt(t); send(full, full === t ? {} : { label: t }); };
  $("#agentNow").onclick = () => { const t = input.value; input.value = ""; stopAndSend(withAt(t)); };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || !e.shiftKey)) { e.preventDefault(); $("#agentSend").click(); } });
  $("#agentStop").onclick = () => {
    // queued messages would go right after the stop: ask what you want
    if (queue.length && confirm(`Stop your agent.

You also have ${queue.length} queued message${queue.length > 1 ? "s" : ""}. Cancel ${queue.length > 1 ? "them" : "it"} too?

OK = cancel ${queue.length > 1 ? "them" : "it"}. Cancel = keep ${queue.length > 1 ? "them" : "it"}: ${queue.length > 1 ? "they go" : "it goes"} right after the stop.`)) { queue = []; saveQueue(); paintQueue(); }
    api("/api/agent/stop", {}).catch(() => {});
  };
  $("#agentNew").onclick = async () => {
    if (!S.project) { await api("/api/agent/forget", { id: null, agent: current }).catch(() => {}); logEl().textContent = ""; bubble("done", "New conversation. The agent starts fresh on the next request."); return; }
    let r; try { r = await api("/api/agent/chats", { id: S.project.id, action: "new" }); setChats(r); } catch (e) { return bus.emit("toast", { text: e.message, bad: true }); }
    if (r.reused) return bus.emit("toast", { text: "You're already in a new, empty chat. Type your first message." });
    await loadHistory();
    bubble("done", "New chat. Your other chats are kept: switch any time in the chat menu above.");
  };
  /* first launch, more than one agent found: ask once, remember the answer */
  function showPicker(found) {
    const dlg = $("#dlgPick"), list = $("#pickList"); list.textContent = "";
    $("#pickCount").textContent = `We found ${found.length} on this computer. You can switch any time under the chat box.`;
    let chosen = found.includes(current) ? current : found[0];
    const ok = $("#pickOk");
    const paint = () => { for (const r of list.querySelectorAll(".pick-row")) r.classList.toggle("on", r.dataset.id === chosen); ok.textContent = `Use ${agents[chosen].name}`; };
    // two kinds, clearly apart: agents that work INSIDE ravyn, and editor agents you paste into
    const inside = found.filter((id) => RUNS.includes(id)), editors = found.filter((id) => !RUNS.includes(id));
    const row = (id, kind) => el("div", { class: `pick-row ${kind}`, "data-id": id, onclick: () => { chosen = id; paint(); }, ondblclick: () => ok.click() },
      el("span", { class: "pick-radio" }),
      el("div", { class: "pick-main" }, el("b", { text: agents[id].name + (agents[id].experimental ? " (beta)" : "") })),
      kind === "inside" ? el("span", { class: "pick-badge in", text: "✓ Works inside ravyn" }) : el("span", { class: "pick-badge paste", text: "⧉ Copy and paste" }));
    if (inside.length) list.append(el("div", { class: "pick-group in" },
      el("div", { class: "pick-gh" }, el("b", { text: "Works inside ravyn" }), el("span", { class: "pick-rec", text: "Recommended" })),
      el("div", { class: "pick-gs", text: "Your agent does the work right here: you see every step, the reel updates by itself, nothing to copy." }),
      ...inside.map((id) => row(id, "inside"))));
    if (editors.length) list.append(el("div", { class: "pick-group paste" },
      el("div", { class: "pick-gh" }, el("b", { text: "Opens your editor" })),
      el("div", { class: "pick-gs", text: `These agents only take requests in their own chat: ravyn copies the request, you paste it there (${MOD}+V, Enter). Slower, and you can't watch it here.` }),
      ...editors.map((id) => row(id, "paste"))));
    ok.onclick = async () => { current = chosen; fillPick(); dlg.close(); await api("/api/agent/settings", { agent: current }).catch(() => {}); bubble("done", `ravyn will use ${agents[current].name}.`); };
    paint();
    if (!$("#dlgSetup").open) dlg.showModal(); else $("#dlgSetup").addEventListener("close", () => dlg.showModal(), { once: true });
  }
  const pick = $("#agentPick");
  const fillPick = () => {
    pick.textContent = "";
    // one list by name, grouped by where the work happens; agents that are not on this computer are left out
    for (const g of GROUPS) {
      const og = el("optgroup", { label: g.label });
      for (const id of g.ids) { const a = agents[id]; if (!a || !(a.installed || id === "custom" || id === "paste")) continue; og.append(el("option", { value: id, text: a.name + (a.experimental && id !== "custom" ? " (beta)" : "") })); }
      if (og.children.length) pick.append(og);
    }
    if (!pick.querySelector(`option[value="${current}"]`)) current = "paste";
    pick.value = current;
    $("#agentCustomRow").hidden = current !== "custom";
    $("#agentCustom").value = agents.custom?.command || "";
    const byPaste = current === "paste" || !!agents[current]?.jump;
    $("#agentSend").textContent = busy && !byPaste ? "Queue it" : byPaste ? "Copy" : "Send";
    $("#agentNew").hidden = byPaste;
  };
  pick.onchange = () => { current = pick.value; fillPick(); api("/api/agent/settings", { agent: current }).catch(() => {}); };
  $("#agentCustomSave").onclick = async () => {
    try { const r = await api("/api/agent/settings", { agent: "custom", custom: $("#agentCustom").value }); agents = r.agents; current = "custom"; fillPick();
      bubble(agents.custom.installed ? "done" : "warn", agents.custom.installed ? "Saved. Your agent runs with that command." : "Saved, but that command was not found on this computer.");
    } catch (e) { bubble("error", e.message); }
  };
  $("#setupAgain").onclick = () => showSetup({ fresh: true });
  $("#btnSetup").onclick = () => showSetup({ fresh: true });

  api("/api/agent").then((r) => {
    agents = r.agents; current = r.agent; setBusy(!!r.running);
    if (!r.running) setTimeout(flush, 1500);   // a message queued before a refresh, and the agent is free now
    const found = [...RUNS, ...EDITORS].filter((id) => agents[id]?.installed);
    // the saved agent is gone (or none was ever picked): the first one found, else copy and paste
    if (!agents[current]?.installed && !(current === "custom" && agents.custom?.command)) {
      const was = r.picked ? agents[current]?.name : null;
      current = found[0] || "paste";
      if (was) bubble("warn", `${was} is not on this computer any more, so ravyn switched to ${agents[current].name}.`);
      else if (current === "paste") bubble("warn", "No agent was found, so requests are copied for you to paste into your agent's chat.");
    }
    fillPick();
    if (!r.picked && found.length > 1) showPicker(found);
  }).catch(() => {});
  bus.on("agent-event", (d) => onEvent(d));
  /* the chat menu: every chat of this reel, switch, rename, delete, new */
  const bar = el("div", { id: "agentChats" });
  $("#agentLog").before(bar);
  const menu = el("div", { id: "agentChatMenu", class: "v3menu", hidden: true });
  document.body.append(menu);
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !e.target.closest("#agentChatMenu") && !e.target.closest("#agentChats")) menu.hidden = true; });
  const ago = (t) => { if (!t) return ""; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const chatAct = async (body) => { try { setChats(await api("/api/agent/chats", { id: S.project.id, ...body })); await loadHistory(); } catch (e) { bus.emit("toast", { text: e.message, bad: true }); } };
  function paintMenu() {
    menu.textContent = "";
    menu.append(el("button", { class: "mi strong", onclick: () => { menu.hidden = true; $("#agentNew").click(); } }, el("b", { text: "+ New chat" }), el("span", { text: "your other chats stay here" })));
    for (const c of [...chatsFor.chats].sort((a, b) => (b.last || b.created) - (a.last || a.created))) {
      const on = c.key === chatsFor.current;
      menu.append(el("div", { class: "ac-row" + (on ? " on" : "") },
        el("button", { class: "mi", onclick: () => { menu.hidden = true; if (!on) chatAct({ action: "select", key: c.key }); } },
          el("b", { text: c.name }), el("span", { text: `${c.count} message${c.count === 1 ? "" : "s"}${c.last ? " · " + ago(c.last) : ""}${on ? " · open" : ""}` })),
        el("button", { class: "quiet ac-k", title: "rename", text: "✎", onclick: () => { const n = prompt("Name this chat", c.name); if (n && n.trim()) chatAct({ action: "rename", key: c.key, name: n.trim() }); } }),
        chatsFor.chats.length > 1 ? el("button", { class: "quiet ac-k danger", title: "delete this chat", text: "✕", onclick: () => { if (confirm(`Delete the chat "${c.name}"?\n\nIts messages and the agent's memory of it are gone for good. Your reel is not touched.`)) chatAct({ action: "delete", key: c.key }); } }) : null));
    }
  }
  function paintChats() {
    bar.textContent = "";
    if (!S.project) return;
    const c = chatsFor.chats.find((x) => x.key === chatsFor.current) || { name: "Chat 1" };
    bar.append(el("button", { class: "ac-pick", title: "switch between this reel's chats", onclick: (e) => {
      // the top bar closes every open menu on any click: this click must not reach it, or it shuts the menu it just opened
      e.stopPropagation(); for (const m of document.querySelectorAll(".v3menu")) if (m !== menu) m.hidden = true;
      paintMenu(); const r = e.currentTarget.getBoundingClientRect(); menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 330, r.left))}px`; menu.style.top = `${r.bottom + 6}px`; menu.hidden = !menu.hidden; } },
      el("span", { class: "dim", text: "Chat" }), el("b", { text: c.name }), el("span", { class: "dim", text: chatsFor.chats.length > 1 ? `· ${chatsFor.chats.length} chats ▾` : "▾" })),
      el("button", { class: "quiet ac-new", title: "start a new chat (this one is kept)", text: "+ New", onclick: () => $("#agentNew").click() }));
  }
  function setChats(r) { chatsFor = { id: S.project?.id || null, current: r.current, chats: r.chats || [] }; paintChats(); bus.emit("agent-chat", chatsFor.current); }
  const loadChats = async () => {
    if (!S.project) { chatsFor = { id: null, current: null, chats: [] }; paintChats(); return; }
    const id = S.project.id;
    try { const r = await api(`/api/agent/chats?id=${encodeURIComponent(id)}`); if (S.project?.id === id) setChats(r); } catch {}
  };
  /* after a refresh, or when another reel opens: show that reel's saved chat */
  let shown;
  const loadHistory = async () => {
    const key = panelKey(); if (key === shown) return; shown = key;
    let h; try { h = await api(`/api/agent/history${key ? `?chat=${encodeURIComponent(key)}` : ""}`); } catch { return; }
    if (key !== panelKey()) return;
    logEl().textContent = "";
    for (const e of h.events) onEvent(e, { replay: true });
    paintQueue();
    setBusy(!!h.running);
  };
  let chatsLoadedFor = undefined;
  bus.on("project", async () => {
    $("#agentFor").textContent = S.project ? `working on ${S.project.id}` : "no project open"; setBusy(busy);
    if ((S.project?.id || null) !== chatsLoadedFor) { chatsLoadedFor = S.project?.id || null; await loadChats(); }
    loadHistory();
  });
  // names and counts change as you talk: refresh the menu when a job ends
  bus.on("agent-event", (d) => { if (d.kind === "done" && S.project) loadChats(); });
  setTimeout(async () => { await loadChats(); loadHistory(); }, 300);
  showSetup({ onlyIfBroken: true });

  /* one Agent box, two homes: the bottom of the Review side panel, or the drawer in Edit mode */
  /* sizes you chose: the side panel's width, the docked chat's height, the big agent window */
  const VK = "ravyn.agent.view";
  const view = (() => { try { return JSON.parse(localStorage.getItem(VK) || "{}"); } catch { return {}; } })();
  const saveView = () => { try { localStorage.setItem(VK, JSON.stringify(view)); } catch {} };
  const root = document.documentElement;
  if (view.sideW) root.style.setProperty("--rv-w", view.sideW + "px");
  if (view.logH) root.style.setProperty("--ag-log-h", view.logH + "px");
  // drag the side panel's left edge: wider or narrower
  const rz = $("#rvResizer");
  rz.onpointerdown = (e) => {
    rz.setPointerCapture(e.pointerId); rz.classList.add("on");
    rz.onpointermove = (ev) => { view.sideW = Math.round(Math.max(280, Math.min(Math.min(900, window.innerWidth - 420), window.innerWidth - ev.clientX))); root.style.setProperty("--rv-w", view.sideW + "px"); window.dispatchEvent(new Event("resize")); };
  };
  rz.onpointerup = () => { rz.onpointermove = null; rz.classList.remove("on"); saveView(); };
  // the docked chat: drag its corner taller (CSS resize), the height is kept
  const log = logEl();
  log.addEventListener("pointerup", () => { if (log.style.height && $("#agentBox").classList.contains("compact") && !view.pop) { view.logH = Math.round(log.getBoundingClientRect().height); root.style.setProperty("--ag-log-h", view.logH + "px"); log.style.height = ""; saveView(); } });
  // big window: the agent as a big floating window (drag its corner to resize), press again to dock it back
  $("#agentPop").onclick = () => { view.pop = !view.pop; saveView(); dock(); };
  const box0 = $("#agentBox");
  box0.addEventListener("pointerup", () => { if (!view.pop) return; const r = box0.getBoundingClientRect(); view.popW = Math.round(r.width); view.popH = Math.round(r.height); saveView(); });
  const dock = () => {
    const review = document.body.classList.contains("mode-review");
    const home = view.pop ? document.body : review ? $("#rvAgent") : $('#drawer .dpane[data-pane="agent"]');
    const box = $("#agentBox"); if (box.parentNode !== home) home.append(box);
    box.classList.toggle("compact", review && !view.pop);
    box.classList.toggle("pop", !!view.pop);
    box.style.width = view.pop && view.popW ? view.popW + "px" : ""; box.style.height = view.pop && view.popH ? view.popH + "px" : "";
    $("#agentPop").innerHTML = view.pop ? "&#10529;" : "&#10530;"; $("#agentPop").title = view.pop ? "Dock it back in the panel" : "Open the agent in a big window you can resize";
    log.scrollTop = log.scrollHeight;
  };
  new MutationObserver(dock).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  dock();
}
