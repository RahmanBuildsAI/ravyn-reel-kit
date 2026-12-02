#!/usr/bin/env node
// BEATS: where the hits are in a music file, to cut footage on them. Run from studio/:
//   node tools/beats.mjs assets/r01/media/song.mp3
// Prints JSON: { bpm, beats: [seconds], hits: [the strongest 24 seconds] }. No Python needed.
import { execFileSync } from "node:child_process";
const f = process.argv[2]; if (!f) { console.log("usage: node tools/beats.mjs <audio file>"); process.exit(2); }
const SR = 11025, HOP = 256, raw = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-ac", "1", "-ar", String(SR), "-f", "f32le", "pipe:1"], { maxBuffer: 1 << 30 });
const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2), n = Math.floor(x.length / HOP);
if (n < 200) { console.log(JSON.stringify({ bpm: null, beats: [], hits: [] })); process.exit(0); }
// energy in the lows and overall, then how fast it rises
const env = new Float64Array(n); let lp = 0;
for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let k = 0; k < HOP; k++) { const s = x[i * HOP + k]; lp += 0.08 * (s - lp); a += s * s; b += lp * lp; } env[i] = Math.log1p(80 * Math.sqrt(a / HOP)) + 1.5 * Math.log1p(80 * Math.sqrt(b / HOP)); }
const on = env.map((v, i) => (i ? Math.max(0, v - env[i - 1]) : 0)), fr = SR / HOP;
const mean = on.reduce((s, v) => s + v, 0) / n; const o = on.map((v) => v - mean);
let best = 0, lag = 0;
for (let L = Math.round(fr * 60 / 180); L <= Math.round(fr * 60 / 70); L++) { let s = 0; for (let i = L; i < n; i++) s += o[i] * o[i - L]; s /= n - L; const bpm = fr * 60 / L; s *= Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.6) ** 2); if (s > best) { best = s; lag = L; } }
if (!lag) { console.log(JSON.stringify({ bpm: null, beats: [], hits: [] })); process.exit(0); }
// follow the beat: the best hit near each expected spot (dynamic programming)
const score = Float64Array.from(on), from = new Int32Array(n).fill(-1);
for (let i = 0; i < n; i++) { let m = 0; for (let d = Math.round(lag * 0.6); d <= lag * 1.6; d++) { const j = i - d; if (j < 0) break; const s = score[j] - 6 * mean * Math.log(d / lag) ** 2 * 10; if (s > m) { m = s; from[i] = j; } } score[i] += m; }
let e = n - 1; for (let i = Math.max(0, n - lag * 2); i < n; i++) if (score[i] > score[e]) e = i;
const idx = []; for (let i = e; i >= 0; i = from[i]) idx.push(i); idx.reverse();
const t = (i) => +(i / fr).toFixed(3);
const hits = [...on.keys()].filter((i) => i > 1 && i < n - 1 && on[i] >= on[i - 1] && on[i] > on[i + 1]).sort((a, b) => on[b] - on[a]).filter((i, k, a) => !a.slice(0, k).some((j) => Math.abs(i - j) < fr * 0.25)).slice(0, 24).sort((a, b) => a - b);
const bpm = idx.length > 4 ? 60 * (idx.length - 1) / ((idx.at(-1) - idx[0]) / fr) : fr * 60 / lag;   // the average of the beats found, finer than one step
console.log(JSON.stringify({ bpm: +bpm.toFixed(1), beats: idx.map(t), hits: hits.map(t) }));
