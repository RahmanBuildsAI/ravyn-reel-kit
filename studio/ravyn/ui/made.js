// "Made in this answer": everything your agent saved while it worked, shown under its answer so
// you can see it and use it, instead of a file path you have to go and find.
//   a new style   a card: its preview, Use it for this reel, Change something, Show bigger
//   pictures      right there, click for a big view
//   videos        play right there
//   a board       Open the board
//   a script      Open the script
//   anything else its name, Show in folder
import { S, bus, api } from "/ui/state.js";
import { el } from "/ui/util.js";

const url = (path) => `/kit/file?path=${encodeURIComponent(path)}&v=${Date.now() % 1e7}`;
const IMG = /\.(png|jpe?g|webp|gif|svg)$/i, VID = /\.(mp4|webm|mov)$/i;
const name = (p) => p.split("/").pop();

/* the big view: a picture or a video, Esc or a click closes it */
export function lightbox(src, kind = "img") {
  const d = el("dialog", { class: "mk-big", onclick: (e) => { if (e.target === d) d.close(); } },
    kind === "video" ? el("video", { src, controls: true, autoplay: true }) : el("img", { src, alt: "" }),
    el("button", { class: "quiet mk-close", text: "✕", onclick: () => d.close() }));
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
}

/* send a request through the agent box (it queues when the agent is busy) */
const ask = (text) => { const i = document.querySelector("#agentInput"); i.value = text; document.querySelector("#agentSend").click(); };
const typeIn = (text) => { const i = document.querySelector("#agentInput"); i.value = text; i.focus(); i.setSelectionRange(text.length, text.length); };

async function useStyle(style) {
  const reelNo = S.project?.reel;
  let w = null; if (reelNo) { try { w = await api(`/api/wizard?reel=${reelNo}`); } catch {} }
  if (w?.steps?.build && !confirm(`Use the ${style} style for this reel?\n\nYour agent rebuilds the board in it. The reel goes back to the board step: when you approve the new board, Finish builds it again, sounds included.`)) return;
  if (w) { try { await api("/api/wizard/update", { reel: reelNo, style, styleMode: "pick", ...(w.steps?.build || w.boardOk ? { built: false, boardOk: false } : {}) }); } catch {} }
  ask(`Use the ${style} style for this reel (styles/${style}/). Finish its STYLE.md and rules.json if they are not complete yet, then make the board in it: run the cut again with no sound effects yet (they come with Finish) and look at every frame. Do not render. Tell me in a few lines how it looks.`);
}

export function madeStrip(made) {
  const files = (made || []).filter((f) => f && f.path && !/(^|\/)(cut[\w-]*\.mjs|.*\.base\.json)$/.test(f.path));
  if (!files.length) return null;
  const styles = new Map(), images = [], videos = [], boards = [], scripts = [], other = [];
  for (const f of files) {
    const m = f.path.match(/^styles\/([\w-]+)\//);
    if (m) { const s = styles.get(m[1]) || { name: m[1], files: [] }; s.files.push(f); styles.set(m[1], s); continue; }
    if (/^studio\/boards\/BOARD-.+\.html$/.test(f.path) && !/-before\.html$/.test(f.path)) { boards.push(f); continue; }
    if (VID.test(f.path)) { videos.push(f); continue; }
    if (IMG.test(f.path)) { images.push(f); continue; }
    if (/^scripts\/.+\.md$/.test(f.path)) { scripts.push(f); continue; }
    other.push(f);
  }
  const box = el("div", { class: "mk" }, el("div", { class: "mk-h", text: "Made in this answer" }));
  for (const s of styles.values()) {
    const prev = s.files.find((f) => /preview\.(png|jpe?g|webp)$/i.test(f.path)) || s.files.find((f) => IMG.test(f.path));
    const src = prev ? url(prev.path) : null;
    box.append(el("div", { class: "mk-style" },
      src ? el("img", { src, alt: "", onclick: () => lightbox(src) }) : null,
      el("div", { class: "mk-sb" },
        el("small", { text: "A NEW STYLE" }), el("b", { text: s.name }),
        el("div", { class: "mk-keys" },
          el("button", { class: "primary", text: "Use it for this reel", disabled: !S.project, onclick: () => useStyle(s.name) }),
          el("button", { text: "Change something", onclick: () => typeIn(`Change the ${s.name} style: `) }),
          src ? el("button", { class: "quiet", text: "Show bigger", onclick: () => lightbox(src) }) : null))));
  }
  if (images.length) {
    const grid = el("div", { class: "mk-grid" });
    for (const f of images.slice(0, 8)) { const src = url(f.path); grid.append(el("button", { class: "mk-img", title: f.path, onclick: () => lightbox(src) }, el("img", { src, alt: "", loading: "lazy" }))); }
    if (images.length > 8) grid.append(el("span", { class: "mk-more", text: `+${images.length - 8} more` }));
    box.append(grid);
  }
  for (const f of videos.slice(0, 3)) box.append(el("video", { class: "mk-vid", src: url(f.path), controls: true, preload: "metadata", onclick: (e) => e.stopPropagation() }));
  for (const f of boards.slice(0, 1)) box.append(el("div", { class: "mk-row" }, el("span", { text: "▦ A new board" }), el("button", { class: "primary", text: "Open the board", onclick: () => bus.emit("open-wizard", { reel: S.project?.reel, view: "board" }) })));
  for (const f of scripts.slice(0, 2)) box.append(el("div", { class: "mk-row" }, el("span", { text: `¶ ${name(f.path)}` }), el("button", { text: "Open the script", onclick: () => bus.emit("open-wizard", { reel: S.project?.reel, view: "script" }) })));
  if (other.length) box.append(el("details", { class: "mk-other" }, el("summary", { text: `${other.length} other file${other.length > 1 ? "s" : ""}` }),
    ...other.slice(0, 12).map((f) => el("div", { class: "mk-row" }, el("span", { class: "dim", text: f.path }), el("button", { class: "quiet", text: "Show in folder", onclick: () => api("/api/open", { path: f.path.replace(/^studio\//, "").replace(/\/[^/]+$/, "") }).catch(() => {}) })))));
  return box;
}
