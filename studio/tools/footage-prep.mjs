#!/usr/bin/env node
// FOOTAGE PREP: the rough cut of talking footage, for a reel with no script. Run from studio/:
//
//   node tools/footage-prep.mjs <reel> [--keep] [--drop 12.3-15.6,40-44.2]
//
// Joins the reel's Talking clips in order, writes down every word, takes out long pauses and lines
// that were started again, and saves the result as the reel's take (assets/rNN/facecam.mp4). Then it
// runs the normal ingest on it. With no talking video, the Voiceover folder (audio only) is the take:
// the result is assets/rNN/vo.mp3 with its words, and the reel has no face. Your own files in media/
// are never changed.
//   --keep   join only, cut nothing out
//   --drop   also take out these seconds (times in the uncut take; see takes-words.json)
// What was cut is in assets/rNN/roughcut.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, renameSync, statSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnPySync } from "../ravyn/lib/python.mjs";
import * as F from "../ravyn/lib/footage.mjs";

const STUDIO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2), reel = parseInt(argv[0], 10);
if (!(reel >= 1 && reel <= 999)) { console.log("usage: node tools/footage-prep.mjs <reel> [--keep] [--drop a-b,c-d]"); process.exit(2); }
const NN = String(reel).padStart(2, "0"), DIR = join(STUDIO, "assets", `r${NN}`), TMP = join(STUDIO, ".ravyn", "prep", `r${NN}`);
const keepAll = argv.includes("--keep");
const dropArg = argv.includes("--drop") ? argv[argv.indexOf("--drop") + 1] || "" : "";
const drops = dropArg.split(",").filter(Boolean).map((x) => x.split("-").map(Number)).filter(([a, b]) => b > a);
const ff = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "ignore", "inherit"] });
const FPS = 30, q = (t) => Math.round(t * FPS) / FPS;
const durOf = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim();

const items = F.list(reel).items;
let talk = items.filter((i) => i.folder === "Talking clips" && i.kind === "video" && i.hasAudio);
const audioOnly = !talk.length;
if (audioOnly) talk = items.filter((i) => i.folder === "Voiceover" && (i.kind === "audio" || i.hasAudio));
if (!talk.length) { console.log("no talking clips or voiceover in this reel"); process.exit(3); }
rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
const full = join(DIR, audioOnly ? "takes-full.m4a" : "takes-full.mp4"), wordsFile = join(DIR, "takes-words.json");
const sig = JSON.stringify([audioOnly, ...talk.map((i) => { const st = statSync(join(STUDIO, i.src)); return [i.file, st.size, Math.round(st.mtimeMs)]; })]);
let W = null;
try { const j = JSON.parse(readFileSync(wordsFile, "utf8")); if (j.sig === sig && existsSync(full)) W = j; } catch {}

if (!W) {
  console.log(audioOnly ? "[join] joining your voiceover" : "[join] joining your talking clips");
  const list = [];
  talk.forEach((i, k) => {
    const out = join(TMP, audioOnly ? `c${k}.wav` : `c${k}.mov`);
    if (audioOnly) ff(["-i", join(STUDIO, i.src), "-vn", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", out]);
    else ff(["-i", join(STUDIO, i.src), "-vf", "fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", "-af", "aresample=async=1", "-shortest", out]);
    list.push(`file '${audioOnly ? `c${k}.wav` : `c${k}.mov`}'`);
  });
  writeFileSync(join(TMP, "list.txt"), list.join("\n"));
  ff(["-f", "concat", "-safe", "0", "-i", join(TMP, "list.txt"), ...(audioOnly ? [] : ["-c:v", "copy"]), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", full]);
  console.log("[listen] writing down every word (Whisper)");
  const wav = join(TMP, "full.wav"); ff(["-i", full, "-vn", "-ac", "1", "-ar", "16000", wav]);
  const r = spawnPySync([join(STUDIO, "tools", "words.py"), wav, "small"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) { console.log(`Whisper failed: ${String(r.stderr || "").trim().split("\n").slice(-2).join(" ")}`); process.exit(1); }
  W = { sig, duration: durOf(full), words: JSON.parse(r.stdout.trim().split("\n").pop()).words };
  writeFileSync(wordsFile, JSON.stringify(W));
}

const total = durOf(full), words = W.words.map((w) => ({ ...w, end: Math.max(w.end, w.start + 0.04) }));   // Whisper gives some short words no length
if (!words.length) { console.log("ravyn heard no words in your recording"); process.exit(4); }

// lines = words with no pause of 0.45 s or more between them
const lines = [];
for (const w of words) { const L = lines.at(-1); if (L && w.start - L.at(-1).end < 0.45) L.push(w); else lines.push([w]); }
const norm = (w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const text = (L) => L.map((w) => w.text).join(" ");
// a line started again: the next line opens with the same 4 words (or all of a 3-word false start)
// and is at least as long. Only then is the first one a retake; anything less clear is left for you.
const retakes = new Set();
if (!keepAll) for (let i = 0; i + 1 < lines.length; i++) {
  const a = lines[i].map(norm).filter(Boolean), b = lines[i + 1].map(norm).filter(Boolean), n = Math.min(4, a.length);
  if (n >= 3 && b.length >= a.length && a.slice(0, n).join(" ") === b.slice(0, n).join(" ")) retakes.add(i);
}
// keep each line with a little air; merge when the pause left is short
const PAUSE = 0.55, BEFORE = 0.12, AFTER = 0.18;
let keep = [];
if (keepAll) keep = [[0, total]];
else {
  lines.forEach((L, i) => { if (!retakes.has(i)) keep.push([Math.max(0, L[0].start - BEFORE), Math.min(total, L.at(-1).end + AFTER)]); });
  keep = keep.reduce((out, k, n) => {
    const p = out.at(-1); if (!p) return [k];
    // never bridge over a retake that was taken out
    const bridged = [...retakes].some((i) => lines[i][0].start >= p[1] - 0.3 && lines[i].at(-1).end <= k[0] + 0.3);
    if (!bridged && k[0] - p[1] < PAUSE - BEFORE - AFTER) p[1] = k[1]; else if (k[0] < p[1]) { k[0] = p[1]; out.push(k); } else out.push(k);
    return out;
  }, []);
}
for (const [a, b] of drops) keep = keep.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, Math.max(s, a)], [Math.min(e, b), e]]));
keep = keep.map(([s, e]) => [q(s), q(e)]).filter(([s, e]) => e - s >= 0.2);
if (!keep.length) { console.log("that would cut everything out"); process.exit(5); }
const after = keep.reduce((n, [s, e]) => n + e - s, 0);

let t0 = 0; const shift = keep.map(([s, e]) => { const o = { s, e, at: t0 }; t0 += e - s; return o; });
const mapT = (t) => { const k = shift.find((x) => t >= x.s - 1e-6 && t <= x.e + 1e-6); return k ? +(k.at + t - k.s).toFixed(3) : null; };
if (audioOnly) {
  console.log(`[cut] ${keep.length} pieces, ${total.toFixed(1)} s to ${after.toFixed(1)} s`);
  const parts = [];
  for (let b = 0; b < keep.length; b += 40) {
    const seg = keep.slice(b, b + 40), out = join(TMP, `p${parts.length}.wav`);
    const f = seg.map(([s, e], i) => `[0:a]atrim=${s.toFixed(4)}:${e.toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, e - s - 0.008).toFixed(4)}:d=0.008[a${i}]`).join(";") + ";" + seg.map((_, i) => `[a${i}]`).join("") + `concat=n=${seg.length}:v=0:a=1[a]`;
    ff(["-i", full, "-filter_complex", f, "-map", "[a]", "-c:a", "pcm_s16le", "-ar", "48000", out]);
    parts.push(`file 'p${parts.length}.wav'`);
  }
  writeFileSync(join(TMP, "parts.txt"), parts.join("\n"));
  for (const f of ["facecam.mp4", "facecam.mov", "facecam.m4v", "facecam-fix.mp4", `r${NN}.wav`, "vo.mp3", "words.js", "transcript.txt", "cuts.json", "ingest.json"]) rmSync(join(DIR, f), { force: true });
  ff(["-f", "concat", "-safe", "0", "-i", join(TMP, "parts.txt"), "-c:a", "libmp3lame", "-b:a", "192k", join(DIR, "vo.mp3")]);
  const kept = words.map((w) => { const a = mapT(w.start), b = mapT(w.end); return a == null || b == null ? null : { text: w.text, start: a, end: Math.max(b, a + 0.04) }; }).filter(Boolean);
  writeFileSync(join(DIR, "words.js"), `window.__WORDS = ${JSON.stringify(kept)};\n`);
  writeFileSync(join(DIR, "transcript.txt"), kept.map((w) => w.text).join(" ") + "\n");
  writeFileSync(join(DIR, "cuts.json"), JSON.stringify({ detector: "roughcut", fps: FPS, cuts: shift.slice(1).map((k) => ({ frame: Math.round(k.at * FPS), t: +k.at.toFixed(3), diff: 99, kind: "loud" })) }, null, 1));
  writeFileSync(join(DIR, "ingest.json"), JSON.stringify({ reel, dir: `assets/r${NN}`, audioOnly: true, duration: +after.toFixed(3), words: kept.length }, null, 1));
  writeFileSync(join(DIR, "roughcut.json"), JSON.stringify({ clips: talk.map((i) => i.file), audioOnly: true, before: +total.toFixed(2), after: +after.toFixed(2), kept: keepAll, pauses: Math.max(0, keep.length - 1 - retakes.size),
    retakes: [...retakes].map((i) => ({ from: lines[i][0].start, to: lines[i].at(-1).end, text: text(lines[i]) })), drops, keep }, null, 1));
  rmSync(TMP, { recursive: true, force: true });
  console.log("[ready] your voiceover is ready");
  process.exit(0);
}

// cut in batches: one command line per 30 pieces, so long takes fit on Windows
console.log(`[cut] ${keep.length} pieces, ${total.toFixed(1)} s to ${after.toFixed(1)} s`);
const parts = [];
for (let b = 0; b < keep.length; b += 30) {
  const seg = keep.slice(b, b + 30), base = Math.max(0, Math.floor(seg[0][0]) - 2), out = join(TMP, `p${parts.length}.mov`);
  const f = seg.map(([s, e], i) => `[0:v]trim=${(s - base).toFixed(4)}:${(e - base).toFixed(4)},setpts=PTS-STARTPTS[v${i}];[0:a]atrim=${(s - base).toFixed(4)}:${(e - base).toFixed(4)},asetpts=PTS-STARTPTS,afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, e - s - 0.008).toFixed(4)}:d=0.008[a${i}]`).join(";") +
    ";" + seg.map((_, i) => `[v${i}][a${i}]`).join("") + `concat=n=${seg.length}:v=1:a=1[v][a]`;
  ff(["-ss", String(base), "-t", (seg.at(-1)[1] - base + 1).toFixed(3), "-i", full, "-filter_complex", f, "-map", "[v]", "-map", "[a]", "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-ar", "48000", out]);
  parts.push(`file 'p${parts.length}.mov'`);
}
writeFileSync(join(TMP, "parts.txt"), parts.join("\n"));
const take = join(TMP, "facecam.mp4");
ff(["-f", "concat", "-safe", "0", "-i", join(TMP, "parts.txt"), "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", take]);
for (const f of ["facecam.mp4", "facecam.mov", "facecam.m4v", "facecam-fix.mp4", `r${NN}.wav`, "vo.mp3", "words.js", "transcript.txt", "cuts.json", "ingest.json"]) rmSync(join(DIR, f), { force: true });
renameSync(take, join(DIR, "facecam.mp4"));

const r = spawnSync(process.execPath, [join(STUDIO, "tools", "ingest.mjs"), String(reel)], { cwd: STUDIO, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status || 1);
// the cuts just made are known exactly: they are the best places for a scene change
let t = 0; const mine = keep.slice(0, -1).map(([s, e]) => (t += e - s, { frame: Math.round(t * FPS), t: +t.toFixed(3), diff: 99, kind: "loud" }));
const cj = join(DIR, "cuts.json"); const cuts = JSON.parse(readFileSync(cj, "utf8"));
cuts.cuts = [...mine, ...cuts.cuts.filter((c) => !mine.some((m) => Math.abs(m.t - c.t) < 0.1))].sort((a, b) => a.t - b.t);
writeFileSync(cj, JSON.stringify(cuts, null, 1));
writeFileSync(join(DIR, "roughcut.json"), JSON.stringify({ clips: talk.map((i) => i.file), before: +total.toFixed(2), after: +after.toFixed(2), kept: keepAll, pauses: Math.max(0, keep.length - 1 - retakes.size),
  retakes: [...retakes].map((i) => ({ from: lines[i][0].start, to: lines[i].at(-1).end, text: text(lines[i]) })), drops, keep }, null, 1));
rmSync(TMP, { recursive: true, force: true });
console.log("[ready] your footage is ready");
