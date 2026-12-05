// Fix the words of a reel made from a recording, without touching their timing.
//   node tools/words-edit.mjs <reel> --show            every word with its number and time
//   node tools/words-edit.mjs <reel> <number> "<text>"  change word <number> (the captions follow)
// Run it from the studio folder. One word in, one word out: to fix a name said as two words,
// change each word. Never add or remove words here; the timing comes from the voice.
import { readWords } from "../ravyn/lib/node-ops.mjs";
import { setWord, linesOf } from "../ravyn/lib/words.mjs";

const [reelArg, a, ...rest] = process.argv.slice(2);
const reel = +reelArg;
if (!Number.isInteger(reel) || reel < 1 || !a) { console.log('usage: node tools/words-edit.mjs <reel> --show | <number> "<text>"'); process.exit(1); }
const words = readWords(reel);
if (!words) { console.log(`reel ${reel} has no words yet (assets/r${String(reel).padStart(2, "0")}/words.js)`); process.exit(2); }
if (a === "--show") {
  for (const l of linesOf(words)) console.log(`${l.t.toFixed(1).padStart(6)}s  ` + l.words.map((k) => `${k}:${words[k].text}`).join(" "));
} else {
  try { const r = setWord(reel, +a, rest.join(" ")); console.log(`word ${r.i}: "${r.was}" is now "${r.text}"`); }
  catch (e) { console.log(e.message); process.exit(3); }
}
