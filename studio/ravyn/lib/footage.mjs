// The footage library. A reel's files live in studio/assets/rNN/media/, with one small index next
// to them (footage.json): the folder each file is in, your note on it, and your own folders.
// "All my footage" is every reel's files plus assets/library/ (what you took out of a reel).
// Folders are labels in the index, not directories, so moving a file never breaks a reel that uses it.
// Nothing here ever deletes a file.
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, createWriteStream, renameSync, unlinkSync, linkSync, copyFileSync } from "node:fs";
import { join, extname, basename } from "node:path";
import { execFile } from "node:child_process";
import { REELS, CACHE, PROJECTS, kindOf, probe, pathToSrc } from "./node-ops.mjs";

export const FOLDERS = ["Talking clips", "Voiceover", "B-roll", "Screen recordings", "Photos", "Logos", "Music", "Sound effects"];
const EXTS = /\.(mp4|mov|m4v|webm|png|jpe?g|webp|gif|svg|mp3|wav|m4a|aac|ogg)$/i;
const pad2 = (n) => String(n).padStart(2, "0");
const okReel = (n) => Number.isInteger(n) && n >= 1 && n <= 999;
const okFile = (f) => typeof f === "string" && f.length < 200 && !/[\\/]/.test(f) && !f.startsWith(".") && EXTS.test(f);
export const mediaDir = (reel) => reel === "library" ? join(REELS, "assets", "library") : join(REELS, "assets", `r${pad2(reel)}`, "media");
const indexFile = (reel) => join(mediaDir(reel), "footage.json");
// what is really inside: a sound-only .mp4 or .mov (no picture) is audio, whatever its name says
const kindIn = (abs, pr) => { const k = kindOf(abs); return k === "video" && pr && pr.duration > 0 && !pr.width ? "audio" : k; };
const listening = new Set();   // the clips ravyn hears right now, "5/a.mp4", while ravyn listens for talking

export function load(reel) {
  let ix = {}; try { ix = JSON.parse(readFileSync(indexFile(reel), "utf8")); } catch {}
  return { folders: Array.isArray(ix.folders) ? ix.folders : [], items: ix.items || {} };
}
function save(reel, ix) {
  mkdirSync(mediaDir(reel), { recursive: true });
  const f = indexFile(reel); writeFileSync(f + ".tmp", JSON.stringify(ix, null, 1)); renameSync(f + ".tmp", f);
}
function edit(reel, fn) { const ix = load(reel); const r = fn(ix); save(reel, ix); return r; }

function rowsOf(reel) {
  const dir = mediaDir(reel), ix = load(reel);
  let names = []; try { names = readdirSync(dir).filter((f) => okFile(f)); } catch {}
  return names.map((file) => {
    const abs = join(dir, file), src = pathToSrc(abs), m = ix.items[file] || {}, pr = probe(src) || {};
    const kind = kindIn(abs, pr), folder = m.folder === "Talking clips" && kind === "audio" ? "Voiceover" : m.folder;
    return { reel, file, src, kind, folder: folder || guess(file, pr, kind), note: m.note || "", added: m.added || statSync(abs).mtimeMs,
      duration: pr.duration || null, width: pr.width || null, height: pr.height || null, hasAudio: !!pr.hasAudio, listening: listening.has(`${reel}/${file}`) };
  }).sort((a, b) => a.added - b.added || a.file.localeCompare(b.file, undefined, { numeric: true }));
}
export function list(reel) {
  return { reel, folders: [...FOLDERS, ...load(reel).folders], items: rowsOf(reel) };
}
export function listAll(reel) {
  const out = []; let dirs = [];
  try { dirs = readdirSync(join(REELS, "assets")); } catch {}
  for (const d of dirs) {
    const m = d.match(/^r(\d+)$/); const key = m ? +m[1] : d === "library" ? "library" : null;
    if (key == null || (m && `r${pad2(+m[1])}` !== d)) continue;
    out.push(...rowsOf(key));
  }
  return { reel, folders: [...new Set([...FOLDERS, ...load(reel).folders, ...out.map((i) => i.folder)])], items: out };
}

/* where a new file goes before anyone listens to it */
function guess(file, pr, kind) {
  const n = file.toLowerCase();
  if (kind === "image") return /logo|icon|brand/.test(n) || n.endsWith(".svg") ? "Logos" : "Photos";
  if (kind === "audio") return (pr.duration || 0) >= 20 ? "Music" : "Sound effects";
  if (/screen|capture|\bobs\b/.test(n)) return "Screen recordings";
  return "B-roll";
}

/* an upload, streamed to disk; never overwrites: a second clip.mp4 becomes clip-2.mp4 */
/* as "voice": the file is the person talking (a voiceover or a talking video), from the voice start */
export function receive(reel, rawName, req, as) {
  return new Promise((ok, bad) => {
    if (!okReel(reel)) return bad(new Error("bad reel"));
    const name = basename(String(rawName || "")).normalize("NFC");
    if (/\.hei[cf]$/i.test(name)) return bad(new Error(`${name}: iPhone HEIC photos don't work yet. Export it as JPG and drop it again.`));
    if (!EXTS.test(name)) return bad(new Error(`${name}: ravyn can't use this kind of file`));
    const ext = extname(name).toLowerCase(), stem = name.slice(0, -ext.length).replace(/[^\p{L}\p{N}._ -]/gu, "-").replace(/\s+/g, "-").replace(/^[.-]+/, "").slice(0, 80) || "clip";
    const dir = mediaDir(reel); mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `.up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const out = createWriteStream(tmp);
    let finished = false;
    const drop = (e) => { if (finished) return; finished = true; out.destroy(); setTimeout(() => { try { unlinkSync(tmp); } catch {} }, 200); bad(e); };
    req.on("aborted", () => drop(new Error("the upload stopped"))); req.on("error", drop); out.on("error", drop);
    req.pipe(out);
    out.on("finish", () => {
      if (finished) return; finished = true;
      try {
        let file = stem + ext; for (let i = 2; existsSync(join(dir, file)); i++) file = `${stem}-${i}${ext}`;
        renameSync(tmp, join(dir, file));
        const src = pathToSrc(join(dir, file)), pr = probe(src) || {};
        if (pr.error || (kindOf(file) !== "image" && !(pr.duration > 0))) { unlinkSync(join(dir, file)); return bad(new Error(`${name}: the file looks damaged`)); }
        const kind = kindIn(join(dir, file), pr);
        if (as === "voice" && !((kind === "audio") || (kind === "video" && pr.hasAudio))) { unlinkSync(join(dir, file)); return bad(new Error(`${name}: ravyn can't hear anything in this file. Drop a voice recording or a video with sound.`)); }
        const folder = as === "voice" ? (kind === "audio" ? "Voiceover" : "Talking clips") : guess(file, pr, kind);
        edit(reel, (ix) => { ix.items[file] = { folder, note: "", added: Date.now(), ...(as === "voice" ? { moved: true } : {}) }; });
        ok({ reel, file, src, folder, duration: pr.duration || null });
        if ((folder === "B-roll" && pr.hasAudio) || folder === "Music") queueListen(reel, file, pr.duration || 0);
      } catch (e) { bad(e); }
    });
  });
}

/* does someone talk in it? Listens to up to 25 s from the middle; only a clear yes moves the clip */
let listen = null, chain = Promise.resolve(), changed = () => {};
export function wire({ transcribe, onChange }) { listen = transcribe; changed = onChange || changed; }
export const busyListening = (reel) => [...listening].some((k) => k.startsWith(`${reel}/`));
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, maxBuffer: 8e6 }, (err, so, se) => ok({ err, out: String(so) + String(se) })));
function queueListen(reel, file, dur) {
  if (!listen) return;
  const key = `${reel}/${file}`; listening.add(key);
  chain = chain.then(async () => {
    const wav = join(CACHE, "voice", `listen-${Date.now()}.wav`);
    try {
      mkdirSync(join(CACHE, "voice"), { recursive: true });
      const len = Math.min(25, dur || 25), at = Math.max(0, (dur - len) / 2);
      const abs = join(mediaDir(reel), file);
      const v = await run("ffmpeg", ["-v", "info", "-y", "-ss", String(at), "-t", String(len), "-i", abs, "-vn", "-af", "volumedetect", "-ac", "1", "-ar", "16000", wav]);
      if (v.err) return;
      const loud = +(v.out.match(/mean_volume: (-?[\d.]+)/)?.[1] ?? -99);
      if (loud < -50) return;   // silence
      const text = await listen(wav);
      const words = String(text || "").split(/\s+/).filter(Boolean);
      // Whisper invents a line or two over music: ask for a real amount of different words
      const talks = words.length >= 6 && words.length / len >= 0.6 && new Set(words.map((w) => w.toLowerCase())).size >= 5;
      if (talks) edit(reel, (ix) => { const it = ix.items[file]; if (it && !it.moved) { it.folder = kindIn(abs, probe(pathToSrc(abs))) === "audio" ? "Voiceover" : "Talking clips"; it.heard = words.slice(0, 14).join(" "); } });
    } catch (e) { console.warn("listen:", e.message); }
    finally { listening.delete(key); try { unlinkSync(wav); } catch {} changed(reel); }
  });
}

export function patch(reel, file, p) {
  if (!okReel(reel) || !okFile(file) || !existsSync(join(mediaDir(reel), file))) throw new Error("no such file");
  return edit(reel, (ix) => {
    const it = (ix.items[file] = { folder: guess(file, {}, kindOf(file)), note: "", added: statSync(join(mediaDir(reel), file)).mtimeMs, ...(ix.items[file] || {}) });
    if (typeof p.note === "string") it.note = p.note.trim().slice(0, 300);
    if (typeof p.folder === "string") {
      if (![...FOLDERS, ...ix.folders].includes(p.folder)) throw new Error("no such folder");
      if (p.folder === "Talking clips" && kindIn(join(mediaDir(reel), file), probe(pathToSrc(join(mediaDir(reel), file)))) !== "video") throw new Error("Talking clips holds videos only. A voice recording goes in Voiceover.");
      if (p.folder === "Voiceover" && kindOf(file) === "image") throw new Error("Voiceover holds sound only");
      it.folder = p.folder; it.moved = true;
    }
    return it;
  });
}
export function addFolder(reel, name) {
  name = String(name || "").replace(/[^\p{L}\p{N} &'-]/gu, "").trim().slice(0, 30);
  if (!okReel(reel) || !name) throw new Error("name the folder");
  return edit(reel, (ix) => { if (![...FOLDERS, ...ix.folders].some((f) => f.toLowerCase() === name.toLowerCase())) ix.folders.push(name); return { name }; });
}
/* out of this reel, into "All my footage" (refused while the reel uses it) */
export function remove(reel, file) {
  if (!okReel(reel) || !okFile(file)) throw new Error("no such file");
  const from = join(mediaDir(reel), file), src = pathToSrc(from);
  for (const f of existsSync(PROJECTS) ? readdirSync(PROJECTS).filter((x) => x.endsWith(".json")) : []) {
    if (readFileSync(join(PROJECTS, f), "utf8").includes(JSON.stringify(src))) throw new Error(`${file} is used in ${f.replace(".json", "")}. Take it off the timeline first.`);
  }
  const it = load(reel).items[file] || {};
  const dir = mediaDir("library"); mkdirSync(dir, { recursive: true });
  const ext = extname(file), stem = file.slice(0, -ext.length);
  let to = file; for (let i = 2; existsSync(join(dir, to)); i++) to = `${stem}-${i}${ext}`;
  renameSync(from, join(dir, to));
  edit(reel, (ix) => { delete ix.items[file]; });
  edit("library", (ix) => { ix.items[to] = { ...it, folder: FOLDERS.includes(it.folder) ? it.folder : guess(to, {}, kindOf(to)) }; });
  return { ok: true };
}
/* bring a clip from another reel (or the library) into this one: linked when possible, so no disk is used twice */
export function use(reel, fromReel, file) {
  const key = fromReel === "library" ? "library" : +fromReel;
  if (!okReel(reel) || !(key === "library" || okReel(key)) || !okFile(file)) throw new Error("no such file");
  const from = join(mediaDir(key), file); if (!existsSync(from)) throw new Error("no such file");
  const dir = mediaDir(reel); mkdirSync(dir, { recursive: true });
  const ext = extname(file), stem = file.slice(0, -ext.length);
  let to = file; for (let i = 2; existsSync(join(dir, to)); i++) to = `${stem}-${i}${ext}`;
  try { linkSync(from, join(dir, to)); } catch { copyFileSync(from, join(dir, to)); }
  const it = load(key).items[file] || {};
  edit(reel, (ix) => { ix.items[to] = { folder: FOLDERS.includes(it.folder) ? it.folder : guess(to, {}, kindOf(to)), note: it.note || "", heard: it.heard, added: Date.now() }; });
  return { ok: true, file: to };
}

/* a small picture of a video, cached */
export async function thumb(reel, file) {
  const key = reel === "library" ? "library" : +reel;
  if (!(key === "library" || okReel(key)) || !okFile(file)) return null;
  const abs = join(mediaDir(key), file); if (!existsSync(abs)) return null;
  const st = statSync(abs), dir = join(CACHE, "footage"); mkdirSync(dir, { recursive: true });
  const out = join(dir, `${key}-${Math.round(st.mtimeMs)}-${st.size}-${file.replace(/[^\w.-]/g, "_")}.jpg`);
  if (!existsSync(out)) {
    const d = probe(pathToSrc(abs))?.duration || 0;
    await run("ffmpeg", ["-v", "error", "-y", "-ss", String(Math.min(1, d / 3).toFixed(2)), "-i", abs, "-frames:v", "1", "-vf", "scale=320:-2", out]);
  }
  return existsSync(out) ? out : null;
}

/* what the agent is told about a reel's footage */
export function brief(reel) {
  const items = rowsOf(reel); if (!items.length) return "";
  return `My footage for this reel is in studio/assets/r${pad2(reel)}/media/ (folders and my notes are in footage.json there; "@name" in my messages means that file):\n` +
    items.slice(0, 80).map((i) => `- ${i.file} [${i.folder}]${i.duration ? ` ${i.duration.toFixed(1)}s` : ""}${i.note ? `, my note: ${JSON.stringify(i.note)}` : ""}`).join("\n") +
    (items.length > 80 ? `\n- and ${items.length - 80} more in footage.json` : "") +
    "\nLook at a frame of each before you plan. Use my footage first; follow my notes. Never move or rename these files.";
}
