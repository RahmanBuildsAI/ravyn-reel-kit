// ravyn BUILD TEMPLATE (footage with NO talking). Copy it to assets/rNN/cut.mjs, fill the block at
// the top and run it from the studio folder: node assets/rNN/cut.mjs
// Every shot fills the frame and cuts straight to the next. Times come from the music
// (node tools/beats.mjs <song>) or from the action in the clips, never from round numbers.
// A voice reel with no face: the project's voiceover (the "VO" clip) and its words stay, so the
// captions run on your voice. Cut each shot on a line's first word; the reel lasts as long as the voice.
import * as M from "../../ravyn/lib/model.mjs";
import * as O from "../../ravyn/lib/node-ops.mjs";

/* ───────────────────────────── fill these ───────────────────────────── */
const ID = "reel-001-my-footage";                  // the project id
const DIR = "assets/r01/media";                    // the reel's footage
// each shot: [clip file, start inside the clip (s), length (s)]
const SHOTS = [
  ["clip.mp4", 2.0, 1.5],
];
// words on screen (short, few, none is fine): [start, length, text, y]
const TEXT = [];
const MUSIC = null;                                // "song.mp3" or null
const CLIP_SOUND = 0;                              // 0 to 1: the clips' own sound
/* ─────────────────────────────────────────────────────────────────────── */

const p = O.loadProject(ID);
const VO = p.clips.find((c) => c.type === "audio" && c.name === "VO"), WORDS = VO ? p.words || [] : [];
p.clips = VO ? [VO] : []; p.style = p.style || "full-screen"; p.background = "#000000"; p.words = WORDS;
while (M.videoTracks(p).length < 2) M.addTrack(p, "video");
while (VO && M.audioTracks(p).length < 2) M.addTrack(p, "audio");
const v = M.videoTracks(p), a = M.audioTracks(p)[VO ? 1 : 0];
let t = 0; p.sceneTimes = []; p.duration = SHOTS.reduce((n, s) => n + s[2], 0);
for (const [file, from, len] of SHOTS) {
  const src = `${DIR}/${file}`, pr = O.probe(src);
  if (!pr) throw new Error(`missing ${src}`);
  if (pr.kind === "video" && from + len > pr.duration + 0.02) throw new Error(`${file}: ${from}s + ${len}s is past its end (${pr.duration}s)`);
  const start = M.quant(t, p.fps), end = M.quant(t + len, p.fps);
  p.sceneTimes.push(start);
  const c = M.addClip(p, pr.kind === "image" ? "image" : "video", { name: file, src, start, duration: +(end - start).toFixed(3), ...(pr.kind === "video" ? { mediaStart: from, mediaDuration: pr.duration, audio: CLIP_SOUND > 0 && pr.hasAudio, volume: CLIP_SOUND } : {}), mediaWidth: pr.width, mediaHeight: pr.height, track: v[0].id, fit: "cover", x: 0, y: 0, w: p.width, h: p.height }, "overwrite");
  if (pr.kind === "image") { M.upsertKey(c, "scale", 0, 1, p.fps, "none"); M.upsertKey(c, "scale", c.duration, 1.06, p.fps, "none"); }
  t += len;
}
p.duration = M.quant(VO ? Math.max(t, VO.start + VO.duration) : t, p.fps);
for (const [start, len, text, y] of TEXT) M.addClip(p, "text", { name: text, text, font: "Inter", weight: 800, size: 84, fill: "#FFFFFF", align: "center", x: 70, y: y ?? 1180, w: 940, h: 240, start, duration: len, track: v[1].id }, "overwrite");
if (MUSIC) { const src = `${DIR}/${MUSIC}`, pr = O.probe(src); M.addClip(p, "audio", { name: "music", src, start: 0, duration: Math.min(p.duration, pr.duration), mediaDuration: pr.duration, track: a.id, volume: VO ? 0.12 : 0.6, fadeOut: 0.8 }); }

const val = M.validate(p);
console.log("validate:", val.ok ? "ok" : val.errors.join("; "), val.warnings.length ? "\n  warnings: " + val.warnings.join("\n  ") : "");
O.saveProject(p);
console.log("compiled", O.toPosix(O.buildProject(p).variant), `${p.sceneTimes.length} scenes, ${p.duration}s`);
