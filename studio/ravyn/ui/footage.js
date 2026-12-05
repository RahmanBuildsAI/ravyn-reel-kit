// The footage library: pictures in folders. Drop files in (they sort themselves), drag one onto a
// folder to move it, click one to play it, note it or ask your agent about it. The same panel is the
// Footage step of a reel that starts from clips, and the Footage key at the top of any reel.
import { S, bus, api } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { askAgent, agentBusy } from "/ui/agent.js";

const ICON = { "Talking clips": "🎙", Voiceover: "🎤", "B-roll": "🎬", "Screen recordings": "🖥", Photos: "🖼", Logos: "◆", Music: "♪", "Sound effects": "∿" };
const toast = (text, bad) => bus.emit("toast", { text, bad });
const time = (s) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const enc = encodeURIComponent;

/* ---- uploads: one at a time, so a slow disk never fights itself */
export async function upload(reel, files, onProgress = () => {}, as = "") {
  const bad = []; let done = 0; files = [...files];
  for (const f of files) {
    try {
      await new Promise((ok, no) => {
        const x = new XMLHttpRequest(); x.open("POST", `/api/footage/upload?reel=${reel}&name=${enc(f.name)}${as ? `&as=${enc(as)}` : ""}`);
        x.upload.onprogress = (e) => e.lengthComputable && onProgress({ name: f.name, n: done + 1, of: files.length, part: (done + e.loaded / e.total) / files.length });
        x.onload = () => { if (x.status === 200) return ok(); let m = "upload failed"; try { m = JSON.parse(x.responseText).error; } catch {} no(new Error(m)); };
        x.onerror = () => no(new Error(`${f.name}: the upload stopped`));
        x.send(f);
      });
    } catch (e) { bad.push(e.message); }
    done++; onProgress({ name: f.name, n: done, of: files.length, part: done / files.length });
  }
  bus.emit("footage", { reel });
  if (bad.length) toast(bad.slice(0, 3).join(" · "), true);
  return { added: files.length - bad.length, bad };
}
/* a drop zone that takes many files */
export function dropZone({ title, sub, small, onFiles }) {
  const file = el("input", { type: "file", multiple: true, hidden: true });
  const z = el("div", { class: "wz-drop ft-drop" + (small ? " small" : "") }, title ? el("b", { text: title }) : null, el("span", { class: "dim", text: sub }), el("div", { class: "wz-bar", hidden: true }, el("i")));
  z.onclick = () => file.click();
  file.onclick = (e) => e.stopPropagation();
  z.append(file);
  z.ondragover = (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); z.classList.add("over"); } };
  z.ondragleave = () => z.classList.remove("over");
  z.ondrop = (e) => { e.preventDefault(); z.classList.remove("over"); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files], z); };
  file.onchange = () => { const l = [...file.files]; file.value = ""; if (l.length) onFiles(l, z); };
  z.progress = (p) => { const b = z.querySelector(".wz-bar"); b.hidden = p.part >= 1; b.firstChild.style.width = `${(100 * p.part).toFixed(1)}%`; z.querySelector("span").textContent = p.part >= 1 ? sub : `Adding ${p.n} of ${p.of}: ${p.name}`; };
  return z;
}

/* ---- @ in a message points at a clip */
let atItems = [], atReel = null;
export async function loadAt(reel) { if (!reel) { atItems = []; atReel = null; return; } try { atItems = (await api(`/api/footage?reel=${reel}`)).items; atReel = reel; } catch { atItems = []; } }
export function withAt(text) {
  const hit = atItems.filter((i) => text.includes("@" + i.file));
  return hit.length ? `${text}\n\n(${hit.map((i) => `@${i.file} is studio/${i.src}${i.note ? `, my note on it: ${JSON.stringify(i.note)}` : ""}`).join("; ")}. My footage and notes are in footage.json in that folder.)` : text;
}
export function attachAt(input) {
  const box = el("div", { class: "ft-at", hidden: true }); input.parentElement.append(box);
  if (getComputedStyle(input.parentElement).position === "static") input.parentElement.style.position = "relative";
  const paint = () => {
    const m = input.value.slice(0, input.selectionStart ?? input.value.length).match(/(^|\s)@([^\s@]*)$/);
    box.textContent = ""; const hits = m ? atItems.filter((i) => i.file.toLowerCase().includes(m[2].toLowerCase())).slice(0, 6) : [];
    box.hidden = !hits.length;
    for (const i of hits) box.append(el("button", { type: "button", text: `${ICON[i.folder] || "▢"} ${i.file}`, onmousedown: (e) => { e.preventDefault(); put(i.file, m[2].length + 1); } }));
  };
  const put = (file, cut) => { const at = input.selectionStart; input.setRangeText(`@${file} `, at - cut, at, "end"); box.hidden = true; input.focus(); input.dispatchEvent(new Event("input")); };
  input.addEventListener("input", paint); input.addEventListener("click", paint); input.addEventListener("blur", () => setTimeout(() => (box.hidden = true), 150));
  // Enter or Tab takes the first clip instead of sending the message
  input.addEventListener("keydown", (e) => { if (!box.hidden && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); e.stopImmediatePropagation(); box.querySelector("button")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } else if (e.key === "Escape" && !box.hidden) { box.hidden = true; e.stopPropagation(); e.preventDefault(); } }, true);
}

/* ---- the panel */
const panels = new Set();
bus.on("footage", (d) => { for (const p of panels) if (p.el.isConnected && (!d?.reel || d.reel === p.reel)) p.reload(); if (d?.reel === atReel) loadAt(atReel); });

export function footagePanel({ reel, ask, onChange = () => {} }) {
  const root = el("div", { class: "ft" }); let data = null, folder = "All", shelf = "reel", sel = null, sig = "", drag = null;
  const me = { el: root, reel, reload };
  panels.add(me);
  const side = el("div", { class: "ft-side" }), main = el("div", { class: "ft-main" });
  const head = el("div", { class: "row ft-head" });
  root.append(head, el("div", { class: "ft-cols" }, side, main));
  const zone = dropZone({ small: true, sub: "Drop more here, or click", onFiles: async (l, z) => { await upload(reel, l, z.progress); shelf = "reel"; folder = "All"; reload(); } });
  const grid = el("div", { class: "ft-grid" }), detail = el("div", { class: "ft-detail", hidden: true });
  main.append(zone, detail, grid);

  async function reload() {
    try { data = await api(`/api/footage?reel=${reel}${shelf === "all" ? "&all=1" : ""}`); } catch (e) { grid.textContent = e.message; return; }
    const s = JSON.stringify([data, folder, shelf, sel]); if (s === sig) return; sig = s;
    // while you type a note the panel stays as it is
    if (detail.contains(document.activeElement) && document.activeElement.tagName === "INPUT") { paintSide(); paintGrid(); return; }
    paint(); onChange(data);
  }
  const key = (i) => `${i.reel}/${i.file}`;
  const mine = (i) => i.reel === reel;
  const change = async (what, body) => { try { await api(`/api/footage/${what}`, { reel, ...body }); } catch (e) { toast(e.message, true); } await reload(); loadAt(atReel); bus.emit("footage", { reel }); };
  function paint() { paintHead(); paintSide(); paintGrid(); paintDetail(); }
  function paintHead() {
    head.textContent = "";
    const tab = (id, t) => el("button", { class: shelf === id ? "on" : "quiet", text: t, onclick: () => { shelf = id; folder = "All"; sel = null; reload(); } });
    head.append(tab("reel", "This reel"), tab("all", "All my footage"), el("span", { class: "spacer" }), el("span", { class: "dim", text: data.items.some((i) => i.listening) ? "Listening for talking…" : "Drag a file onto a folder to move it" }));
    zone.hidden = shelf === "all";
  }
  function paintSide() {
    side.textContent = "";
    const count = (f) => data.items.filter((i) => f === "All" || i.folder === f).length;
    for (const f of ["All", ...data.folders]) {
      const b = el("button", { class: "ft-folder" + (f === folder ? " on" : "") + (f !== "All" && !count(f) ? " empty" : ""), onclick: () => { folder = f; sel = null; paint(); } },
        el("i", { text: f === "All" ? "▦" : ICON[f] || "▢" }), el("span", { text: f }), el("em", { text: count(f) || "" }));
      if (f !== "All") {
        b.ondragover = (e) => { if (drag) { e.preventDefault(); b.classList.add("over"); } };
        b.ondragleave = () => b.classList.remove("over");
        b.ondrop = (e) => { e.preventDefault(); b.classList.remove("over"); const d = drag; drag = null; if (!d) return; if (!mine(d)) return toast("Press Use here first, then move it"); if (d.folder !== f) change("edit", { file: d.file, folder: f }); };
      }
      side.append(b);
    }
    if (shelf === "reel") {
      const add = el("button", { class: "quiet ft-new", text: "+ New folder", onclick: () => {
        const inp = el("input", { type: "text", placeholder: "folder name", maxlength: 30 });
        inp.onkeydown = async (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); paintSide(); } if (e.key === "Enter" && inp.value.trim()) { const n = inp.value.trim(); await change("folder", { name: n }); } };
        inp.onblur = () => setTimeout(() => inp.isConnected && paintSide(), 120);
        add.replaceWith(inp); inp.focus();
      } });
      side.append(add);
    }
  }
  const pic = (i) => i.kind === "image" ? `/reels/${i.src.split("/").map(enc).join("/")}` : i.kind === "video" ? `/api/footage/thumb?reel=${i.reel}&file=${enc(i.file)}` : null;
  function paintGrid() {
    grid.textContent = "";
    const items = data.items.filter((i) => folder === "All" || i.folder === folder);
    if (!items.length) return grid.append(el("p", { class: "dim", text: folder === "All" ? (shelf === "all" ? "Clips from all your reels show up here." : "Nothing here yet. Drop your clips above.") : "Nothing in this folder. Drag a file onto it." }));
    for (const i of items) {
      const u = pic(i);
      const c = el("div", { class: "ft-item" + (sel === key(i) ? " on" : ""), draggable: "true", title: i.file, tabindex: 0, onclick: () => { sel = sel === key(i) ? null : key(i); paintGrid(); paintDetail(); } },
        el("div", { class: "ft-th" }, u ? el("img", { src: u, alt: "", loading: "lazy", draggable: "false" }) : el("b", { text: ICON[i.folder] || "♪" }), i.duration && i.kind !== "image" ? el("span", { text: time(i.duration) }) : null, i.listening ? el("u", { text: "listening…" }) : null),
        el("div", { class: "ft-name", text: i.file }), el("div", { class: "ft-sub" }, el("span", { text: shelf === "all" ? `${mine(i) ? "this reel" : i.reel === "library" ? "library" : `reel ${i.reel}`} · ${i.folder}` : i.folder }), i.note ? el("i", { title: i.note, text: "✎" }) : null));
      c.onkeydown = (e) => { if (e.key === "Enter") c.click(); };
      c.ondragstart = (e) => { drag = i; e.dataTransfer.setData("text/plain", i.file); e.dataTransfer.effectAllowed = "move"; };
      c.ondragend = () => (drag = null);
      grid.append(c);
    }
  }
  function paintDetail() {
    const i = data.items.find((x) => key(x) === sel); detail.textContent = ""; detail.hidden = !i; if (!i) return;
    const url = `/reels/${i.src.split("/").map(enc).join("/")}`;
    const view = i.kind === "video" ? el("video", { src: url, controls: true, preload: "metadata" }) : i.kind === "image" ? el("img", { src: url, alt: i.file }) : el("audio", { src: url, controls: true });
    const note = el("input", { type: "text", value: i.note, placeholder: "A note for your agent, e.g. use this when I say the name", disabled: !mine(i) });
    let saved = i.note; const keep = () => { if (note.value.trim() !== saved) { saved = note.value.trim(); change("edit", { file: i.file, note: saved }); } };
    note.onblur = keep; note.onkeydown = (e) => { if (e.key === "Enter") note.blur(); };
    const pick = el("select", { disabled: !mine(i), onchange: (e) => change("edit", { file: i.file, folder: e.target.value }) }, ...data.folders.map((f) => el("option", { value: f, text: f, selected: f === i.folder })));
    detail.append(el("div", { class: "ft-view" }, view), el("div", { class: "ft-info" },
      el("div", { class: "row" }, el("b", { text: i.file }), el("span", { class: "spacer" }), el("button", { class: "quiet", text: "✕", title: "close", onclick: () => { sel = null; paintGrid(); paintDetail(); } })),
      note,
      el("div", { class: "row" }, mine(i) ? el("button", { class: "primary", text: "◆ Ask about it", onclick: () => { askIn.value = `@${i.file} ${askIn.value.replace(/@\S+\s*/, "")}`; askIn.focus(); } }) : el("button", { class: "primary", text: "+ Use here", onclick: async () => { await change("use", { from: i.reel, file: i.file }); shelf = "reel"; sel = null; sig = ""; reload(); } }),
        pick, el("span", { class: "spacer" }), mine(i) ? el("button", { class: "quiet", title: "it stays in All my footage", text: "Take out of this reel", onclick: () => { sel = null; change("remove", { file: i.file }); } }) : null)));
  }
  // ask your agent, right here
  const askIn = el("input", { type: "text", placeholder: "Tell your agent about your footage. Type @ to point at a clip." });
  const go = el("button", { class: "primary", text: "Ask", onclick: () => { const t = askIn.value.trim(); if (!t) return askIn.focus(); if (agentBusy()) return toast("Your agent is still working. Try again when it's done."); askIn.value = ""; ask(`About my footage for reel ${reel}: ${withAt(t)}\nIf this is a wish for the edit, write it as a short note on the file(s) in studio/assets/r${String(reel).padStart(2, "0")}/media/footage.json ("note"), and change nothing else unless I asked for it. Answer in one or two short lines.`, t); } });
  askIn.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.defaultPrevented) go.click(); });
  const bar = el("div", { class: "wz-ask ft-ask" }, askIn, go); root.append(bar);
  attachAt(askIn); loadAt(reel); reload();
  return me;
}

/* the Footage key at the top of an open reel */
export function initFootage() {
  const d = $("#dlgFootage"), box = $("#ftBody"); let cur = null;
  const reelNo = () => { const m = S.project?.id?.match(/^reel-(\d+)-/); return m ? +m[1] : null; };
  $("#ftClose").onclick = () => d.close();
  $("#btnFootage").onclick = () => {
    const reel = reelNo(); if (!reel) return;
    if (!cur || cur.reel !== reel) { box.textContent = ""; cur = footagePanel({ reel, ask: async (prompt, label) => { d.close(); bus.emit("show-tab", "agent"); try { await askAgent(prompt, label); } catch (e) { toast(e.message, true); } } }); box.append(cur.el); }
    $("#ftTitle").textContent = `Footage · reel ${reel}`; d.showModal(); cur.reload();
  };
  const show = () => { $("#btnFootage").hidden = !reelNo(); loadAt(reelNo()); };
  bus.on("project", (e) => { if (!e || e.reason === "load") show(); }); show();
  attachAt($("#agentInput"));
}
