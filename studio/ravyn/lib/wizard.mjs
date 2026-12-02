// The new-reel wizard: one reel from topic to render, step by step. Each step knows it is done by
// looking at the files the step makes, so it works no matter who did the step (the wizard, the
// agent, or you by hand). The wizard's own memory is one small file per reel:
//   studio/projects/wizard/rNN.json   { reel, topic, slug, style, styleMode, styleBrief, styleRef, look, lookOk, boardOk, built, source, brief }
// source "footage": a reel that starts from your clips, with no script (lib/footage.mjs).
// look: which of the 3 looks you picked (assets/rNN/looks/looks.json, made by your agent before the board).
// The look (styleMode): "pick" one of styles/, "auto" (your agent picks from the script and the take,
// or makes a new one), "describe" (a new style from your words, styleBrief) or "reference" (a new
// style measured from a reel you like, styleRef, with the video-breakdown skill).
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, statSync, createWriteStream, unlinkSync, renameSync } from "node:fs";
import { join } from "node:path";
import { KIT } from "./agent.mjs";
import { REELS, PROJECTS, RENDERS, createProject, listProjects, readWords } from "./node-ops.mjs";
import { loadSwitches } from "./rules.mjs";
import * as F from "./footage.mjs";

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

/* "I have footage": no script, no topic. The reel gets its name from what you say in it */
export function startWithFootage({ brief } = {}) {
  const s = start({ topic: "My footage" });
  return saveState({ ...s, slug: "my-footage", source: "footage", brief: String(brief || "").trim().slice(0, 600) });
}

/* the 3 looks your agent made from your own footage, ready to show */
export function looksOf(reel) {
  const dir = join(reelDir(reel), "looks");
  let j; try { j = JSON.parse(readFileSync(join(dir, "looks.json"), "utf8")); } catch { return null; }
  const looks = (Array.isArray(j.looks) ? j.looks : []).map((l) => {
    const frames = (Array.isArray(l.frames) ? l.frames : []).filter((f) => /^[\w-]+\.(png|jpg)$/i.test(f) && existsSync(join(dir, f))).slice(0, 3)
      .map((f) => `/reels/assets/r${pad2(reel)}/looks/${f}?v=${Math.round(statSync(join(dir, f)).mtimeMs)}`);
    return { id: String(l.id || ""), name: String(l.name || l.id || "Look").slice(0, 40), blurb: String(l.blurb || "").slice(0, 140), style: /^[\w-]{1,40}$/.test(l.style || "") ? l.style : null, frames };
  }).filter((l) => /^[\w-]{1,40}$/.test(l.id) && l.frames.length === 3).slice(0, 4);
  return looks.length ? { looks, lines: (Array.isArray(j.moments) ? j.moments : []).slice(0, 3).map((m) => String(m?.line || "").slice(0, 120)) } : null;
}
export function pickLook(reel, id) {
  const s = loadState(reel); if (!s) throw new Error(`no reel ${reel} in the wizard`);
  const l = looksOf(reel)?.looks.find((x) => x.id === id); if (!l) throw new Error("that look is gone: make the looks again");
  if (l.style && existsSync(join(KIT, "styles", l.style, "STYLE.md"))) s.style = l.style;
  return saveState({ ...s, styleMode: "look", look: id, lookOk: true });
}

export function update(reel, patch) {
  const s = loadState(reel); if (!s) throw new Error(`no reel ${reel} in the wizard`);
  const before = status(reel);
  for (const k of ["topic", "style", "styleMode", "styleBrief", "lookOk", "boardOk", "built"]) if (k in patch) s[k] = patch[k];
  if (typeof patch.brief === "string") s.brief = patch.brief.trim().slice(0, 600);
  if (typeof s.topic === "string") s.topic = s.topic.trim().slice(0, 300);
  if (typeof s.style === "string" && !/^[\w-]{1,40}$/.test(s.style)) throw new Error("bad style");
  if (s.styleMode != null && !["pick", "auto", "describe", "reference", "look"].includes(s.styleMode)) throw new Error("bad style choice");
  if (typeof s.styleBrief === "string") s.styleBrief = s.styleBrief.trim().slice(0, 800);
  if ("style" in patch && !("styleMode" in patch)) s.styleMode = "pick";   // a style card picked
  // the slug names the script and the project, so it only follows the topic until the script exists
  if ("topic" in patch && s.source !== "footage" && !before.steps.script && !before.project) s.slug = slugify(s.topic);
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
  const fromFootage = s.source === "footage";
  const footage = F.list(reel).items, talking = footage.some((i) => i.folder === "Talking clips");
  const lookSet = (s.styleMode || "pick") === "pick" ? !!s.style : ["auto", "look"].includes(s.styleMode) ? true : s.styleMode === "describe" ? !!s.styleBrief : !!(s.styleRef && existsSync(join(KIT, s.styleRef)));
  const steps = {
    topic: !!s.topic,
    script: fromFootage || !!script,
    record: fromFootage || !!take,
    footage: !fromFootage || footage.length > 0,
    prepare: !!project && (words || (fromFootage && !talking)),
    style: !!board || (!!s.lookOk && lookSet),
    board: !!board,
    build: !!s.built,
    render: renders.length > 0,
  };
  let rough = null;
  if (fromFootage) try { const r = JSON.parse(readFileSync(join(dir, "roughcut.json"), "utf8")); rough = { before: r.before, after: r.after, pauses: r.pauses, retakes: r.retakes.map((x) => x.text), kept: r.kept }; } catch {}
  const order = fromFootage ? ["footage", "prepare", "style", "board", "build", "render"] : ["topic", "script", "record", "prepare", "style", "board", "build", "render"];
  // the script's last-changed time: when the agent edits it, the wizard sees a new value and reloads the text
  const scriptMtime = script ? statSync(join(KIT, "scripts", script)).mtimeMs : 0;
  // the reel's real name: the project's title once there is a project (it can outgrow the first topic)
  let title = s.topic; if (project) { try { title = (JSON.parse(readFileSync(join(PROJECTS, `${project}.json`), "utf8")).title || title).replace(/^Reel\s*\d+\s*·\s*/i, ""); } catch {} }
  return { ...s, title, talking, footageCount: footage.length, listening: F.busyListening(reel), rough, looks: board ? null : looksOf(reel), script, scriptMtime, scriptUrl: script ? `/kit/scripts/${script}?v=${Math.round(scriptMtime)}` : null, take, project, board, renders: renders.map((f) => `/reels/renders/${f}`), steps, current: order.find((k) => !steps[k]) || "done" };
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
export function makeProject(reel, { redo = false } = {}) {
  const s = loadState(reel); if (!s) throw new Error(`no reel ${reel}`);
  const have = listProjects().map((p) => p.id).find((id) => id.startsWith(`reel-${pad3(reel)}-`));
  if (have && redo && !existsSync(join(REELS, "boards", `BOARD-${have}.html`))) {
    // prepared again before there is a board: the old project is kept, out of the way
    const old = join(REELS, ".ravyn", "old"); mkdirSync(old, { recursive: true });
    renameSync(join(PROJECTS, `${have}.json`), join(old, `${have}-${Date.now()}.json`));
  } else if (have) return { id: have, existed: true };
  if (s.source === "footage" && s.topic === "My footage") {
    const said = (readWords(reel) || []).slice(0, 8).map((w) => w.text).join(" ").replace(/[.,!?;:]+$/, "");
    if (said) { s.topic = said; saveState(s); }
  }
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
    case "look": {
      const l = looksOf(st.reel)?.looks.find((x) => x.id === st.look), f = `studio/assets/r${pad2(st.reel)}/looks/`;
      return `I picked the look "${l?.name || st.look}" from the looks you made: its frames are in ${f} (looks.json, id "${st.look}"). Match those frames: same layout, type, colours and caption style.${l?.style ? ` It is based on styles/${l.style}/STYLE.md.` : ` It has no style folder yet, so write it as one first. ${shape} ${save}`}`;
    }
    default: return `Use the ${st.style} style (styles/${st.style}/STYLE.md).`;
  }
}

/* the requests the wizard sends to your agent, one per step */
export function prompts(reel) {
  const st = status(reel); if (!st) return {};
  const date = new Date().toISOString().slice(0, 10);
  const src = st.source === "footage", nn = pad2(reel), fb = F.brief(reel);
  const said = st.script ? "scripts/" + st.script : "the script";
  const media = fb ? ` ${fb}` : "";
  const wish = st.brief ? ` What I asked for: "${st.brief.replace(/"/g, "'")}".` : "";
  // no script: what was said IS the script; no talking: the pictures (or the music) lead
  const how = !src ? `fix the transcript against ${said}, plan the scenes`
    : st.talking ? `there is NO script, what I say in the take is the script: keep my words as I said them in studio/assets/r${nn}/transcript.txt, fix only names you are sure of, and list the ones you are not sure of. ravyn already took out pauses and clear retakes (roughcut.json). If a whole line is still said twice, or I asked for something shorter, run node tools/footage-prep.mjs ${reel} --drop <seconds from takes-words.json> BEFORE planning, then in the project replace the words and the cut markers and set the new length. Plan the scenes`
    : `there is NO talking and no script. Cut it from my footage: copy ravyn/build-template-footage.mjs to assets/r${nn}/cut.mjs, pick the best moments, and time them on the music when there is any (node tools/beats.mjs <song>) or on the action when there is not. Plan the scenes`;
  const looksRules = `For each look write one small HTML page per moment (1080x1920, fonts from studio/fonts/) and shoot it from the studio folder with node tools/shoot.mjs <file> --size 1080x1920 --out assets/r${nn}/looks. Use real frames of my footage (ffmpeg -ss), in the exact layout, type and colours of the style. Look at all the pictures yourself and fix anything cut off, unreadable or covering a face. Then write studio/assets/r${nn}/looks/looks.json, last, in this shape: {"moments":[{"t":0,"line":"words said there, or what happens"} x3],"looks":[{"id":"a","name":"2 words","blurb":"one short plain line","style":"<folder in styles/, or null for a new mix>","frames":["a1.png","a2.png","a3.png"]}]}. Do not build a board, do not touch the project, do not render. Then say "Your looks are ready."`;
  return {
    looks: `Show me 3 looks for reel ${reel} before any board. Pick 3 different moments from ${src && !st.talking ? "my footage" : `studio/assets/r${nn}/facecam-fix.mp4 (an opening line, a key line, and one near the end)`}. Make the SAME 3 moments in 3 clearly different looks, 9 pictures in all. Choose the 3 looks from styles/ (read each STYLE.md) that fit this reel best.${wish}${media} ${looksRules}`,
    looksMore: `Show me 3 DIFFERENT looks for reel ${reel}: same moments as studio/assets/r${nn}/looks/looks.json, none of the looks in it, and replace its looks with the new 3. Use new file names for the pictures.${wish} ${looksRules}`,
    looksMix: (ask) => `I want a mix for reel ${reel}: "${String(ask).replace(/"/g, "'")}". Make it as one more look on the same 3 moments in studio/assets/r${nn}/looks/looks.json. Put it FIRST in "looks" with "style": null, keep at most 3 of the others, use new file names. ${looksRules}`,
    findTopic: "Find me a topic for my next reel: run the topic radar, then give me your top 3 picks as a numbered list, one per line, in this exact form: 1. **<the topic in under 12 words>**: <why it works, one short sentence>",
    script: `Write a reel about: ${st.topic}. Use the reel-script skill. Save the locked script as scripts/${date}-${st.slug}.md (that exact name). Then tell me the hook line in one sentence.`,
    board: `Board for reel ${reel} (project ${st.project}). ${lookAsk(st)} Follow the reel-build skill up to the board and STOP there.${wish}${media} Now: ${how}, run the cut, then make the board (studio/boards/BOARD-${st.project}.html). The cut places each scene's media and its planned move, nothing more: NO sound effects yet (Step 6, Sound, waits for my board notes and comes with Finish). Do not render. Tell me the board is ready in one line.`,
    // "Make it again": a NEW board, fresh ideas, not a new photo of the same one
    boardNew: `Make a NEW board for reel ${reel} (project ${st.project}). I want a better one, not the same one again. Re-plan every scene from ${src ? (st.talking ? "what I say in the take (there is no script)" : "my footage (there is no talking)") : said} with fresh visual ideas: for each scene, a better picture, layout or move wherever one exists (real media first: the real person, logo, site or app), and only keep a scene as it is when it is already the strongest version. Keep my words and their timing. ${st.styleMode === "look" ? lookAsk(st) : `Use the ${st.style} style (styles/${st.style}/STYLE.md).`}${media} Run the cut again WITHOUT sound effects (they come back when I press Finish; ravyn keeps my old board in studio/boards/history/), make the board (studio/boards/BOARD-${st.project}.html) and look at every frame. Do not render. Then tell me, one line per scene you changed, what is different.`,
    boardNotes: (notes) => `My notes on the board for reel ${reel} (project ${st.project}):\n${notes}\nApply every note, run the cut again and rebuild the board.${st.steps.build ? " The reel is already finished: keep its moves and sound effects, and redo the sounds only for the scenes you change." : " No sound effects yet (they come with Finish)."} Do not render. Tell me what changed, one line per note.`,
    build: `The board for reel ${reel} (project ${st.project}) is approved. Finish the build with the reel-build skill: everything after the board (the sound effects too, Step 6), including the checks and a 3-second test render of the hardest moment. Do NOT render the full reel. Tell me in two lines what to look at first.`,
  };
}
