// One picture per scene, for the review timeline and the board view.
//   1. the board (boards/BOARD-<id>.html): a real rendered frame per scene, at its peak. Best.
//   2. no board yet: the full-frame layer showing in the middle of the scene (its background
//      picture, or a frame grabbed from the video there), cached in .ravyn/thumbs.
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { REELS, CACHE, srcToPath } from "./node-ops.mjs";
import { sceneSpans, facecamOf, projectDuration, r3 } from "./model.mjs";

/* the same scenes the review strip shows: the facecam plan, or else your jump cuts (markers) */
function spansOf(p) {
  if (facecamOf(p) || p.sceneTimes?.length) return sceneSpans(p);
  const end = projectDuration(p);
  const cuts = [...new Set((p.markers || []).map((m) => r3(m.t)).filter((t) => t > 0.05 && t < end - 0.05))].sort((a, b) => a - b);
  const pts = [0, ...cuts, end];
  return pts.slice(0, -1).map((t, i) => ({ t, end: pts[i + 1], state: "cut" }));
}

const THUMBS = join(CACHE, "thumbs");
const boardFile = (id) => join(REELS, "boards", `BOARD-${id}.html`);

/* the frames inside a board file, by scene number (1-based), read once per board version */
const boardCache = new Map();
function boardFrames(id) {
  const f = boardFile(id); if (!existsSync(f)) return null;
  const v = Math.round(statSync(f).mtimeMs);
  const hit = boardCache.get(id); if (hit && hit.v === v) return hit;
  const html = readFileSync(f, "utf8"), frames = {};
  for (const m of html.matchAll(/<img src="data:image\/jpeg;base64,([^"]+)" alt="scene (\d+)"/g)) frames[+m[2]] = Buffer.from(m[1], "base64");
  const out = { v, frames, count: Object.keys(frames).length };
  boardCache.set(id, out); return out;
}

/* no board: the biggest picture on screen in the middle of the scene, lowest layer first */
function layerThumb(p, s) {
  const mid = (s.t + s.end) / 2, W = p.width || 1080, H = p.height || 1920;
  const trackNo = (c) => +String(c.track || "").replace(/\D/g, "") || 0;
  const on = (p.clips || []).filter((c) => (c.type === "image" || c.type === "video" || c.type === "facecam") && c.src && c.start <= mid && c.start + c.duration > mid);
  const full = on.filter((c) => !c.w || !c.h || (c.w * (c.scale || 1)) * (c.h * (c.scale || 1)) >= W * H * 0.6).sort((a, b) => trackNo(a) - trackNo(b));
  const c = full[0] || on.sort((a, b) => trackNo(a) - trackNo(b))[0];
  if (!c) return null;
  const abs = srcToPath(c.src); if (!abs || !existsSync(abs)) return null;
  const at = Math.max(0, mid - c.start + (c.mediaStart || c.in || 0));
  const key = createHash("sha1").update(`${c.src}|${statSync(abs).mtimeMs}|${c.type === "image" ? 0 : at.toFixed(2)}`).digest("hex").slice(0, 16);
  mkdirSync(THUMBS, { recursive: true });
  const out = join(THUMBS, `${key}.jpg`);
  if (!existsSync(out)) {
    const args = c.type === "image" ? ["-v", "error", "-y", "-i", abs] : ["-v", "error", "-y", "-ss", at.toFixed(2), "-i", abs];
    try { execFileSync("ffmpeg", [...args, "-frames:v", "1", "-vf", "scale=180:-2", "-q:v", "5", out], { windowsHide: true, timeout: 20000 }); } catch { return null; }
  }
  return existsSync(out) ? readFileSync(out) : null;
}

/* the list the page asks for: one entry per scene, with its picture link and its spoken line */
export function sceneThumbs(p) {
  const spans = spansOf(p), bf = boardFrames(p.id);
  const words = p.words || [];
  return {
    source: bf && bf.count ? "board" : "layers", v: bf ? bf.v : 0,
    scenes: spans.map((s, i) => ({
      n: i + 1, t: s.t, end: s.end, state: s.state,
      line: words.filter((w) => w.start >= s.t - 0.02 && w.start < s.end).map((w) => w.text).join(" ").trim(),
      url: `/api/scene-thumb?id=${encodeURIComponent(p.id)}&n=${i + 1}&v=${bf ? bf.v : Math.round(s.t * 1000)}`,
    })),
  };
}
export function sceneThumb(p, n) {
  const bf = boardFrames(p.id);
  if (bf && bf.frames[n]) return bf.frames[n];
  const s = spansOf(p)[n - 1]; if (!s) return null;
  return layerThumb(p, s);
}
