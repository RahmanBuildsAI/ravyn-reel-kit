// Your words, from your recording: the lines ravyn shows as "Here's your script", and fixing one
// word. A fix changes the text only, never the timing, so the captions stay on your voice.
// The words live in assets/rNN/words.js; transcript.txt and the reel's project follow every fix.
// Your agent's notes on them are in assets/rNN/check.json:
//   { "note": "one or two plain lines", "check": [{ "i": 12, "guesses": ["Ram Diwali"] }] }
// ("i" is the word's place in words.js, counted from 0).
import { existsSync, readFileSync, writeFileSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { REELS, PROJECTS, readWords, loadProject, saveProject } from "./node-ops.mjs";

const pad2 = (n) => String(n).padStart(2, "0"), pad3 = (n) => String(n).padStart(3, "0");
const dirOf = (reel) => join(REELS, "assets", `r${pad2(reel)}`);
const put = (f, s) => { writeFileSync(f + ".tmp", s); renameSync(f + ".tmp", f); };

/* the words in lines: a line ends at . ? ! or a pause, and never runs past 16 words */
export function linesOf(words) {
  const out = []; let cur = [];
  words.forEach((w, i) => {
    cur.push(i);
    const next = words[i + 1];
    const stop = /[.?!]["”']?$/.test(w.text) || (next && next.start - w.end > 0.7) || cur.length >= 16 || !next;
    if (stop) { out.push({ t: words[cur[0]].start, end: w.end, words: cur }); cur = []; }
  });
  return out;
}

export function checkOf(reel, n) {
  let j = {}; try { j = JSON.parse(readFileSync(join(dirOf(reel), "check.json"), "utf8")); } catch { return null; }
  const check = (Array.isArray(j.check) ? j.check : []).filter((c) => Number.isInteger(c?.i) && c.i >= 0 && c.i < n)
    .map((c) => ({ i: c.i, guesses: (Array.isArray(c.guesses) ? c.guesses : []).map((g) => String(g).slice(0, 40)).filter(Boolean).slice(0, 4) }));
  return { note: String(j.note || "").slice(0, 600), check };
}

/* everything the script screen needs */
export function script(reel) {
  const words = readWords(reel); if (!words) return null;
  let rough = null; try { rough = JSON.parse(readFileSync(join(dirOf(reel), "roughcut.json"), "utf8")); } catch {}
  return {
    words: words.map((w) => w.text), lines: linesOf(words), duration: words.length ? words.at(-1).end : 0,
    check: checkOf(reel, words.length), cut: rough ? (rough.retakes || []).map((r) => r.text) : [], kept: !!rough?.kept,
  };
}

/* fix word i: the text changes, its time does not */
export function setWord(reel, i, text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60) throw new Error("type the word (up to 60 letters)");
  const words = readWords(reel); if (!words) throw new Error(`reel ${reel} has no words yet`);
  if (!Number.isInteger(i) || i < 0 || i >= words.length) throw new Error("no such word");
  const was = words[i].text; words[i] = { ...words[i], text: t };
  const dir = dirOf(reel);
  put(join(dir, "words.js"), `window.__WORDS = ${JSON.stringify(words)};\n`);
  put(join(dir, "transcript.txt"), words.map((w) => w.text).join(" ") + "\n");
  // the project has its own copy of the words (its captions): the same word, found by its time
  let ids = []; try { ids = readdirSync(PROJECTS).filter((f) => f.startsWith(`reel-${pad3(reel)}-`) && f.endsWith(".json")).map((f) => f.slice(0, -5)); } catch {}
  for (const id of ids) {
    try {
      const p = loadProject(id), k = (p.words || []).findIndex((w) => Math.abs(w.start - words[i].start) < 0.002 && w.text === was);
      if (k >= 0) { p.words[k] = { ...p.words[k], text: t }; saveProject(p, { history: false, source: "build" }); }
    } catch {}
  }
  // a name the agent asked about is settled once you fix it
  const cf = join(dir, "check.json");
  if (existsSync(cf)) try { const j = JSON.parse(readFileSync(cf, "utf8")); if (Array.isArray(j.check)) { j.check = j.check.filter((c) => c?.i !== i); put(cf, JSON.stringify(j, null, 1)); } } catch {}
  return { i, was, text: t };
}

/* the words as a script file, for the board and the post copy */
export function scriptText(reel) {
  const words = readWords(reel) || [];
  return linesOf(words).map((l) => l.words.map((k) => words[k].text).join(" ")).join("\n");
}
