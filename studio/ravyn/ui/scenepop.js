// The review timeline's pictures, and the agent pop-up ON a scene (the approved E4 idea): ask your
// agent about a scene right there, no need to say which one. A click on a scene only moves the
// playhead; the pop-up opens from the scene's own "◆ Ask" key or the scene tag on the picture.
import { S, bus, api, setTime } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { askAgent, agentBusy } from "/ui/agent.js";

const QUICK = [
  ["Redraw it", "Redraw this scene. Keep what it means, show it better."],
  ["Make it warmer", "Make this scene warmer: warmer light and colour, same content."],
  ["Make it shorter", "Make this scene shorter: trim its pause or slow parts, keep every word of the voice."],
  ["Change the text", "Change the text on screen in this scene so it reads better and matches the line."],
];
let pop = null, thumbsFor = null;

async function loadThumbs(force = false) {
  if (!S.project) { S.sceneThumbs = null; return; }
  if (!force && thumbsFor === S.project.id && S.sceneThumbs) return;
  thumbsFor = S.project.id;
  try { const r = await api(`/api/scene-thumbs?id=${encodeURIComponent(S.project.id)}`); const k = Date.now(); S.sceneThumbs = r.scenes.map((s) => ({ ...s, url: `${s.url}&r=${k}` })); S.thumbSource = r.source; }
  catch { S.sceneThumbs = null; }
  bus.emit("thumbs");
}

function close() { pop?.remove(); pop = null; }

function open(sc, x) {
  close();
  const strip = $("#reviewStrip");
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  const ask = (text, label) => {
    const prompt = `Scene ${sc.n} of this reel (${clock(sc.t)} to ${clock(sc.end)}${sc.line ? `, the line: "${sc.line}"` : ""}): ${text}\nChange only this scene. Then tell me in one line what you changed.`;
    close(); bus.emit("show-tab", "agent");
    askAgent(prompt, `Scene ${sc.n}: ${label}`).catch((e) => bus.emit("toast", { text: e.message, bad: true }));
  };
  const input = el("input", { type: "text", placeholder: `or type it: "more coins, slower drop"` });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && input.value.trim()) ask(input.value.trim(), input.value.trim().slice(0, 40)); if (e.key === "Escape") close(); });
  pop = el("div", { class: "scenepop" },
    el("div", { class: "sp-head" }, sc.url ? el("img", { src: sc.url, alt: "" }) : null,
      el("div", { style: { flex: "1", minWidth: "0" } }, el("b", { text: `Scene ${sc.n} · ask your agent` }), el("span", { class: "dim", text: sc.line ? `"${sc.line.slice(0, 70)}${sc.line.length > 70 ? "…" : ""}"` : clock(sc.t) })),
      el("button", { class: "sp-start", title: `Go to the start of scene ${sc.n} (${clock(sc.t)})`, text: "⏮ Start", onclick: () => { close(); setTime(sc.t + 0.001); } })),
    el("div", { class: "sp-qa" }, ...QUICK.map(([l, t]) => el("button", { text: l, disabled: agentBusy(), onclick: () => ask(t, l) }))),
    input,
    agentBusy() ? el("div", { class: "dim sp-busy", text: "Your agent is still on the last request. You can type now and send when it's done." }) : null);
  strip.append(pop);
  const sr = strip.getBoundingClientRect(), w = 340;
  pop.style.left = `${Math.max(8, Math.min(sr.width - w - 8, x - sr.left - w / 2))}px`;
  pop.style.setProperty("--arrow", `${Math.max(16, Math.min(w - 16, x - sr.left - (parseFloat(pop.style.left) || 0)))}px`);
  setTimeout(() => input.focus(), 30);
}

/* open the pop-up for scene n, over that scene on the strip (or at x) */
function openFor(n, x) {
  const b = document.querySelector(`#rsBar .rsScene[data-n="${n}"]`); if (!b) return;
  if (pop && pop.dataset.n === String(n)) return close();   // the same key again closes it
  const r = b.getBoundingClientRect(), th = S.sceneThumbs?.[n - 1] || {};
  open({ n, t: +b.dataset.t, end: +b.dataset.end, line: th.line || "", url: th.url }, x ?? r.left + r.width / 2);
  pop.dataset.n = String(n);
}

export function initScenePop() {
  const bar = $("#rsBar");
  let down = null, last = { n: 0, at: 0 };
  bar.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  bar.addEventListener("pointerup", (e) => {
    if (!down || Math.abs(e.clientX - down.x) > 4) { down = null; return; }
    down = null;
    const els = document.elementsFromPoint(e.clientX, e.clientY);
    const b = els.find((n) => n.classList?.contains("rsScene"));
    if (!b) return;
    const n = +b.dataset.n, t = +b.dataset.t, end = +b.dataset.end;
    // the scene's number badge, or a second click on the same scene (a double-click): go to its START.
    // (the strip's own pointerdown blocks the browser's dblclick event, so we count clicks here)
    const now = performance.now(), dbl = e.detail >= 2 || (last.n === n && now - last.at < 380);
    last = dbl ? { n: 0, at: 0 } : { n, at: now };
    // the scene's own Ask key: the agent pop-up for this scene
    if (els.some((x) => x.classList?.contains("rsAsk"))) return openFor(n, e.clientX);
    if (dbl || els.some((x) => x.tagName === "B" && x.parentElement === b)) { close(); setTime(t + 0.001); return; }
    // anywhere else: just the playhead, exactly where you clicked (the strip already put it there)
    close();
  });
  document.addEventListener("pointerdown", (e) => { if (pop && !e.target.closest(".scenepop") && !e.target.closest("#rsBar") && !e.target.closest("#askTag")) close(); });
  bus.on("ask-scene", (n) => openFor(n));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  bus.on("project", (o) => { if (!o || o.reason === "load" || o.reason === "media") loadThumbs(true); });
  bus.on("agent-event", (d) => { if (d.kind === "done") setTimeout(() => loadThumbs(true), 900); });
  bus.on("job-state", (d) => { if (d.job === "board" && d.state === "done") loadThumbs(true); });
  loadThumbs();
}
