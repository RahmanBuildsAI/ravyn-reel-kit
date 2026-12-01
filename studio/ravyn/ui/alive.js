// The small things that move (board-ravyn-alive.png, look 4, picked 12-01): under the review
// timeline your real voice as bars that light up as they play, and the captions lighting word by
// word; the scene's name on the picture; the gem breathing and a working pill while your agent works.
import { S, M, bus } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { Audio } from "/ui/audio.js";
import { review } from "/ui/review.js";
import { agentBusy } from "/ui/agent.js";

const BAR = 3, GAP = 2;            // px per voice bar and the gap after it
let peaks = null, peaksFor = "", voice = null, lastWord = -2, lastScene = -1;

/* the voice: the facecam's sound, else the longest audio clip (the VO) */
function voiceClip(p) {
  const fc = M.facecamOf(p);
  if (fc?.src && !fc.muted) return fc;
  return (p.clips || []).filter((c) => c.type === "audio" && !c.muted).sort((a, b) => b.duration - a.duration)[0] || null;
}

function drawWave() {
  const base = $("#rsWave"), lit = $("#rsWaveLit"); if (!base || !lit) return;
  const W = base.parentElement.clientWidth, H = base.parentElement.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  for (const cv of [base, lit]) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px"; }
  if (!peaks || !voice || !S.project) { base.getContext("2d").clearRect(0, 0, base.width, base.height); lit.getContext("2d").clearRect(0, 0, lit.width, lit.height); return; }
  const D = M.projectDuration(S.project), n = Math.max(1, Math.floor(W / (BAR + GAP)));
  // the loudest bucket sets the scale, so a quiet take still fills the lane
  let top = 0; for (let i = 0; i < peaks.length; i++) if (peaks[i] > top) top = peaks[i];
  const level = [];
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * D, t1 = ((i + 1) / n) * D;
    const a = (t0 - voice.start + (voice.mediaStart || 0)) * Audio.PPS, b = (t1 - voice.start + (voice.mediaStart || 0)) * Audio.PPS;
    let m = 0;
    if (t1 > voice.start && t0 < voice.start + voice.duration) for (let k = Math.max(0, Math.floor(a)); k < Math.min(peaks.length, Math.ceil(b)); k++) if (peaks[k] > m) m = peaks[k];
    level.push(top ? m / top : 0);
  }
  const paint = (cv, fill) => {
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); g.fillStyle = fill;
    level.forEach((v, i) => { const h = Math.max(2, Math.round(Math.pow(v, 0.8) * (H - 2))); const x = i * (BAR + GAP), y = (H - h) / 2; g.beginPath(); g.roundRect ? g.roundRect(x, y, BAR, h, 1.5) : g.rect(x, y, BAR, h); g.fill(); });
  };
  paint(base, "rgba(201,184,255,.22)");
  const gr = lit.getContext("2d").createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#E4DAFF"); gr.addColorStop(1, "#7C5CFF");
  paint(lit, gr);
  paintTime();
}

async function loadVoice() {
  const p = S.project; voice = p ? voiceClip(p) : null;
  const key = voice ? Audio.url(voice.src) : "";
  if (key === peaksFor) return drawWave();
  peaksFor = key; peaks = null; drawWave();
  if (!voice) return;
  try { const pk = await Audio.peaks(voice.src); if (peaksFor === key) { peaks = pk; drawWave(); } } catch {}
}

/* the captions: about a dozen words around the playhead, the one being said lit */
function wordAt(t) {
  const w = S.project?.words || []; let lo = 0, hi = w.length - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (w[mid].start <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}
function paintCaps() {
  const box = $("#rsCaps"); if (!box) return;
  const w = S.project?.words || [], i = wordAt(S.t);
  if (i === lastWord) return; lastWord = i;
  box.textContent = "";
  if (!w.length) return;
  const from = Math.max(0, i - 5), to = Math.min(w.length, Math.max(i, 0) + 8);
  for (let k = from; k < to; k++) box.append(el("span", { class: k === i && S.t <= w[k].end + 0.25 ? "lit" : k < i ? "past" : "", text: w[k].text }));
}

function paintTime() {
  if (!S.project) return;
  const D = M.projectDuration(S.project);
  const clip = $("#rsWaveClip"); if (clip) clip.style.width = `${Math.min(100, (S.t / D) * 100)}%`;
  paintCaps();
  // the scene's name on the picture
  const s = review.sceneAt?.(), tag = $("#askTag");
  if (tag) { const n = s ? s.n : -1; if (n !== lastScene) { lastScene = n; tag.hidden = n < 0 || S.mode !== "review"; tag.textContent = ""; if (n > 0) tag.append(el("b", { text: `Scene ${n}` }), el("span", { text: "◆ Ask your agent" })); tag.classList.remove("swap"); void tag.offsetWidth; tag.classList.add("swap"); } }
}

/* your agent at work: the gem breathes and a pill in the top bar says what it is doing */
function paintBusy(text) {
  const on = agentBusy();
  document.body.classList.toggle("agent-busy", on);
  const pill = $("#agentPill"); if (!pill) return;
  pill.hidden = !on;
  if (text) pill.querySelector("span").textContent = text.length > 46 ? text.slice(0, 44) + "…" : text;
}

export function initAlive() {
  const wrap = $("#rsWrap");
  wrap.append(
    el("div", { id: "rsVoice", title: "your voice" }, el("canvas", { id: "rsWave" }), el("div", { id: "rsWaveClip" }, el("canvas", { id: "rsWaveLit" }))),
    el("div", { id: "rsCaps" }));
  $("#viewport").append(el("button", { id: "askTag", hidden: true, title: "ask your agent about this scene", onclick: () => lastScene > 0 && bus.emit("ask-scene", lastScene) }));
  const pill = el("button", { id: "agentPill", hidden: true, title: "your agent is working: open the Agent tab", onclick: () => { bus.emit("set-mode", "review"); bus.emit("show-tab", "agent"); } }, el("i"), el("span", { text: "Agent working" }));
  $("#stepsBar")?.after(pill);
  new ResizeObserver(() => drawWave()).observe($("#rsVoice"));
  bus.on("project", (o) => { if (!o || o.reason === "load" || o.reason === "media") { lastWord = -2; lastScene = -1; loadVoice(); } else paintTime(); });
  bus.on("time", paintTime);
  bus.on("ui", () => { lastScene = -1; paintTime(); drawWave(); });
  bus.on("agent-event", (d) => {
    if (d.kind === "start") paintBusy("Agent working");
    else if (d.kind === "step") paintBusy(d.text);
    else if (d.kind === "done") paintBusy();
  });
  setTimeout(() => { paintBusy(); loadVoice(); }, 400);
}
