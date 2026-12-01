// The new-reel wizard: one reel from topic to render, step by step. Each step knows it is done by
// looking at the files the step makes, so it works no matter who did the step (the wizard, the
// agent, or you by hand). The wizard's own memory is one small file per reel:
//   studio/projects/wizard/rNN.json   { reel, topic, slug, style, styleMode, styleBrief, styleRef, boardOk, built }
// The look (styleMode): "pick" one of styles/, "auto" (your agent picks from the script and the take,
// or makes a new one), "describe" (a new style from your words, styleBrief) or "reference" (a new
// style measured from a reel you like, styleRef, with the video-breakdown skill).
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, createWriteStream, unlinkSync, renameSync } from "node:fs";
import { join } from "node:path";
import { KIT } from "./agent.mjs";
import { REELS, PROJECTS, RENDERS, createProject, listProjects } from "./node-ops.mjs";
import { loadSwitches } from "./rules.mjs";

const WIZ = join(PROJECTS, "wizard");
const ASSETS = join(REELS, "assets");
const pad2 = (n) => String(n).padStart(2, "0"), pad3 = (n) => String(n).padStart(3, "0");
export const slugify = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => !["a", "an", "the", "of", "and", "to", "in", "for", "how", "why", "my"].includes(w)).slice(0, 4).join("-") || "my-reel";
const reelDir = (n) => join(ASSETS, `r${pad2(n)}`);
const okReel = (n) => Number.isInteger(n) && n >= 1 && n <= 999;

function loadState(n) { try { return JSON.parse(readFileSync(join(WIZ, `r${pad2(n)}.json`), "utf8")); } catch { return null; } }
function saveState(s) { mkdirSync(WIZ, { recursive: true }); writeFileSync(join(WIZ, `r${pad2(s.reel)}.json`), JSON.stringify(s, null, 2)); return s; }

/* the next free reel number: one past the highest assets/rNN or wizard reel */
export function nextReel() {
  let n = 0;
  try { for (const d of readdirSync(ASSETS)) { const m = d.match(/^r(\d+)$/); if (m) n = Math.max(n, +m[1]); } } catch {}
  try { for (const f of readdirSync(WIZ)) { const m = f.match(/^r(\d+)\.json$/); if (m) n = Math.max(n, +m[1]); } } catch {}
  return n + 1;
}

export function listReels() {
  let files = []; try { files = readdirSync(WIZ).filter((f) => /^r\d+\.json$/.test(f)); } catch {}
  return files.map((f) => status(+f.match(/\d+/)[0])).sort((a, b) => b.reel - a.reel);
}

export function start({ topic }) {
  const reel = nextReel(); const t = String(topic || "").trim().slice(0, 300);
  return saveState({ reel, topic: t, slug: slugify(t), style: loadSwitches().style, boardOk: false, built: false, created: new Date().toISOString() });
}

/* "I have a script": start the reel with YOUR words, saved exactly as pasted, so the Script step is
   done and you go straight to recording. The topic is the first sentence (you can rename it). */
export function startWithScript({ text, topic }) {
  const body = String(text || "").replace(/\r\n/g, "\n").trim();
  if (body.split(/\s+/).filter(Boolean).length < 5) throw new Error("paste the whole script (at least a sentence)");
  let first = (topic && String(topic).trim()) || body.split(/(?<=[.!?]["”']?)\s|\n/)[0].replace(/["“”]/g, "").trim();
  if (first.length > 60) first = first.slice(0, 60).replace(/\s+\S*$/, "") + "…";   // a title, not a paragraph
  const s = start({ topic: first });
  const date = new Date().toISOString().slice(0, 10);
  const words = body.split(/\s+/).filter(Boolean).length;
  mkdirSync(join(KIT, "scripts"), { recursive: true });
  writeFileSync(join(KIT, "scripts", `${date}-${s.slug}.md`),
    `# ${s.topic}\n\nStatus: LOCKED (your own script, pasted into ravyn, words unchanged)\nWords: ${words}\n\n## Script\n\n${body}\n`);
  return { ...s, words };
}

export function update(reel, patch) {
  const s = loadState(reel); if (!s) throw new Error(`no reel ${reel} in the wizard`);
  const before = status(reel);
  for (const k of ["topic", "style", "styleMode", "styleBrief", "boardOk", "built"]) if (k in patch) s[k] = patch[k];
  if (typeof s.topic === "string") s.topic = s.topic.trim().slice(0, 300);
  if (typeof s.style === "string" && !/^[\w-]{1,40}$/.test(s.style)) throw new Error("bad style");
  if (s.styleMode != null && !["pick", "auto", "describe", "reference"].includes(s.styleMode)) throw new Error("bad style choice");
  if (typeof s.styleBrief === "string") s.styleBrief = s.styleBrief.trim().slice(0, 800);
  if ("style" in patch && !("styleMode" in patch)) s.styleMode = "pick";   // a style card picked
  // the slug names the script and the project, so it only follows the topic until the script exists
  if ("topic" in patch && !before.steps.script && !before.project) s.slug = slugify(s.topic);
  return saveState(s);
}

/* what is done, read from the files on disk */
export function status(reel) {
  const s = loadState(reel); if (!s) return null;
  const dir = reelDir(reel);
  const script = (() => { try { return readdirSync(join(KIT, "scripts")).filter((f) => f.endsWith(`-${s.slug}.md`)).sort().pop() || null; } catch { return null; } })();
  const take = ["facecam.mp4", "facecam.mov", "facecam.m4v"].find((f) => existsSync(join(dir, f))) || null;
  const words = existsSync(join(dir, "words.js"));
  const project = listProjects().map((p) => p.id).find((id) => id.startsWith(`reel-${pad3(reel)}-`)) || null;
  const board = project && existsSync(join(REELS, "boards", `BOARD-${project}.html`)) ? `/reels/boards/BOARD-${project}.html` : null;
  const renders = project && existsSync(RENDERS) ? readdirSync(RENDERS).filter((f) => f.startsWith(project) && /\.mp4$/.test(f) && !/-test-/.test(f)) : [];
  const steps = {
    topic: !!s.topic,
    script: !!script,
    record: !!take,
    prepare: words && !!project,
    style: (s.styleMode || "pick") === "pick" ? !!s.style : s.styleMode === "auto" ? true : s.styleMode === "describe" ? !!s.styleBrief : !!(s.styleRef && existsSync(join(KIT, s.styleRef))),
    board: !!board,
    build: !!s.built,
    render: renders.length > 0,
  };
  const order = ["topic", "script", "record", "prepare", "style", "board", "build", "render"];
  // the script's last-changed time: when the agent edits it, the wizard sees a new value and reloads the text
  const scriptMtime = script ? statSync(join(KIT, "scripts", script)).mtimeMs : 0;
  // the reel's real name: the project's title once there is a project (it can outgrow the first topic)
  let title = s.topic; if (project) { try { title = (JSON.parse(readFileSync(join(PROJECTS, `${project}.json`), "utf8")).title || title).replace(/^Reel\s*\d+\s*·\s*/i, ""); } catch {} }
  return { ...s, title, script, scriptMtime, scriptUrl: script ? `/kit/scripts/${script}?v=${Math.round(scriptMtime)}` : null, take, project, board, renders: renders.map((f) => `/reels/renders/${f}`), steps, current: order.find((k) => !steps[k]) || "done" };
}

/* step 3: your take, streamed straight to disk (videos are big, so no JSON body) */
export function receiveTake(reel, ext, req) {
  return new Promise((ok, bad) => {
    if (!okReel(reel)) return bad(new Error("bad reel"));
    if (!/^(mp4|mov|m4v)$/i.test(ext)) return bad(new Error("send an .mp4, .mov or .m4v"));
    const dir = reelDir(reel); mkdirSync(dir, { recursive: true });
    const final = join(dir, `facecam.${ext.toLowerCase()}`), tmp = final + ".part";
    const out = createWriteStream(tmp);
    req.pipe(out);
    out.on("finish", () => {
      for (const e of ["mp4", "mov", "m4v"]) { const f = join(dir, `facecam.${e}`); if (f !== final && existsSync(f)) try { unlinkSync(f); } catch {} }
      try { if (existsSync(final)) unlinkSync(final); renameSync(tmp, final); ok({ file: final, size: statSync(final).size }); } catch (e) { bad(e); }
    });
    out.on("error", bad); req.on("error", (e) => { try { out.destroy(); unlinkSync(tmp); } catch {} bad(e); });
  });
}

/* the look from a reel you like: the file stays in breakdowns/ (on your machine, never shipped) */
export function receiveRef(reel, ext, req) {
  return new Promise((ok, bad) => {
    if (!okReel(reel)) return bad(new Error("bad reel"));
    if (!/^(mp4|mov|m4v|webm)$/i.test(ext)) return bad(new Error("send an .mp4, .mov or .webm"));
    const s = loadState(reel); if (!s) return bad(new Error(`no reel ${reel}`));
    const rel = `breakdowns/r${pad2(reel)}-reference`, dir = join(KIT, rel); mkdirSync(dir, { recursive: true });
    const final = join(dir, `reference.${ext.toLowerCase()}`), tmp = final + ".part";
    const out = createWriteStream(tmp);
    req.pipe(out);
    out.on("finish", () => {
      try {
        for (const e of ["mp4", "mov", "m4v", "webm"]) { const f = join(dir, `reference.${e}`); if (f !== final && existsSync(f)) unlinkSync(f); }
        if (existsSync(final)) unlinkSync(final); renameSync(tmp, final);
        saveState({ ...s, styleMode: "reference", styleRef: `${rel}/reference.${ext.toLowerCase()}` });
        ok({ file: final, size: statSync(final).size });
      } catch (e) { bad(e); }
    });
    out.on("error", bad); req.on("error", (e) => { try { out.destroy(); unlinkSync(tmp); } catch {} bad(e); });
  });
}

/* step 4: make the project once the words exist (the ingest itself runs as a job in the server) */
export function makeProject(reel) {
  const s = loadState(reel); if (!s) throw new Error(`no reel ${reel}`);
  const have = listProjects().map((p) => p.id).find((id) => id.startsWith(`reel-${pad3(reel)}-`));
  if (have) return { id: have, existed: true };
  const r = createProject({ reel, slug: s.slug, title: `Reel ${reel} · ${s.topic.slice(0, 60)}` });
  return { id: r.project.id, notes: r.notes };
}

/* how the board request says which look to use */
function lookAsk(st) {
  const take = `studio/assets/r${pad2(st.reel)}/`, save = `Then set "style" to that folder name in studio/projects/wizard/r${pad2(st.reel)}.json and tell me in one line which style it is and why.`;
  const shape = "Write it as styles/<short-name>/STYLE.md and rules.json in the same shape as styles/window/ (name it after what it does, not after anyone).";
  switch (st.styleMode) {
    case "auto": return `Pick the look yourself: read the script, look at my take in ${take}, and compare it with every style in styles/ (each STYLE.md and preview.png). Use the one that fits this reel best. If none fits, make a new style for it. ${shape} ${save}`;
    case "describe": return `Make a new style for this reel from my words: "${String(st.styleBrief || "").replace(/"/g, "'")}". ${shape} ${save}`;
    case "reference": return `Make a new style from a reel I like: run the video-breakdown skill on ${st.styleRef} and turn what it measures into a style. Learn its techniques only: never reuse its footage, frames, audio, logos, branding or face, and keep the reference file where it is. ${shape} ${save}`;
    default: return `Use the ${st.style} style (styles/${st.style}/STYLE.md).`;
  }
}

/* the requests the wizard sends to your agent, one per step */
export function prompts(reel) {
  const st = status(reel); if (!st) return {};
  const date = new Date().toISOString().slice(0, 10);
  return {
    findTopic: "Find me a topic for my next reel: run the topic radar, then give me your top 3 picks as a numbered list, one per line, in this exact form: 1. **<the topic in under 12 words>**: <why it works, one short sentence>",
    script: `Write a reel about: ${st.topic}. Use the reel-script skill. Save the locked script as scripts/${date}-${st.slug}.md (that exact name). Then tell me the hook line in one sentence.`,
    board: `Board for reel ${reel} (project ${st.project}). ${lookAsk(st)} Follow the reel-build skill up to the board and STOP there: fix the transcript against the script (${st.script ? "scripts/" + st.script : "the script"}), plan the scenes, run the cut, then make the board (studio/boards/BOARD-${st.project}.html). The cut places each scene's media and its planned move, nothing more: NO sound effects yet (Step 6, Sound, waits for my board notes and comes with Finish). Do not render. Tell me the board is ready in one line.`,
    // "Make it again": a NEW board, fresh ideas, not a new photo of the same one
    boardNew: `Make a NEW board for reel ${reel} (project ${st.project}). I want a better one, not the same one again. Re-plan every scene from the script (${st.script ? "scripts/" + st.script : "the script"}) with fresh visual ideas: for each scene, a better picture, layout or move wherever one exists (real media first: the real person, logo, site or app), and only keep a scene as it is when it is already the strongest version. Keep my words and their timing. Use the ${st.style} style (styles/${st.style}/STYLE.md). Run the cut again WITHOUT sound effects (they come back when I press Finish; ravyn keeps my old board in studio/boards/history/), make the board (studio/boards/BOARD-${st.project}.html) and look at every frame. Do not render. Then tell me, one line per scene you changed, what is different.`,
    boardNotes: (notes) => `My notes on the board for reel ${reel} (project ${st.project}):\n${notes}\nApply every note, run the cut again and rebuild the board.${st.steps.build ? " The reel is already finished: keep its moves and sound effects, and redo the sounds only for the scenes you change." : " No sound effects yet (they come with Finish)."} Do not render. Tell me what changed, one line per note.`,
    build: `The board for reel ${reel} (project ${st.project}) is approved. Finish the build with the reel-build skill: everything after the board (the sound effects too, Step 6), including the checks and a 3-second test render of the hardest moment. Do NOT render the full reel. Tell me in two lines what to look at first.`,
  };
}
