// The new-reel wizard: topic -> script -> record -> prepare -> style -> board -> build -> render.
// Every step is a button. Steps that need thinking go to your agent (whichever one you picked);
// the rest ravyn does itself. A step turns green when its file appears (lib/wizard.mjs), so it
// does not matter whether the wizard, the agent or you did it.
import { bus, api } from "/ui/state.js";
import { $, el, MOD } from "/ui/util.js";
import { footagePanel, dropZone, upload } from "/ui/footage.js";
import { askAgent, agentBusy, choices, choiceReply, currentChat } from "/ui/agent.js";

// what you see: five steps in a row across the top, the same names as the editor's steps bar.
// Each holds one or two of the steps above (Record also prepares the take; Board also picks the look).
const ALL_GROUPS = [
  { id: "footage", title: "Footage", steps: ["footage", "prepare"], src: "footage" },
  { id: "voice", title: "Voice", steps: ["footage", "prepare"], src: "voice" },
  { id: "words", title: "Script", steps: ["words", "pictures"], src: "voice" },
  { id: "script", title: "Script", steps: ["topic", "script"], src: "script" },
  { id: "script", title: "Script", steps: ["script", "prepare", "pictures"], src: "text" },
  { id: "record", title: "Record", steps: ["record", "prepare"], src: "script" },
  { id: "look", title: "Look", steps: ["style"] },
  { id: "board", title: "Board", steps: ["board"] },
  { id: "build", title: "Finish", steps: ["build"] },
  { id: "render", title: "Render", steps: ["render"] },
];
// a reel from clips has one Footage step; a scripted reel has Script and Record; a reel from your
// recording has Voice and Script; words on screen (no voice) has only Script
const groups = (s = st) => ALL_GROUPS.filter((g) => !g.src || g.src.split(" ").includes(["footage", "voice", "text"].includes(s?.source) ? s.source : "script"));
const groupOf = (id, s = st) => groups(s).find((g) => g.id === id || g.steps.includes(id))?.id || groups(s)[0].id;
const groupDone = (g) => g.steps.every((k) => st?.steps?.[k]);
let reel = null, st = null, view = null, home = null, poll = 0, feed = null, jobLine = "";
// the list format lets the wizard put a "Use this" button on each idea
const TOPIC_PROMPT = "Find me a topic for my next reel: run the topic radar, then give me your top 3 picks as a numbered list, one per line, in this exact form: 1. **<the topic in under 12 words>**: <why it works, one short sentence>";

const dlg = () => $("#dlgWizard"), body = () => $("#wzBody");
const btn = (text, onclick, cls = "") => el("button", { class: cls, text, onclick });
const p = (text, cls = "") => el("p", { class: cls, text });

/* the 3-second poll redraws only when the state really changed: a redraw rebuilds the screen,
   which would drop the cursor and jump the scroll for nothing */
let lastSig = "", seenFeed = 0;
async function refresh({ force = false } = {}) {
  if (!reel) { home = await api("/api/wizard"); st = null; }
  else {
    try { st = await api(`/api/wizard?reel=${reel}`); } catch { return; }
    if (!home?.styles) home = await api("/api/wizard");
    if (!view) view = st.current === "done" ? "render" : groupOf(st.current);
    view = groupOf(view);   // then the user's own clicks decide
  }
  await loadFeed();
  const sig = JSON.stringify([reel, view, st, home?.reels, jobLine]);
  if (!force && sig === lastSig) return;
  if (!force && boardPop) return;   // you're writing a note on a frame: redraw after you close it
  lastSig = sig; paint();
}

/* each reel keeps its own chat with the agent (saved by the server), filed under the reel's
   project, or under the reel number before the project exists; the start screen has its own */
const wizKey = () => (reel ? (st?.project ? currentChat(st.project) : `wizard-r${String(reel).padStart(2, "0")}`) : "wizard-home");
let feedKey;
async function loadFeed() {
  const key = wizKey(); if (key === feedKey) return; feedKey = key;
  let h; try { h = await api(`/api/agent/history?chat=${encodeURIComponent(key)}`); } catch { return; }
  if (key !== wizKey()) return;
  const ev = h.events, last = ev.map((e) => e.kind).lastIndexOf("you");
  if (last < 0) { feed = null; lastSig = ""; return; }
  const run = ev.slice(last + 1), lbl = String(ev[last].text || "").split(/\r?\n/)[0];
  feed = { label: lbl.length > 70 ? lbl.slice(0, 67) + "…" : lbl, step: "", texts: run.filter((e) => e.kind === "text").map((e) => e.text), note: "",
    error: (run.filter((e) => e.kind === "error").pop() || {}).text || "", done: run.some((e) => e.kind === "done") };
  seenFeed = feed.texts.length; lastSig = "";   // repaint with it, and do not jump the scroll for old text
}

/* send a step to the agent and say plainly what happens next. Everything the agent does and says
   shows here in the wizard (the feed), not only in the Agent panel behind it. */
async function agent(prompt, label) {
  feed = { label, step: "", texts: [], note: "", error: "", done: false };
  try {
    const r = await askAgent(prompt, label, { id: st?.project || null, chat: wizKey() });
    feed.note = r.mode === "run" ? "" : r.mode === "jump" ? `Copied. In ${r.app}, paste it into the agent's chat (${MOD}+V, Enter). This step turns green when the file appears.` : "Copied. Paste it into your agent's chat. This step turns green when the file appears.";
  } catch (e) { feed.error = e.message; }
  paint();
}

/* topic ideas come back as a list: each one gets a "Use this" button */
// only NUMBERED lines are picks ("1. **topic**: why"); side notes and source links come as bullets
const PICK_RE = /^\s*\d+[.)]\s+(.+)$/;
function picks(text) {
  const nums = String(text || "").split(/\r?\n/).map((l) => l.match(PICK_RE)?.[1]).filter(Boolean);
  const bold = nums.filter((l) => /\*\*.+?\*\*/.test(l));   // the asked-for format, when the agent used it
  return (bold.length >= 2 ? bold : nums).map((line) => {
    const bold = line.match(/\*\*(.+?)\*\*/);
    const topic = (bold ? bold[1] : line.split(/\s[:–-]\s|: /)[0]).replace(/[*_`]/g, "").trim();
    return { topic: topic.slice(0, 200), line: line.replace(/\*\*/g, "").trim() };
  }).filter((x) => x.topic.length > 3);
}

const plain = (t) => String(t).replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
/* your view choices (text size, font, box heights, expanded, agent box open), kept across redraws and visits */
const PREF_KEY = "ravyn.wizard.view";
const prefs = (() => { try { return { size: 15, font: "plain", expand: false, feedOpen: true, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") }; } catch { return { size: 15, font: "plain", expand: false, feedOpen: true }; } })();
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} };
const scriptCache = {};
/* a box you can drag taller or shorter (CSS resize); the height you leave it at is remembered */
function resizable(box, key) {
  if (prefs[key]) box.style.height = prefs[key] + "px";
  const save = () => { const h = Math.round(box.getBoundingClientRect().height); if (box.style.height && h !== prefs[key]) { prefs[key] = h; savePrefs(); } };
  box.addEventListener("pointerup", save); box.addEventListener("mouseup", save);
}

let feedOpts = {};
function liveBox(b, opts = {}) {
  feedOpts = opts; const { onPick } = opts;
  if (!feed && !jobLine) return;
  const box = el("div", { class: "wz-feed" + (prefs.feedOpen ? "" : " closed") + (prefs.feedOpen && prefs.feedBig ? " big" : "") });
  const working = agentBusy() || !!jobLine;
  box.append(el("div", { class: "wz-feed-top" },
    el("button", { class: "wz-feed-head", title: prefs.feedOpen ? "hide the details" : "show the details", onclick: () => { prefs.feedOpen = !prefs.feedOpen; savePrefs(); paintFeed(); } },
      el("span", { class: working ? "wz-spin" : "wz-ok" }),
      el("b", { text: jobLine ? jobLine : feed?.label ? `Your agent: ${feed.label}` : "Your agent" }),
      el("span", { class: "dim", text: working ? (feed?.step || "working…") : feed?.done ? "done" : "" }),
      el("span", { class: "wz-caret", text: prefs.feedOpen ? "▾" : "▸" })),
    prefs.feedOpen ? el("button", { class: "quiet wz-feed-big", title: prefs.feedBig ? "back to the normal size" : "make this box tall, to read it all", text: prefs.feedBig ? "Smaller" : "⤢ Read it big", onclick: () => { prefs.feedBig = !prefs.feedBig; savePrefs(); paintFeed(); if (prefs.feedBig) requestAnimationFrame(() => body().querySelector(".wz-feed")?.scrollIntoView({ block: "nearest", behavior: "smooth" })); } }) : null));
  if (!prefs.feedOpen) { b.append(box); return; }
  if (!prefs.feedBig) { box.style.height = (prefs.feedH || 280) + "px"; resizable(box, "feedH"); }
  const text = el("div", { class: "wz-feed-text" }); box.append(text);
  if (feed?.note) text.append(p(feed.note));
  for (const t of feed?.texts || []) {
    const list = onPick ? picks(t) : [];
    if (list.length >= 2) {
      const intro = t.split(/\r?\n/).filter((l) => l.trim() && !PICK_RE.test(l)).join("\n");
      if (intro) text.append(el("div", { class: "wz-said", text: plain(intro) }));
      for (const it of list) text.append(el("div", { class: "wz-pick" }, el("span", { text: it.line }), btn("Use this", () => onPick(it.topic), "primary")));
      continue;
    }
    // a question with numbered options ("What do you want to do? 1. ... 2. ..."): one click answers it
    const opts = choices(t);
    if (opts.length) {
      const optLine = /^\s*\d+[.)]\s/;
      const intro = t.split(/\r?\n/).filter((l) => !optLine.test(l)).join("\n").trim();
      if (intro) text.append(el("div", { class: "wz-said", text: plain(intro) }));
      for (const o of opts) text.append(el("div", { class: "wz-pick" }, el("span", { text: `${o.n}. ${o.line}` }),
        el("button", { class: "primary", text: "Choose", disabled: agentBusy(), onclick: () => agent(choiceReply(o), `Option ${o.n}`) })));
    } else text.append(el("div", { class: "wz-said", text: plain(t) }));
  }
  if (feed?.error) text.append(el("div", { class: "wz-err", text: feed.error }));
  b.append(box);
  // new lines scroll INSIDE the box (to the newest, unless you scrolled up to read): the window stays put
  const n = (feed?.texts?.length || 0) + (feed?.error ? 1 : 0);
  const keep = feedScroll;
  requestAnimationFrame(() => { text.scrollTop = n !== seenFeed || keep == null ? text.scrollHeight : keep; seenFeed = n; });
  text.addEventListener("scroll", () => { feedScroll = text.scrollHeight - text.scrollTop - text.clientHeight < 30 ? null : text.scrollTop; });
}
let feedScroll = null;
/* the agent's progress redraws ONLY its box; the rest of the window (scroll, an open note, what
   you're typing, the board) stays exactly as it is */
function paintFeed() {
  const b = body(); if (!b) return;
  const old = b.querySelector(".wz-feed");
  if (!old) { if (feed || jobLine) paint(); return; }
  const tmp = el("div"); liveBox(tmp, feedOpts);
  if (tmp.firstChild) old.replaceWith(tmp.firstChild); else old.remove();
}

function paintSteps() {
  const list = $("#wzSteps"); list.textContent = "";
  list.hidden = !st;
  if (!st) return;
  const cur = groupOf(st.current);
  for (const [i, g] of groups().entries()) {
    const done = groupDone(g);
    if (i) list.append(el("span", { class: "wz-link" + (done ? " done" : "") }));
    list.append(el("button", { class: `wz-step${done ? " done" : ""}${cur === g.id && !done ? " cur" : ""}${view === g.id ? " on" : ""}`, onclick: () => { view = g.id; paint(); } },
      el("span", { class: "wz-dot", text: done ? "✓" : String(i + 1) }), el("b", { text: g.title })));
  }
}

const drafts = {};   // what you typed, by field, so a redraw never wipes it
function paint() {
  paintSteps();
  const b = body();
  const scroll = b.scrollTop, focusKey = document.activeElement?.dataset?.key || null;
  const sel = focusKey ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
  b.textContent = ""; b.classList.remove("reading");
  queueMicrotask(() => {
    for (const f of b.querySelectorAll("[data-key]")) { if (drafts[f.dataset.key] != null) f.value = drafts[f.dataset.key]; f.addEventListener("input", () => (drafts[f.dataset.key] = f.value)); }
    b.scrollTop = scroll;
    const f = focusKey && b.querySelector(`[data-key="${focusKey}"]`); if (f) { f.focus(); try { f.setSelectionRange(...sel); } catch {} }
  });
  $("#wzTitle").textContent = st ? `Reel ${st.reel} · ${st.title || st.topic}` : "New reel";
  if (!st) return paintHome(b);
  const G = groups().find((x) => x.id === view);
  if (view === "footage") stepFootage(b);
  else if (view === "voice") stepVoice(b);
  else if (view === "words") stepWords(b);
  else if (view === "script" && st.source === "text") { stepScript(b); stepPictures(b); }
  else if (view === "look") stepLook(b);
  else if (view === "script") { if (!st.steps.script) stepTopic(b); stepScript(b); }
  else if (view === "record") { stepRecord(b); if (st.steps.record) stepPrepare(b); }
  else if (view === "board") stepBoard(b);
  else if (view === "build") stepBuild(b);
  else stepRender(b);
  liveBox(b);
  const GS = groups(), i = GS.indexOf(G);
  if (groupDone(G) && i < GS.length - 1) b.append(el("div", { class: "wz-next" }, btn(`Next: ${GS[i + 1].title} →`, () => { view = GS[i + 1].id; if (!agentBusy()) feed = null; paint(); }, "primary")));
}

/* ---------------------------------------------------------------- the steps */
/* the front door (the approved flow board): three ways in, "I have a script" first */
let door = null;   // null = the two doors, "voice", "nov" (no voiceover), "footage", "paste", "write"
const doorCard = (icon, title, sub, label, on, primary) => el("button", { class: "wz-door" + (primary ? " main" : ""), onclick: on },
  el("span", { class: "wz-door-ic", text: icon }), el("b", { text: title }), el("span", { class: "dim", text: sub }), el("span", { class: "wz-door-go", text: label }));
function paintHome(b) {
  if (door === "voice") return paintVoice(b);
  if (door === "nov") return paintNoVoice(b);
  if (door === "footage") return paintFootage(b);
  if (door === "paste") return paintPaste(b);
  if (door === "write") return paintWrite(b);
  b.append(el("h3", { text: "What do you have?" }), p("Pick one. ravyn does the rest.", "dim"));
  b.append(el("div", { class: "wz-doors two" },
    doorCard("🎙", "My voice is recorded", "A voiceover, a voice memo, or a video of you talking. ravyn writes down what you said and turns it into your script.", "Add my recording →", () => { door = "voice"; paint(); }, true),
    doorCard("🎬", "No voiceover", "Clips with no talking, a script you haven't recorded, or just an idea. Your agent takes it from there.", "Show me →", () => { door = "nov"; paint(); })));
  liveBox(b, { onPick: async (t) => { const s = await api("/api/wizard/start", { topic: t }); reel = s.reel; view = null; door = null; if (!agentBusy()) feed = null; await refresh(); } });
  carryOn(b);
}
/* "No voiceover": clips, a script, or just an idea */
function paintNoVoice(b) {
  b.append(el("div", { class: "row wz-row" }, btn("← Back", () => { door = null; paint(); }, "quiet"), el("h3", { text: "What do you have?", style: { margin: "0" } })), p("No voiceover is fine. Pick what you've got.", "dim"));
  b.append(el("div", { class: "wz-doors three" },
    doorCard("🎬", "I have clips", "B-roll, a montage, screen recordings, music. Your agent cuts it to the beat or the action.", "Add my clips →", () => { door = "footage"; paint(); }),
    doorCard("¶", "I have a script", "Written, not recorded. Paste it and choose how it sounds.", "Paste my script →", () => { door = "paste"; paint(); }, true),
    doorCard("◎", "Just an idea", "Tell your agent the idea in one line, or ask it to find a topic. It writes the script with you.", "Start with my agent →", () => { door = "write"; paint(); })));
}
/* "My voice is recorded": drop it in; the reel exists once the first file lands */
function paintVoice(b) {
  b.append(el("div", { class: "row wz-row" }, btn("← Back", () => { door = null; paint(); }, "quiet"), el("h3", { text: "Drop your recording in", style: { margin: "0" } })),
    p("mp3, wav, m4a, a voice memo, or a video of you talking. More than one is fine: they get joined in order.", "dim"));
  const wish = el("input", { type: "text", class: "ft-wish", "data-key": "voice-brief", placeholder: "Anything your agent should know? (optional) e.g. 45 seconds, punchy" });
  const zone = dropZone({ title: "Drop files here", sub: "or click to choose", onFiles: async (files, z) => {
    if (z.busy) return; z.busy = true;
    try {
      const s = await api("/api/wizard/voice", { brief: wish.value });
      const r = await upload(s.reel, files, z.progress, "voice");
      reel = s.reel; view = "voice"; door = null; drafts["voice-brief"] = ""; await refresh({ force: true });
      if (!r.added) z.busy = false;
    } catch (e) { z.busy = false; bus.emit("toast", { text: e.message, bad: true }); }
  } });
  b.append(zone, wish, p("Urdu, English or both: ravyn writes Urdu in Roman letters, like you'd type it.", "dim"));
}
function carryOn(b) {
  if (!home?.reels?.length) return;
  b.append(el("h4", { text: "Or carry on with one you started" }));
  for (const r of home.reels) b.append(el("button", { class: "wz-reel", onclick: async () => { reel = r.reel; view = null; door = null; await refresh(); } },
    el("b", { text: `Reel ${r.reel} · ${r.topic}` }), el("span", { class: "dim", text: r.current === "done" ? "finished" : `next: ${groups(r).find((g) => g.id === groupOf(r.current, r))?.title}` })));
}
/* "I have footage": one drop zone and one optional line. The reel exists once the first file lands */
function paintFootage(b) {
  b.append(el("div", { class: "row wz-row" }, btn("← Back", () => { door = "nov"; paint(); }, "quiet"), el("h3", { text: "Drop your footage in", style: { margin: "0" } })));
  const wish = el("input", { type: "text", class: "ft-wish", "data-key": "footage-brief", placeholder: "Anything your agent should know? (optional) e.g. 45 seconds, punchy" });
  const zone = dropZone({ title: "Drop files here", sub: "or click to choose. One clip or twenty; photos, logos and music too.", onFiles: async (files, z) => {
    if (z.busy) return; z.busy = true;
    try {
      const s = await api("/api/wizard/footage", { brief: wish.value });
      const r = await upload(s.reel, files, z.progress);
      if (!r.added) { z.busy = false; return; }
      reel = s.reel; view = "footage"; door = null; drafts["footage-brief"] = ""; await refresh({ force: true });
    } catch (e) { z.busy = false; bus.emit("toast", { text: e.message, bad: true }); }
  } });
  b.append(zone, wish, p("That's all. ravyn sorts it into folders and your agent works out the rest. You approve the board.", "dim"));
}
/* one panel per reel, kept across redraws, so nothing you are doing in it is lost */
const ftPanels = {};
function stepFootage(b) {
  const pn = (ftPanels[reel] ||= footagePanel({ reel, ask: (prompt, label) => agent(prompt, label), onChange: () => refresh() }));
  b.append(pn.el); pn.reload();
  const wish = el("input", { type: "text", class: "ft-wish", "data-key": `brief-ft-${reel}`, value: st.brief || "", placeholder: "Anything your agent should know? (optional) e.g. 45 seconds, punchy" });
  wish.addEventListener("change", () => api("/api/wizard/update", { reel, brief: wish.value }).catch(() => {}));
  if (!st.steps.board) b.append(wish);
  if (st.busy === "prepare" && !jobLine) jobLine = "Preparing your footage…";
  const prep = async (keep) => {
    jobLine = "Preparing your footage…"; paint();
    try { await api("/api/wizard/update", { reel, brief: wish.value }); await api("/api/wizard/prepare", { reel, keep }); jobLine = ""; await refresh({ force: true }); if (st.steps.prepare && !keep) { view = "look"; paint(); } }
    catch (e) { jobLine = ""; bus.emit("toast", { text: e.message, bad: true }); refresh({ force: true }); }
  };
  if (!st.footageCount) return b.append(p("Add your footage first.", "warn"));
  if (st.steps.board) return b.append(p("This reel has a board already. New files here are extra footage: tell your agent what to do with them.", "dim"));
  if (st.steps.prepare && st.rough) {
    const r = st.rough, cut = r.pauses + r.retakes.length;
    b.append(el("div", { class: "row wz-row" }, p(r.kept ? `Ready: ${r.after.toFixed(0)} s, nothing cut out.` : cut ? `Ready: ${r.before.toFixed(0)} s is now ${r.after.toFixed(0)} s. Cut ${[r.pauses ? `${r.pauses} pause${r.pauses === 1 ? "" : "s"}` : "", r.retakes.length ? `${r.retakes.length} line${r.retakes.length === 1 ? "" : "s"} you said again` : ""].filter(Boolean).join(" and ")}.` : `Ready: ${r.after.toFixed(0)} s.`, "ok"), el("span", { class: "spacer" }),
      btn(r.kept ? "Cut the pauses" : "Keep everything", () => prep(!r.kept), "quiet"), btn("Prepare again", () => prep(r.kept), "quiet")));
    if (r.retakes.length && !r.kept) b.append(p(`Cut: ${r.retakes.slice(0, 3).map((x) => `“${x.length > 60 ? x.slice(0, 57) + "…" : x}”`).join("  ")}`, "dim"));
    return;
  }
  if (st.steps.prepare) return b.append(p(`Ready: no talking, so your agent cuts it from the pictures and the music.`, "ok"));
  if (st.busy) return;
  const go = btn(st.listening ? "Listening to your clips…" : "Use this footage →", () => prep(false), "primary big"); go.disabled = !!st.listening;
  b.append(go);
}

/* ---- a reel from your recording: Voice (drop it, ravyn writes it down), then Script (tidy, fix, approve) */
const sec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
async function writeItDown(keep = false) {
  jobLine = "Writing down what you said…"; paint();
  try {
    await api("/api/wizard/prepare", { reel, keep }); jobLine = ""; words[reel] = null;
    await refresh({ force: true }); view = "words"; paint();
    if (!agentBusy() && st.prompts.tidy) agent(st.prompts.tidy, "Tidy my script");
  } catch (e) { jobLine = ""; bus.emit("toast", { text: e.message, bad: true }); refresh({ force: true }); }
}
function stepVoice(b) {
  if (st.busy === "prepare" && !jobLine) jobLine = "Writing down what you said…";
  b.append(el("h3", { text: st.steps.prepare ? "Your recording" : "Drop your recording in" }));
  const list = el("div", { class: "vc-files" }, ...(st.recordings || []).map((r) => el("div", { class: "vc-file" }, el("span", { text: r.kind === "audio" ? "🎤" : "🎙" }), el("span", { text: r.file }), r.duration ? el("span", { class: "dim", text: sec(r.duration) }) : null)));
  if (!st.steps.board) b.append(list, dropZone({ small: true, sub: st.recorded ? "Add another part (it goes after these)" : "Drop files here, or click to choose", onFiles: async (files, z) => { await upload(reel, files, z.progress, "voice"); refresh({ force: true }); } }));
  if (st.steps.board) return b.append(list, p("This reel has a board already.", "dim"));
  if (jobLine || st.busy) return b.append(el("div", { class: "note dim vc-note" }, "On your computer, free, no agent needed. About a minute for every 3 minutes of talking. Then your agent tidies it: punctuation, names it isn't sure of, and lines you said twice. It never changes your words."));
  if (!st.recorded) return b.append(p("Add your recording first.", "warn"));
  if (st.steps.prepare) return b.append(el("div", { class: "row wz-row" }, p("Written down.", "ok"), el("span", { class: "spacer" }), btn("Write it down again", () => { if (confirm("Write it down again from your recording? Your word fixes are lost.")) writeItDown(false); }, "quiet")));
  const go = btn(st.listening ? "Listening…" : "Write it down →", () => writeItDown(false), "primary big"); go.disabled = !!st.listening;
  b.append(el("div", { class: "row wz-row" }, p("Urdu, English or both: ravyn writes Urdu in Roman letters, like you'd type it.", "dim"), el("span", { class: "spacer" }), go));
}
/* "Here's your script": every word clickable; a fix changes the word, never its time */
const words = {};
function loadWords() {
  if (words[reel]?.sig === st.wordsSig || words[reel]?.loading) return;
  const r = reel; words[r] = { ...(words[r] || {}), loading: true };
  api(`/api/wizard/words?reel=${r}`).then((w) => { words[r] = { ...w, sig: st.wordsSig }; if (r === reel && view === "words") { lastSig = ""; paint(); } })
    .catch(() => { words[r] = { sig: st.wordsSig, error: true }; });
}
function stepWords(b) {
  if (!st.steps.prepare) return b.append(p("Add your recording and write it down first.", "warn"), btn("← Voice", () => { view = "voice"; paint(); }, "quiet"));
  loadWords();
  const W = words[reel];
  const ok = st.scriptOk;
  b.append(el("div", { class: "row wz-row" }, el("div", {}, el("h3", { text: "Here's your script", style: { margin: "0" } }), el("span", { class: "dim", text: "What you said, word for word. Click any word to fix it: the timing stays." })), el("span", { class: "spacer" }),
    ok ? el("span", { class: "ok", text: "✓ Approved" }) : btn("Looks right →", async () => {
      try { await api("/api/wizard/script-ok", { reel }); await refresh({ force: true }); if (st.steps.pictures) { view = "look"; paint(); } }
      catch (e) { bus.emit("toast", { text: e.message, bad: true }); }
    }, "primary big")));
  if (!W?.lines) return b.append(p(W?.error ? "Could not read the words." : "loading…", "dim"));
  const checks = new Map((W.check?.check || []).map((c) => [c.i, c.guesses]));
  if (checks.size) b.append(el("div", { class: "legend dim" }, el("span", { class: "w check", text: "dotted" }), document.createTextNode(" = a name your agent isn't sure of: click it")));
  const box = el("div", { class: "vc-script" });
  W.lines.forEach((l, n) => box.append(el("div", { class: "vc-ln" + (n === 0 ? " hook" : "") },
    el("span", { class: "vc-t", text: n === 0 ? "HOOK" : sec(l.t) }),
    el("span", { class: "vc-tx" }, ...l.words.flatMap((i, k) => [k ? document.createTextNode(" ") : null, el("span", { class: "w" + (checks.has(i) ? " check" : ""), text: W.words[i], onclick: (e) => fixWord(i, checks.get(i), e.currentTarget) })]).filter(Boolean)))));
  for (const c of W.cut || []) box.append(el("div", { class: "vc-ln cut" }, el("span", { class: "vc-t", text: "" }), el("span", { class: "vc-tx", text: c }), el("span", { class: "dim vc-tag", text: "said twice, cut" })));
  b.append(box);
  if (W.cut?.length) b.append(el("div", { class: "row wz-row" }, p(`${W.cut.length} line${W.cut.length > 1 ? "s" : ""} you said twice ${W.cut.length > 1 ? "are" : "is"} cut out.`, "dim"), btn("Keep everything", () => writeItDown(true), "quiet")));
  else if (W.kept) b.append(el("div", { class: "row wz-row" }, p("Nothing is cut out.", "dim"), btn("Cut the pauses and retakes", () => writeItDown(false), "quiet")));
  const busyNow = agentBusy();
  const note = W.check?.note || (busyNow ? "Tidying it… (spelling, punctuation, names to check). It never changes your words." : "");
  const n = W.words.length;
  b.append(el("div", { class: "note vc-note" }, el("b", { text: "Your agent: " }), el("span", { class: "dim", text: note || `${n} words, about ${sec(W.duration)}.` }),
    !W.check && !busyNow ? btn("Tidy it with my agent", () => agent(st.prompts.tidy, "Tidy my script"), "quiet") : null));
  const ask = el("input", { type: "text", "data-key": `words-ask-${reel}`, placeholder: "Want a change? e.g. cut the plane line, or spell Faisalabad like this" });
  const go = btn("Ask my agent", async () => { const t = ask.value.trim(); if (!t) return ask.focus(); const r = await api("/api/wizard/script-ask", { reel, ask: t }); drafts[`words-ask-${reel}`] = ""; agent(r.prompt, t); });
  go.disabled = busyNow; ask.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
  b.append(el("div", { class: "wz-ask" }, ask, go));
  if (ok) stepPictures(b);
}
function fixWord(i, guesses, anchor) {
  document.querySelector(".vc-pop")?.remove();
  const input = el("input", { type: "text", value: anchor.textContent });
  const save = async (text) => {
    text = String(text || "").trim(); if (!text) return input.focus();
    pop.remove();
    try { await api("/api/wizard/word", { reel, i, text }); words[reel] = null; await refresh({ force: true }); loadWords(); }
    catch (e) { bus.emit("toast", { text: e.message, bad: true }); }
  };
  const pop = el("div", { class: "vc-pop" }, el("b", { text: "Fix this word" }), input,
    guesses ? el("div", { class: "dim", style: { fontSize: "12px", marginTop: "8px" }, text: "Your agent's guesses:" }) : null,
    guesses ? el("div", { class: "vc-chips" }, ...guesses.map((g) => btn(g, () => save(g))), btn("It's right", () => save(anchor.textContent))) : null,
    el("div", { class: "row", style: { marginTop: "8px" } }, el("span", { class: "dim", style: { fontSize: "12px" }, text: "Captions update too" }), el("span", { class: "spacer" }), btn("Save", () => save(input.value), "primary")));
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(input.value); if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); pop.remove(); } });
  dlg().append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(innerWidth - 320, r.left)) + "px"; pop.style.top = (r.bottom + 8) + "px";
  input.focus(); input.select();
  setTimeout(() => document.addEventListener("pointerdown", function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener("pointerdown", off, true); } }, true), 0);
}
/* no face: who makes the pictures */
function stepPictures(b) {
  if (!st.faceless) return;
  const set = async (v) => { try { await api("/api/wizard/update", { reel, pictures: v }); await refresh({ force: true }); if (v === "agent") { view = "look"; paint(); } } catch (e) { bus.emit("toast", { text: e.message, bad: true }); } };
  b.append(el("h3", { text: "What goes on screen?", style: { marginTop: "22px" } }), p(st.source === "text" ? "No voice, so the pictures carry it. Pick how they happen." : "You sent your voice only. Pick how the pictures happen.", "dim"));
  b.append(el("div", { class: "wz-doors two" },
    doorCard("🎬", "I have footage", "Drop clips, photos, logos and screen recordings. Your agent puts each one on the right line.", "Add footage →", () => set("mine"), st.pictures === "mine"),
    doorCard("✦", "Let my agent make them", "A faceless reel: your agent finds real photos and logos and builds a scene for every line, in the look you pick next.", "Make them for me →", () => set("agent"), st.pictures === "agent")));
  if (st.pictures === "mine") {
    const pn = (ftPanels[reel] ||= footagePanel({ reel, ask: (prompt, label) => agent(prompt, label), onChange: () => refresh() }));
    b.append(pn.el); pn.reload();
  }
  b.append(p("You can do both: add what you have, your agent fills the rest.", "dim"));
}

/* the look: the same 3 moments of your own footage, in 3 looks, before any board */
let ownStyle = {};
function stepLook(b) {
  if (!st.steps.prepare) return b.append(p(st.source === "footage" ? "Use your footage first." : st.source === "voice" ? "Add your recording first." : "Prepare your take first.", "warn"));
  if (st.source === "voice" && !st.steps.words) return b.append(p("Check your script first.", "warn"), btn("← Script", () => { view = "words"; paint(); }, "quiet"));
  if (!st.steps.pictures) return b.append(p("Pick what goes on screen first.", "warn"), btn("← Script", () => { view = groupOf("pictures"); paint(); }, "quiet"));
  if (st.steps.board) return b.append(p("This reel's look is in its board. Make a new board to change it.", "dim"));
  if (ownStyle[reel]) {
    b.append(el("div", { class: "row wz-row" }, btn("← Back to the 3 looks", () => { ownStyle[reel] = false; paint(); }, "quiet")));
    stepStyle(b);
    const ok = (st.styleMode !== "describe" || st.styleBrief) && (st.styleMode !== "reference" || st.styleRef);
    const use = btn("Use this and go to the board →", async () => { try { if (st.styleMode === "look") await api("/api/wizard/update", { reel, styleMode: "pick" }); await api("/api/wizard/update", { reel, lookOk: true }); } catch (e) { return bus.emit("toast", { text: e.message, bad: true }); } view = "board"; refresh({ force: true }); }, "primary big");
    use.disabled = !ok; b.append(use); return;
  }
  const L = st.looks, busyNow = agentBusy();
  const skip = btn("Skip, I'll pick a style myself", () => { ownStyle[reel] = true; paint(); }, "quiet");
  if (!L) {
    const what = st.faceless ? "your script" : st.source === "footage" ? "your footage" : "your video";
    b.append(el("h3", { text: `See ${what} in 3 looks` }), p(`Your agent takes 3 moments of ${what} and makes each one in 3 different looks. You pick the one you like, then it builds the board in it.`));
    const go = btn("Show me 3 looks", () => agent(st.prompts.looks, "Show me 3 looks"), "primary big"); go.disabled = busyNow;
    return b.append(el("div", { class: "row wz-row" }, go, skip));
  }
  b.append(el("div", { class: "row wz-row" }, el("h3", { text: "Which look do you want?", style: { margin: "0" } }), el("span", { class: "spacer" }), skip));
  const choose = async (l) => { try { await api("/api/wizard/look", { reel, id: l.id }); view = "board"; await refresh({ force: true }); } catch (e) { bus.emit("toast", { text: e.message, bad: true }); } };
  const grid = el("div", { class: "lk-grid" });
  for (const l of L.looks) grid.append(el("div", { class: "lk" + (st.styleMode === "look" && st.look === l.id ? " on" : "") },
    el("b", { text: l.name }), el("span", { class: "dim", text: l.blurb }),
    el("button", { class: "lk-pics", title: "see it big", onclick: () => lookBig(l, L.lines, choose) }, ...l.frames.map((f) => el("img", { src: f, alt: "" }))),
    btn("Use this", () => choose(l), "primary")));
  const mix = el("input", { type: "text", "data-key": `mix-${reel}`, placeholder: `or mix them: ${L.looks[0].name}'s captions with ${(L.looks[1] || L.looks[0]).name}'s colours` });
  const makeMix = btn("Make that one", async () => { const t = mix.value.trim(); if (!t) return mix.focus(); const r = await api("/api/wizard/looks-mix", { reel, ask: t }); drafts[`mix-${reel}`] = ""; agent(r.prompt, t); });
  mix.addEventListener("keydown", (e) => { if (e.key === "Enter") makeMix.click(); });
  const more = btn("↻ Show me 3 more", () => agent(st.prompts.looksMore, "Show me 3 more looks"));
  more.disabled = makeMix.disabled = busyNow;
  b.append(grid, el("div", { class: "wz-ask" }, mix, makeMix, more));
}
function lookBig(l, lines, choose) {
  const d = el("dialog", { class: "lk-big" }, el("div", { class: "row" }, el("h3", { text: l.name }), el("span", { class: "dim", text: l.blurb }), el("span", { class: "spacer" }), btn("Close", () => d.close(), "quiet"), btn("Use this look →", () => { d.close(); choose(l); }, "primary")),
    el("div", { class: "lk-row" }, ...l.frames.map((f, i) => el("figure", {}, el("img", { src: f, alt: "" }), lines[i] ? el("figcaption", { class: "dim", text: lines[i] }) : null))));
  // Esc or a click outside closes it (ravyn's own Esc shortcut would swallow the key)
  d.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); d.close(); } });
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal();
}

/* "I have a script": paste, see the length, use it */
let sound = "record";
function paintPaste(b) {
  b.append(el("div", { class: "row wz-row" }, btn("← Back", () => { door = "nov"; paint(); }, "quiet"), el("h3", { text: "Paste your script", style: { margin: "0" } })));
  const ta = el("textarea", { class: "wz-paste", "data-key": "paste-script", placeholder: "Paste your whole script here, exactly as you'll say it." });
  const meta = el("span", { class: "dim" });
  const count = () => { const n = ta.value.trim().split(/\s+/).filter(Boolean).length; meta.textContent = n ? `${n} words · about ${Math.round((n / 170) * 60)} s at 170 words a minute (your real pace is measured after you record)` : ""; };
  ta.addEventListener("input", count); queueMicrotask(count);
  const use = btn(sound === "text" ? "Make it with words on screen →" : "Use this script →", async () => {
    try { const s = await api("/api/wizard/script", { text: ta.value, mode: sound }); reel = s.reel; view = sound === "text" ? "script" : "record"; door = null; drafts["paste-script"] = ""; await refresh({ force: true }); }
    catch (e) { bus.emit("toast", { text: e.message, bad: true }); }
  }, "primary big");
  const snd = (id, icon, title, sub) => el("button", { class: "wz-door snd" + (sound === id ? " main" : ""), onclick: () => { sound = id; paint(); } },
    el("span", { class: "wz-door-ic", text: icon }), el("b", { text: title }), el("span", { class: "dim", text: sub }));
  b.append(ta, el("div", { class: "row wz-row" }, meta),
    el("h4", { text: "How should it sound?" }),
    el("div", { class: "wz-doors two" },
      snd("record", "🎙", "I'll record it", "Film yourself saying it, on your phone. ravyn times every word and finds your cuts."),
      snd("text", "Aa", "No voice, words on screen", "Your lines appear on screen with music under them. Good for quotes, facts and silent scroll-stoppers.")),
    el("div", { class: "row wz-row" }, el("span", { class: "spacer" }), use),
    p("Your words are saved exactly as you pasted them. Your agent splits them into scenes at the board step; it never rewrites them unless you ask.", "dim"));
  setTimeout(() => ta.focus({ preventScroll: true }), 50);
}
/* "Help me write one": the idea in one line (the old start screen) */
function paintWrite(b) {
  b.append(el("div", { class: "row wz-row" }, btn("← Back", () => { door = "nov"; paint(); }, "quiet"), el("h3", { text: "What's your next reel about?", style: { margin: "0" } })));
  const input = el("input", { type: "text", placeholder: "e.g. the free app that edits my reels for me", class: "wz-big", "data-key": "home-topic" });
  const begin = async (t) => { t = String(t || "").trim(); if (!t) return input.focus(); const s = await api("/api/wizard/start", { topic: t }); reel = s.reel; view = null; door = null; if (!agentBusy()) feed = null; await refresh(); };
  const go = btn("Start", () => begin(input.value), "primary");
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
  b.append(el("div", { class: "row wz-row" }, input, go));
  b.append(el("div", { class: "row wz-row" }, btn("Not sure? Ask my agent for ideas", () => agent(TOPIC_PROMPT, "Find me a topic"), agentBusy() ? "" : "")),
    p("Your agent searches what's new in your niche (a few minutes). The ideas show up right here; pick one.", "dim"));
  liveBox(b, { onPick: begin });
  setTimeout(() => input.focus(), 50);
}

function stepTopic(b) {
  const input = el("input", { type: "text", value: st.topic, class: "wz-big", "data-key": `topic-${reel}` });
  b.append(p("What the reel is about, in one line. Your agent builds the script from it."), el("div", { class: "row wz-row" }, input,
    btn("Save", async () => { await api("/api/wizard/update", { reel, topic: input.value }); await refresh(); })));
  if (st.steps.script) b.append(p("The script is written, so the file names stay as they are.", "dim"));
}

/* the script as you will SAY it: only the spoken lines, in order, not the file with its notes.
   A written script keeps its lines in the "## Script" table (time | line | feeling | on screen);
   a pasted one is plain text under "## Script". Bold words are the ones lit on screen. */
function spokenLines(md) {
  const txt = String(md || "").replace(/\r\n/g, "\n");
  const m = txt.match(/^##\s*Script\s*\n([\s\S]*?)(?=\n##\s|\n?$(?![\s\S]))/m);
  const sec = (m ? m[1] : txt).trim();
  const rows = sec.split("\n").filter((l) => /^\s*\|/.test(l));
  if (rows.length >= 3) {
    const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const head = cells(rows[0]).map((h) => h.toLowerCase());
    const at = (k) => head.findIndex((h) => h.includes(k));
    const ti = at("time"), li = Math.max(0, at("line")), fi = at("emotion") >= 0 ? at("emotion") : at("feel");
    return rows.slice(1).filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).map(cells)
      .map((c) => ({ time: ti >= 0 ? c[ti] : "", line: c[li] || "", feel: fi >= 0 ? c[fi] : "" })).filter((r) => r.line);
  }
  return sec.split(/\n\s*\n|\n/).map((l) => l.replace(/^#+\s.*$/, "").trim()).filter(Boolean).map((line) => ({ time: "", line, feel: "" }));
}
/* "**word**" -> a lit word; everything else as plain text (never as HTML) */
function litLine(text) {
  const out = el("p", { class: "wz-ln" });
  for (const [i, part] of String(text).split(/\*\*(.+?)\*\*/g).entries()) out.append(i % 2 ? el("mark", { text: part }) : document.createTextNode(part.replace(/[*_`]/g, "")));
  return out;
}
function stepScript(b) {
  if (!st.steps.script) {
    b.append(p("Your agent runs the hook tournament, writes the beats and the captions, then saves the script."));
    b.append(btn("Write the script", () => agent(st.prompts.script, "Write the script"), "primary big"));
    return;
  }
  const raw = scriptCache[st.scriptUrl];
  const lines = raw == null ? [] : spokenLines(raw);
  const words = lines.reduce((n, r) => n + r.line.replace(/\*\*/g, "").split(/\s+/).filter(Boolean).length, 0);
  const tool = (text, title, fn, on) => el("button", { class: "quiet" + (on ? " on" : ""), text, title, onclick: () => { fn(); savePrefs(); paint(); } });
  b.append(el("div", { class: "wz-tools" },
    el("span", { class: "wz-meta", text: raw == null ? "loading…" : `${lines.length} lines · ${words} words · read it, then record it as written` }),
    el("span", { class: "spacer" }),
    tool("A−", "smaller text", () => (prefs.size = Math.max(12, prefs.size - 1))),
    tool("A+", "bigger text", () => (prefs.size = Math.min(28, prefs.size + 1))),
    tool(prefs.raw ? "Show the script" : "Full file", prefs.raw ? "back to the lines you say" : "the whole file: beats, hook options, post copy, sources", () => (prefs.raw = !prefs.raw), prefs.raw)));
  let box;
  if (prefs.raw) box = el("pre", { class: "wz-script mono", text: raw ?? "loading…" });
  else {
    box = el("div", { class: "wz-read" });
    for (const [i, r] of lines.entries()) box.append(el("div", { class: "wz-row-ln" + (i === 0 ? " hook" : "") },
      el("span", { class: "wz-t", text: i === 0 ? "HOOK" : r.time || String(i + 1) }),
      litLine(r.line),
      r.feel ? el("span", { class: "wz-feel", text: r.feel }) : el("span")));
  }
  box.style.fontSize = prefs.size + "px";
  b.append(box);
  if (raw == null) fetch(st.scriptUrl).then((r) => r.text()).then((t) => { scriptCache[st.scriptUrl] = t; lastSig = ""; paint(); }).catch(() => (box.textContent = "could not load the script"));
  const note = el("input", { type: "text", placeholder: "Want a change? e.g. make the hook shorter", "data-key": `script-${reel}` });
  const go = btn("Ask my agent", () => { if (note.value.trim()) agent(`Change the script scripts/${st.script}: ${note.value.trim()}. Keep the same file name.`, "Change the script"); }, "primary");
  note.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
  b.append(el("div", { class: "wz-ask" }, note, go));
}

function stepRecord(b) {
  b.append(p("Film yourself saying the script. Phone is fine: vertical, face in the top half, quiet room. Pauses and retakes are fine, ravyn finds your cuts."));
  const file = el("input", { type: "file", accept: ".mp4,.mov,.m4v,video/mp4,video/quicktime", hidden: true });
  const bar = el("div", { class: "wz-bar" }, el("i"));
  const drop = el("div", { class: "wz-drop" }, el("b", { text: st.take ? `Got it: ${st.take}` : "Drop your video here" }), el("span", { class: "dim", text: st.take ? "drop another to replace it" : "or click to choose it (.mp4, .mov)" }), bar);
  drop.onclick = () => file.click();
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); };
  file.onchange = () => file.files[0] && upload(file.files[0]);
  function upload(f) {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (!/^(mp4|mov|m4v)$/.test(ext)) return bus.emit("toast", { text: "Send an .mp4 or .mov video", bad: true });
    const x = new XMLHttpRequest(); x.open("POST", `/api/wizard/upload?reel=${reel}&ext=${ext}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) bar.firstChild.style.width = `${(100 * e.loaded / e.total).toFixed(1)}%`; drop.firstChild.textContent = `Uploading ${f.name}… ${Math.round(100 * e.loaded / e.total)}%`; };
    x.onload = () => { if (x.status !== 200) bus.emit("toast", { text: "Upload failed: " + x.responseText, bad: true }); refresh(); };
    x.onerror = () => bus.emit("toast", { text: "Upload failed", bad: true });
    x.send(f);
  }
  b.append(drop, file);
}

function stepPrepare(b) {
  b.append(el("h4", { text: "Then ravyn prepares it" }), p("ravyn turns your take into timed words (for captions and sync), finds your jump cuts and makes a clean copy. A few minutes, no agent needed."));
  if (!st.steps.record) return b.append(p("Record and add your video first.", "warn"));
  if (st.steps.prepare) return b.append(p(`Done. The project is ${st.project}.`, "ok"));
  if (st.busy === "prepare" && !jobLine) jobLine = "Preparing your take: still working on it…";
  if (st.busy) return b.append(p(st.busy === "prepare" ? "It is running now. Big videos take longer, mostly on the clean copy. You can close this window; it keeps going." : `ravyn is busy with "${st.busy}" right now. Try again when it finishes.`, "dim"));
  b.append(btn("Prepare my take", async () => {
    jobLine = "Preparing your take…"; paint();
    try { await api("/api/wizard/prepare", { reel }); jobLine = ""; }
    catch (e) { jobLine = ""; bus.emit("toast", { text: e.message, bad: true }); }
    refresh();
  }, "primary big"));
}

/* the look: your agent picks, your words, a reel you like, or one of the styles in styles/ */
function stepStyle(b) {
  const mode = st.styleMode || "pick";
  const set = async (patch) => { try { await api("/api/wizard/update", { reel, ...patch }); } catch (e) { bus.emit("toast", { text: e.message, bad: true }); } refresh({ force: true }); };
  b.append(el("h4", { text: "The look" }), p("Let your agent choose, describe your own, copy the feel of a reel you like, or pick one of ours. A new look is saved as a style, so you can use it again."));
  const card = (id, icon, title, sub) => el("button", { class: "wz-look" + (mode === id ? " on" : ""), onclick: () => set({ styleMode: id }) },
    el("i", { text: icon }), el("b", { text: title }), el("span", { text: sub }));
  b.append(el("div", { class: "wz-looks" },
    card("auto", "✦", "Let my agent pick", "it reads your script and watches your take, then picks the best fit (or makes a new one)"),
    card("describe", "✎", "Describe a look", "say it in your words: colours, feel, pace, what's on screen"),
    card("reference", "▶", "From a reel I like", "drop a video: your agent measures its style and makes it yours")));
  if (mode === "describe") {
    const ta = el("textarea", { class: "wz-notes wz-brief", rows: 3, "data-key": `brief-${reel}`, placeholder: 'e.g. "dark navy and neon green, comic-book panels, fast cuts on every sentence, big bold captions"', value: st.styleBrief || "" });
    b.append(ta, el("div", { class: "row wz-row" }, el("span", { class: "dim", text: st.styleBrief ? "Saved. Your agent builds this look when it makes the board." : "" }), el("span", { class: "spacer" }),
      btn(st.styleBrief ? "Save changes" : "Use this look", () => { if (ta.value.trim().length < 6) return bus.emit("toast", { text: "Describe the look in a few words first", bad: true }); set({ styleMode: "describe", styleBrief: ta.value.trim() }); }, "primary")));
  }
  if (mode === "reference") {
    const file = el("input", { type: "file", accept: ".mp4,.mov,.m4v,.webm,video/*", hidden: true });
    const bar = el("div", { class: "wz-bar" }, el("i"));
    const has = st.styleRef ? st.styleRef.split("/").pop() : null;
    const drop = el("div", { class: "wz-drop" }, el("b", { text: has ? "Got the reel you like" : "Drop the reel you like here" }),
      el("span", { class: "dim", text: has ? "drop another to replace it" : "or click to choose it (.mp4, .mov). It stays on your computer." }), bar);
    drop.onclick = () => file.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0]); };
    file.onchange = () => file.files[0] && upload(file.files[0]);
    function upload(f) {
      const ext = (f.name.split(".").pop() || "").toLowerCase();
      if (!/^(mp4|mov|m4v|webm)$/.test(ext)) return bus.emit("toast", { text: "Send an .mp4, .mov or .webm video", bad: true });
      const x = new XMLHttpRequest(); x.open("POST", `/api/wizard/upload-ref?reel=${reel}&ext=${ext}`);
      x.upload.onprogress = (e) => { if (e.lengthComputable) { bar.firstChild.style.width = `${(100 * e.loaded / e.total).toFixed(1)}%`; drop.firstChild.textContent = `Uploading ${f.name}… ${Math.round(100 * e.loaded / e.total)}%`; } };
      x.onload = () => { if (x.status !== 200) bus.emit("toast", { text: "Upload failed: " + x.responseText, bad: true }); refresh({ force: true }); };
      x.onerror = () => bus.emit("toast", { text: "Upload failed", bad: true });
      x.send(f);
    }
    b.append(drop, file, p("Your agent learns its timing, layout, colours and motion. It never copies their footage, music, logos or face.", "dim"));
  }
  b.append(el("h4", { class: "wz-ours", text: "Or pick one of ours" }));
  const grid = el("div", { class: "wz-styles" });
  for (const s of home?.styles || []) grid.append(el("button", { class: "rl-style" + (mode === "pick" && s.id === st.style ? " on" : ""), title: s.blurb, onclick: () => set({ style: s.id, styleMode: "pick" }) },
    s.preview ? el("img", { src: s.preview, alt: "" }) : el("div", { class: "rl-noimg" }), el("b", { text: s.name.charAt(0) + s.name.slice(1).toLowerCase() })));
  b.append(grid);
}

function stepBoard(b) {
  if (!st.steps.prepare) return b.append(p(st.source === "footage" ? "Use your footage first." : st.source === "voice" ? "Add your recording first." : "Prepare your take first.", "warn"));
  if (!st.steps.style) return b.append(p("Pick a look first.", "warn"), btn("Pick a look →", () => { view = "look"; paint(); }, "primary big"));
  b.append(p("Your agent builds the first cut, every scene and its move with no sound yet, and makes a still board: one frame per scene. A note on a still takes a minute; a note on a render takes an hour."));
  if (!st.steps.board) return b.append(btn("Make the board", () => agent(st.prompts.board, "Make the board"), "primary big"));
  // review the stills on the big screen too: same notes, pinned on the frame
  b.append(bigReview("Close this window and review the still board on the big screen: one still per scene, and you pin a note right on the frame (N). Switch to Animated there any time.", "board"));
  // the board, right here: every frame in order with its line; click a frame to leave a note on it
  const list = boardNotes[reel] || (boardNotes[reel] = []);
  const grid = el("div", { class: "wz-board" }, el("div", { class: "dim", text: "loading the board…" }));
  const bar = el("div", { class: "wz-board-bar" });
  b.append(grid, bar);
  // re-read the board when this step shows (a rebuilt board keeps its file name), at most every 5 s
  if (boardFrames && boardFrames.id === st.project) paintBoard(grid, list);
  if (!boardFrames || boardFrames.id !== st.project || Date.now() - boardFrames.at > 5000) {
    api(`/api/scene-thumbs?id=${encodeURIComponent(st.project)}`).then((r) => {
      const changed = !boardFrames || boardFrames.id !== st.project || boardFrames.v !== r.v;
      boardFrames = { id: st.project, v: r.v, scenes: r.scenes, k: changed ? Date.now() : boardFrames.k, at: Date.now() };
      if (changed && view === "board") { const g = body().querySelector(".wz-board"); if (g) paintBoard(g, list); else paint(); }
    }).catch(() => (grid.textContent = "Could not read the board."));
  }
  paintBoardBar(bar, list);
}
/* board notes stay on this computer until you send them (one list per reel) */
const BN_KEY = "ravyn.boardNotes";
const boardNotes = (() => { try { return JSON.parse(localStorage.getItem(BN_KEY) || "{}"); } catch { return {}; } })();
const saveBN = () => { try { localStorage.setItem(BN_KEY, JSON.stringify(boardNotes)); } catch {} };
let boardFrames = null, boardPop = null;
function paintBoard(grid, list) {
  grid.textContent = "";
  for (const s of boardFrames.scenes) {
    const mine = list.filter((x) => x.n === s.n);
    const fr = el("button", { class: "wz-frame" + (mine.length ? " has" : ""), title: "Leave a note on this frame", onclick: (e) => openFramePop(s, list, e.currentTarget) },
      el("img", { src: `${s.url}&r=${boardFrames.k}`, alt: `frame ${s.n}`, loading: "lazy" }),
      mine.length ? el("i", { class: "wz-pin", text: String(mine.length) }) : null,
      el("span", { class: "wz-fn", text: String(s.n).padStart(2, "0") }),
      el("span", { class: "wz-fl", text: s.line || "" }));
    grid.append(fr);
  }
}
function openFramePop(s, list, anchor) {
  if (agentBusy()) return bus.emit("toast", { text: "Your agent is making the board. Leave notes on the new board when it's ready." });
  boardPop?.remove();
  const add = (text) => { text = String(text || "").trim(); if (!text) return; list.push({ n: s.n, text }); saveBN(); boardPop?.remove(); boardPop = null; paint(); };
  const input = el("input", { type: "text", placeholder: "or type it: what should change in this frame?" });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") add(input.value); if (e.key === "Escape") { boardPop?.remove(); boardPop = null; } });
  const chips = ["Wrong picture for this line", "Text too small", "Show the real app here", "Move it earlier", "Too busy, simplify it", "Swap it for something warmer"];
  boardPop = el("div", { class: "wz-fpop" },
    el("div", { class: "row" }, el("b", { text: `Frame ${s.n} · what should change?` }), el("span", { class: "spacer" }), btn("✕", () => { boardPop.remove(); boardPop = null; }, "quiet")),
    s.line ? el("div", { class: "dim", text: `"${s.line}"` }) : null,
    el("div", { class: "wz-fchips" }, ...chips.map((c) => btn(c, () => add(c)))), input);
  const body = $("#wzBody"); body.append(boardPop);
  const br = body.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  boardPop.style.left = `${Math.max(12, Math.min(br.width - 352, ar.left - br.left + ar.width / 2 - 170))}px`;
  boardPop.style.top = `${ar.bottom - br.top + body.scrollTop + 6}px`;
  setTimeout(() => input.focus(), 30);
}
function paintBoardBar(bar, list) {
  bar.textContent = "";
  if (list.length) {
    const items = el("div", { class: "wz-bnotes" }, ...list.map((x, i) => el("span", { class: "wz-bnote" }, el("b", { text: `Frame ${x.n}` }), document.createTextNode(` ${x.text} `), btn("✕", () => { list.splice(i, 1); saveBN(); paint(); }, "quiet"))));
    bar.append(items);
  }
  bar.append(el("div", { class: "row wz-row" },
    el("span", { class: "dim", text: list.length ? `${list.length} note${list.length > 1 ? "s" : ""} on the board.` : "Click any frame to leave a note on it." }),
    el("span", { class: "spacer" }),
    btn("Make a new board", newBoard, "quiet"),
    list.length ? btn(`Fix my ${list.length} note${list.length > 1 ? "s" : ""} first`, async () => {
      const text = list.map((x) => `Frame ${x.n}: ${x.text}`).join("\n");
      const r = await api("/api/wizard/board-notes", { reel, notes: text });
      boardNotes[reel] = []; saveBN(); agent(r.prompt, `Board notes (${list.length})`);
    }) : null,
    btn("Board looks good · Finish it →", async () => { await api("/api/wizard/update", { reel, boardOk: true }); view = "build"; await refresh(); stepBuildGo(); }, list.length ? "" : "primary")));
}

/* a new board, with fresh ideas. An animated reel goes back to the board step first: the new board
   gets animated again (sounds included) when you approve it */
async function newBoard() {
  if (st.steps.build && !confirm("Make a new board?\n\nYour agent plans every scene again with fresh pictures and layouts (your words stay). The reel goes back to the board step: when you approve the new board, Finish builds it again, sounds included.\n\nYour current board is kept in boards/history, so you can compare.")) return;
  if (st.steps.build || st.boardOk) { try { await api("/api/wizard/update", { reel, built: false, boardOk: false }); await refresh({ force: true }); } catch (e) { return bus.emit("toast", { text: e.message, bad: true }); } }
  agent(st.prompts.boardNew, "Make a new board");
}
/* "Review on the big screen": closes this window, opens the reel in the editor with your notes */
function bigReview(text, view = "animated") {
  const go = () => {
    const id = st?.project; if (!id) return;
    dlg().close();
    bus.emit("open-project", { id });
    setTimeout(() => { bus.emit("set-mode", "review"); bus.emit("show-tab", "notes"); bus.emit("set-view", view); }, 400);
    setTimeout(() => bus.emit("set-view", view), 1800);   // once the board stills have loaded
  };
  return el("div", { class: "wz-bigreview" },
    el("i", { text: "▶" }),
    el("div", {}, el("b", { text: "Review on the big screen" }), el("span", { text })),
    btn("Review it →", go, "primary"));
}
function stepBuildGo() { agent(st.prompts.build, "Finish the reel"); }
function stepBuild(b) {
  if (!st.steps.board) return b.append(p("Make and approve the board first.", "warn"));
  if (st.steps.build) { b.append(p("Finished: sound, checks and a test are done. Watch it, leave notes on the frame, then render.", "ok"), bigReview("Play the animated reel, click any scene, and pin notes right on the frame (N). Switch to Board stills there to compare. Then Apply my notes in the Agent tab.", "animated")); return; }
  b.append(p("Your agent finishes the reel: the sound effects, the checks and a 3-second test of the hardest moment. It does not render the full reel."));
  b.append(el("div", { class: "row wz-row" }, btn("Finish the reel", stepBuildGo, "primary big"), btn("It's finished, carry on", async () => { await api("/api/wizard/update", { reel, built: true }); refresh(); }, "quiet")));
}

function stepRender(b) {
  if (!st.project) return b.append(p("Prepare your take first.", "warn"));
  b.append(p("Watch the reel in ravyn. Pin notes on the frame (N), then press Apply my notes in the Agent panel. Render when it feels right."));
  b.append(el("div", { class: "row wz-row" }, btn("Open it in ravyn", () => { bus.emit("open-project", { id: st.project }); dlg().close(); }, "primary"),
    btn("Render the full reel", async () => {
      jobLine = "Rendering… this takes a while. You can keep working."; paint();
      try { const r = await api("/api/render", { id: st.project }); if (!r.ok) throw new Error("the render stopped: open the Log"); }
      catch (e) { bus.emit("toast", { text: e.message, bad: true }); }
      jobLine = ""; refresh();
    })));
  if (st.renders.length) { b.append(el("h4", { text: "Your renders" })); for (const r of st.renders) b.append(el("a", { class: "wz-render", href: r, target: "_blank", text: r.split("/").pop() })); }
}

/* ---------------------------------------------------------------- open / close */
export function initWizard() {
  const open = async (at) => { reel = at?.reel || null; st = null; view = at?.view || null; door = null; await refresh({ force: true }); dlg().showModal(); clearInterval(poll); poll = setInterval(() => dlg().open ? refresh() : clearInterval(poll), 3000); };
  $("#btnWizard").onclick = () => open();
  $("#wzClose").onclick = () => dlg().close();
  $("#wzHome").onclick = async () => { reel = null; st = null; view = null; door = null; await refresh({ force: true }); };
  bus.on("open-wizard", open);
  bus.on("board-ready", (d) => { if (boardFrames && boardFrames.id === d.id) boardFrames = null; if (dlg().open && view === "board") refresh({ force: !boardPop }); });
  /* the prepare job reports each stage as it finishes ("[facecam-fix] done"): say what is happening now */
  const NEXT = { probe: [2, "Making a clean copy of your video (the longest part for a big file)"], "facecam-fix": [3, "Pulling out the sound"], audio: [4, "Turning your voice into timed words (Whisper)"], words: [5, "Finding your jump cuts"], cuts: [5, "Creating the project"] };
  bus.on("job-log", (d) => {
    if (d.job !== "prepare") return;
    const m = String(d.text || "").match(/^\[([\w-]+)\]/); if (!m) return;
    const FT = { join: "Joining your talking clips", listen: "Writing down every word (Whisper)", cut: "Cutting the pauses", probe: "Making a clean copy", audio: "Timing every word again", words: "Finding the cut points" };
    const VC = { join: "Joining your recording", listen: "Listening… English and Roman Urdu", cut: "Cutting long pauses", ready: "Done" };
    if (st?.source === "voice") { if (VC[m[1]]) { jobLine = `Writing down what you said: ${VC[m[1]]}…`; if (dlg().open) paintFeed(); } return; }
    if (st?.source === "footage") { if (FT[m[1]]) { jobLine = `Preparing your footage: ${FT[m[1]]}…`; if (dlg().open) paintFeed(); } return; }
    if (!NEXT[m[1]]) return;
    const [n, what] = NEXT[m[1]]; jobLine = `Preparing your take · step ${n} of 5: ${what}…`;
    if (dlg().open) paint();
  });
  bus.on("job-state", (d) => {
    if (d.job !== "prepare") return;
    if (d.state === "start") jobLine = st?.source === "voice" ? "Writing down what you said…" : st?.source === "footage" ? "Preparing your footage…" : "Preparing your take · step 1 of 5: checking your video…";
    else { jobLine = ""; if (d.state === "error") feed = { label: "Prepare", step: "", texts: [], note: "", error: d.error || "the prepare step stopped: open the Log", done: true }; }
    if (dlg().open) refresh({ force: true });
  });
  // the agent's progress shows in the wizard too; a finished build marks the step
  bus.on("agent-event", (d) => {
    if ("chat" in d && (d.chat ?? null) !== wizKey()) return;   // another reel's (or the panel's) conversation
    // fill the feed even while the wizard is closed, so reopening it shows where things are
    if (!feed) feed = { label: "", step: "", texts: [], note: "", error: "", done: false };
    if (d.kind === "start") { feed.done = false; feed.step = d.text; }
    if (d.kind === "step") feed.step = d.text;
    if (d.kind === "text") feed.texts.push(d.text);
    if (d.kind === "warn" || d.kind === "error") feed.error = d.text;
    if (d.kind === "done") {
      feed.done = true; feed.step = "";
      if (!d.ok) feed.error = d.stopped ? "Stopped." : feed.error || "Your agent did not finish: see the Agent panel.";
      else if (/^Skipped a step/.test(feed.error)) feed.error = "";
      if (d.ok && view === "build" && st && !st.steps.build && st.boardOk) api("/api/wizard/update", { reel, built: true }).then(refresh);
    }
    if (!dlg().open) return;
    paintFeed();
    // the agent may have made a new board: read it again now, not on the next redraw
    if (d.kind === "done") { boardFrames = null; if (reel) words[reel] = null; refresh({ force: view === "look" || view === "words" || (view === "board" && !boardPop) }); }
  });
}
