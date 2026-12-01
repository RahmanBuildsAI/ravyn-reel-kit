// Board stills on the big screen (his ask 12-01): the big picture can show the still board, one
// still per scene, instead of the animated edit, and you pin notes on it the same way (N). The
// switch sits on the picture: Board stills | Animated. Everything else (timeline, notes, the
// agent) stays the same, so a note on a still is a normal note at that scene's time.
import { S, bus } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { review } from "/ui/review.js";

let shown = -1;
const hasBoard = () => !!(S.project && S.sceneThumbs?.length && S.thumbSource === "board");

function paint() {
  const img = $("#boardStill"), sw = $("#viewSwitch"); if (!img || !sw) return;
  const can = hasBoard() && S.mode === "review";
  sw.hidden = !can;
  if (!can && S.view === "board") S.view = "animated";
  for (const b of sw.querySelectorAll("button")) b.classList.toggle("on", b.dataset.view === (S.view || "animated"));
  document.body.classList.toggle("view-board", S.view === "board");
  if (S.view !== "board") { img.hidden = true; shown = -1; return; }
  const s = review.sceneAt?.(); const th = s && S.sceneThumbs[s.n - 1];
  img.hidden = !th;
  if (th && shown !== s.n) { shown = s.n; img.src = th.url; img.alt = `board still, scene ${s.n}`; }
}

export function setView(v) { S.view = v === "board" && hasBoard() ? "board" : "animated"; shown = -1; paint(); }

export function initBoardView() {
  S.view = "animated";
  const sw = el("div", { id: "viewSwitch", hidden: true, title: "what the big picture shows" },
    el("button", { "data-view": "board", text: "Board stills", title: "one still per scene, from the board: pin notes on it (N)", onclick: () => setView("board") }),
    el("button", { "data-view": "animated", text: "Animated", title: "the reel as it plays", onclick: () => setView("animated") }));
  $("#viewport").append(sw);
  bus.on("time", paint);
  bus.on("thumbs", () => { shown = -1; paint(); });
  bus.on("ui", paint);
  bus.on("project", (o) => { if (o?.reason === "load") S.view = "animated"; shown = -1; paint(); });
  bus.on("set-view", (v) => setView(v));
  paint();
}
