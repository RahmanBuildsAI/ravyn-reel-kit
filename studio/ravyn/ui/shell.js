// The v3 shell (the approved E1 board): the reel's title, the steps bar
// (Script · Record · Board · Finish · Review · Render) with ONE "Next" key that always says the
// real next thing to do, a gear menu for everything technical, a simple Render dialog, and the
// Notes / Agent tabs on the right. The old buttons stay in the page (hidden) and the shell
// presses them, so every existing action keeps working.
import { S, bus, api, saveNow } from "/ui/state.js";
import { $, $$, el, macKeys } from "/ui/util.js";
import { notes } from "/ui/notes.js";
import { askAgent, agentBusy } from "/ui/agent.js";
import { checkNow } from "/ui/update.js";

const SCRIPTED = [{ id: "script", label: "Script", wiz: "script" }, { id: "record", label: "Record", wiz: "record" }];
const FOOTAGE = [{ id: "footage", label: "Footage", wiz: "footage" }];   // a reel that started from clips
const VOICE = [{ id: "voice", label: "Voice", wiz: "voice" }, { id: "words", label: "Script", wiz: "words" }];   // a reel from a recording
const TEXT = [{ id: "script", label: "Script", wiz: "script" }];   // words on screen, no voice
const REST = [
  { id: "look", label: "Look", wiz: "look" },
  { id: "board", label: "Board", wiz: "board" },
  { id: "animate", label: "Finish", wiz: "build" },
  { id: "review", label: "Review" },
  { id: "render", label: "Render" },
];
const steps = () => [...({ footage: FOOTAGE, voice: VOICE, text: TEXT }[wiz?.source] || SCRIPTED), ...REST];
let wiz = null;            // the wizard's view of this reel, when the reel was made in the wizard
let renders = [];

const reelNo = () => { const m = S.project?.id?.match(/^reel-(\d+)-/); return m ? +m[1] : null; };

/* what is done: from the wizard when it knows this reel, otherwise read from the project itself */
function stepState() {
  if (!S.project) return null;
  const s = wiz?.steps;
  const done = {
    footage: s ? s.footage && s.prepare : true,
    voice: s ? s.footage && s.prepare : true,
    words: s ? s.words && s.pictures : true,
    look: s ? s.style : true,
    script: s ? s.script && s.pictures !== false : true,
    record: s ? s.record : true,
    board: s ? s.board : true,
    animate: s ? s.build || (S.project.clips || []).length > 3 : (S.project.clips || []).length > 0,
    review: false,
    render: false,
  };
  // review is done when nothing is waiting (no open notes, no fixes to check); render after that
  const d = notes.doc?.() || { notes: [] };
  const waiting = (notes.fixesToCheck?.().length || 0) + (d.notes || []).filter((n) => n.status === "open").length;
  done.review = done.animate && !waiting && renders.length > 0;
  done.render = done.review && renders.length > 0;
  const current = steps().find((x) => !done[x.id])?.id || "done";
  return { done, current };
}

function paintSteps() {
  const bar = $("#stepsBar"); bar.textContent = "";
  const st = stepState();
  bar.hidden = !st;
  if (!st) return;
  for (const x of steps()) {
    const cls = st.done[x.id] ? "d" : x.id === st.current ? "c" : "";
    bar.append(el("button", { class: `stp ${cls}`, title: x.wiz ? `Open the ${x.label} step` : x.label, onclick: () => stepClick(x) }, el("i", { text: st.done[x.id] ? "✓" : "" }), document.createTextNode(x.label)));
  }
  const n = steps().findIndex((x) => x.id === st.current);
  bar.style.setProperty("--prog", `${((n < 0 ? 1 : (n + 0.5) / steps().length)) * 100}%`);
}

function stepClick(x) {
  if (x.wiz) return bus.emit("open-wizard", { reel: reelNo(), view: x.wiz });
  if (x.id === "render") return openRender();
  // review: just make sure the review panel is showing your notes
  bus.emit("set-mode", "review"); showTab("notes");
}

/* the one key that always says what to do next */
function next() {
  const st = stepState();
  if (!st) return { label: "+ New reel", run: () => bus.emit("open-wizard") };
  const d = notes.doc?.() || { notes: [] };
  const toCheck = notes.fixesToCheck?.().length || 0, open = (d.notes || []).filter((n) => n.status === "open").length;
  if (st.current !== "review" && st.current !== "render" && st.current !== "done") {
    const x = steps().find((s) => s.id === st.current);
    return { label: `Next: ${x.label} →`, run: () => stepClick(x) };
  }
  if (toCheck) return { label: `Check ${toCheck} fix${toCheck > 1 ? "es" : ""} →`, run: () => { bus.emit("set-mode", "review"); showTab("notes"); $("#rvCheckStart")?.click(); } };
  if (open) return { label: `Apply my ${open} note${open > 1 ? "s" : ""} →`, run: () => { showTab("agent"); askAgent("Apply my open review notes on this reel. Read them with the notes command, fix each one, mark each fixed note with note-fix, then tell me in one short line per note what you changed.", "Apply my notes").catch(() => {}); } };
  if (st.current === "done") return { label: "Render again →", run: openRender };
  return { label: "Render video →", run: openRender };
}
function paintNext() {
  const k = next(), b = $("#btnNext");
  b.textContent = k.label; b.onclick = k.run; b.disabled = agentBusy() && /Apply/.test(k.label);
}

async function refresh() {
  wiz = null; renders = [];
  const n = reelNo();
  if (n) { try { wiz = await api(`/api/wizard?reel=${n}`); } catch {} }
  if (S.project) { try { renders = (await api(`/api/renders?id=${encodeURIComponent(S.project.id)}`)).filter((r) => !/-test-/.test(r.file)); } catch {} }
  paintTitle(); paintSteps(); paintNext();
}

/* the title: your reel's name, click it to switch reels or start a new one */
function paintTitle() {
  const t = S.project ? (S.project.title || S.project.id).replace(/^Reel\s*\d+\s*·\s*/i, "") : "No reel open";
  $("#reelName").textContent = t;
  $("#reelNo").textContent = S.project?.reel ? `REEL ${S.project.reel} · SWITCH ▸` : "OPEN A REEL";
  const pic = $("#reelPic");
  pic.hidden = !S.project;
  if (S.project && pic.dataset.for !== S.project.id) { pic.dataset.for = S.project.id; pic.src = reelThumb(S.project.id); pic.onerror = () => (pic.hidden = true); }
}
/* a reel's first scene as its picture (from its board, else its layers) */
const reelThumb = (id) => `/api/scene-thumb?id=${encodeURIComponent(id)}&n=1`;
function reelMenu() {
  const m = $("#reelMenu"); m.textContent = "";
  m.append(el("button", { class: "mi strong rm-new", onclick: () => { closeMenus(); bus.emit("open-wizard"); } }, el("i", { text: "+" }), el("div", {}, el("b", { text: "New reel" }), el("span", { text: "from your footage, a script or an idea" }))));
  const opts = [...$$("#projectPick option")].filter((o) => o.value);
  m.append(el("div", { class: "mh", text: opts.length ? `Your reels · ${opts.length}` : "No reels yet" }));
  const grid = el("div", { class: "rm-grid" });
  for (const o of opts) {
    const num = (o.value.match(/^reel-(\d+)/) || [])[1], on = o.value === S.project?.id;
    const img = el("img", { src: reelThumb(o.value), alt: "", loading: "lazy" });
    img.onerror = () => img.replaceWith(el("span", { class: "rm-nopic", text: num ? String(+num) : "·" }));
    const name = (o.dataset.title || o.textContent).replace(/^Reel\s*\d+\s*·\s*/i, "").replace(/^reel-\d+-/, "").replace(/-/g, " ");
    grid.append(el("button", { class: "rm-reel" + (on ? " on" : ""), title: o.value, onclick: () => { closeMenus(); const p = $("#projectPick"); p.value = o.value; p.dispatchEvent(new Event("change")); } },
      img, el("div", {}, el("small", { text: num ? `REEL ${+num}${on ? " · OPEN NOW" : ""}` : "" }), el("b", { text: name }))));
  }
  m.append(grid);
}

/* the gear: everything technical, out of the way */
const GEAR = [
  ["Rules and styles", "what your agent follows", "#btnRules"],
  ["Setup check", "is everything installed", "#btnSetup"],
  null,
  ["Make the board", "one still per scene", "#btnBoard"],
  ["Check for problems", "the quality check", "#btnCheck"],
  ["Job log", "for when something breaks", "#btnLog"],
  null,
  ["Keyboard shortcuts and help", "", "#btnHelp"],
  ["Check for updates", "is there a newer ravyn", "update"],
  null,
  ["Quit ravyn", "stops ravyn on this computer (your work is saved)", "quit"],
];
function gearMenu() {
  const m = $("#gearMenu"); m.textContent = "";
  for (const g of GEAR) {
    if (!g) { m.append(el("hr")); continue; }
    m.append(el("button", { class: "mi", onclick: () => { closeMenus(); if (g[2] === "quit") return quit(); if (g[2] === "update") return checkNow(); $(g[2])?.click(); } }, el("b", { text: g[0] }), el("span", { text: g[1] })));
  }
}
async function quit() {
  if (agentBusy() && !confirm("Your agent is still working. Quit anyway? It stops mid-task.")) return;
  try { await saveNow?.(); } catch {}
  try { await api("/api/quit", {}); } catch {}
  document.body.innerHTML = '<div style="height:100vh;display:grid;place-items:center;color:#8a8699;font:15px Segoe UI,system-ui">ravyn has stopped. You can close this window.</div>';
  setTimeout(() => window.close(), 600);
}
function closeMenus() { for (const m of $$(".v3menu")) m.hidden = true; }

/* render: one question, test 3 seconds first or the whole video */
function openRender() {
  if (!S.project) return;
  $("#dlgRender").showModal();
}

/* Notes | Agent tabs in the review panel */
function showTab(t) {
  const side = $("#reviewSide");
  side.classList.toggle("tab-agent", t === "agent"); side.classList.toggle("tab-notes", t !== "agent");
  for (const b of $$(".rv-tabs button")) b.classList.toggle("on", b.dataset.tab === t);
  if (t === "agent") $("#rvTabAgent").classList.remove("news");
  try { localStorage.setItem("ravyn.v3tab", t); } catch {}
}
function paintTabBadge() {
  const toCheck = notes.fixesToCheck?.().length || 0, open = (notes.doc?.()?.notes || []).filter((n) => n.status === "open").length;
  const b = $("#rvTabNotesN"); b.textContent = toCheck + open || ""; b.hidden = !(toCheck + open);
}

export function initShell() {
  macKeys();   // a Mac reads Cmd+ in the help and on the keys
  document.body.classList.add("v3");
  $("#btnNewReel").onclick = () => { closeMenus(); bus.emit("open-wizard"); };
  $("#reelTitle").onclick = (e) => { e.stopPropagation(); const m = $("#reelMenu"); const was = m.hidden; closeMenus(); if (was) { reelMenu(); m.hidden = false; } };
  $("#btnGear").onclick = (e) => { e.stopPropagation(); const m = $("#gearMenu"); const was = m.hidden; closeMenus(); if (was) { gearMenu(); m.hidden = false; } };
  document.addEventListener("click", (e) => { if (!e.target.closest(".v3menu")) closeMenus(); });
  $("#rdGo").onclick = () => {
    const whole = $("#dlgRender").querySelector('input[name="rd"]:checked')?.value === "whole";
    $("#dlgRender").close(); $(whole ? "#btnRender" : "#btnTest")?.click();
    setTimeout(refresh, 1500);
  };
  $("#rdCancel").onclick = () => $("#dlgRender").close();
  for (const b of $$(".rv-tabs button")) b.onclick = () => showTab(b.dataset.tab);
  let saved = "notes"; try { saved = localStorage.getItem("ravyn.v3tab") || "notes"; } catch {}
  showTab(saved);
  bus.on("project", (e) => { if (!e || e.reason === "load") refresh(); else { paintTitle(); paintNext(); } });
  bus.on("notes", () => { paintSteps(); paintNext(); paintTabBadge(); });
  bus.on("agent-event", (d) => {
    if (d.kind === "start") $("#rvTabAgent").classList.add("busy");
    if (d.kind === "done") { $("#rvTabAgent").classList.remove("busy"); setTimeout(refresh, 800); }
    if (d.kind === "text" && !$("#reviewSide").classList.contains("tab-agent")) $("#rvTabAgent").classList.add("news");
    paintNext();
  });
  bus.on("job-state", (d) => { if (d.state !== "start") setTimeout(refresh, 600); });
  bus.on("show-tab", showTab);
  bus.on("set-mode", (m) => { const b = $(`#modeSwitch button[data-mode="${m}"]`); if (b && !b.classList.contains("on")) b.click(); });
  refresh();
}
