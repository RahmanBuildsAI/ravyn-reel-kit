// The rules engine: what the agent must follow, switched on and off from ravyn > Rules.
//   rules/king.json            king rules: the craft floor for every style
//   styles/<id>/rules.json     each style's own rules (from its STYLE.md checklist)
//   rules/TASTE.md             your confirmed taste: beats everything, never switched off here
//   rules/switches.json        your choices: the style for new reels + which rules are off (written by ravyn)
//   rules/active.md            the result, in plain words, for the agent (written by ravyn)
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { KIT } from "./agent.mjs";

const RULES = join(KIT, "rules"), STYLES = join(KIT, "styles");
const SWITCHES = join(RULES, "switches.json"), ACTIVE = join(RULES, "active.md");
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };

/* the default style named in CLAUDE.md ("My default style: `window`") */
function claudeDefaultStyle() {
  try { const m = readFileSync(join(KIT, "CLAUDE.md"), "utf8").match(/default style:\*\*\s*`([\w-]+)`/i); return m ? m[1] : "window"; } catch { return "window"; }
}

export function listStyles() {
  if (!existsSync(STYLES)) return [];
  return readdirSync(STYLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const j = readJson(join(STYLES, d.name, "rules.json"), null);
    if (!j) return null;
    let blurb = "";
    try { // the first plain paragraph of STYLE.md, as the one-line description
      const md = readFileSync(join(STYLES, d.name, "STYLE.md"), "utf8").split(/\r?\n/);
      blurb = (md.find((l, i) => i > 0 && l.trim() && !/^[#>|!-]/.test(l.trim())) || "").replace(/\*\*/g, "").trim();
    } catch {}
    return { id: d.name, name: j.name || d.name, blurb, preview: existsSync(join(STYLES, d.name, "preview.png")) ? `/kit/styles/${d.name}/preview.png` : null, rules: j.rules || [] };
  }).filter(Boolean);
}

/* the headings of TASTE.md, so the panel can show them (read-only: they change through taste-learn) */
export function tasteRules() {
  try {
    const md = readFileSync(join(RULES, "TASTE.md"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
    return md.split(/\r?\n/).filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim()).filter((t) => !/^example/i.test(t));
  } catch { return []; }
}

export function loadSwitches() {
  const s = readJson(SWITCHES, {});
  return { style: s.style || claudeDefaultStyle(), off: Array.isArray(s.off) ? s.off : [] };
}

export function loadAll() {
  const king = readJson(join(RULES, "king.json"), { rules: [] });
  return { king: king.rules || [], styles: listStyles(), taste: tasteRules(), switches: loadSwitches() };
}

/* save the choices and write rules/active.md. Ids are namespaced: king:<id>, <style>:<id> */
export function saveSwitches({ style, off }) {
  const all = loadAll();
  const st = all.styles.find((s) => s.id === style) ? style : all.switches.style;
  const valid = new Set([...all.king.map((r) => `king:${r.id}`), ...all.styles.flatMap((s) => s.rules.map((r) => `${s.id}:${r.id}`))]);
  const sw = { style: st, off: [...new Set((off || []).filter((x) => valid.has(x)))].sort() };
  mkdirSync(RULES, { recursive: true });
  writeFileSync(SWITCHES, JSON.stringify(sw, null, 2) + "\n");
  writeFileSync(ACTIVE, renderActive({ ...all, switches: sw }));
  return sw;
}

function renderActive({ king, styles, taste, switches }) {
  const off = new Set(switches.off);
  const style = styles.find((s) => s.id === switches.style);
  const on = (list, ns) => list.filter((r) => !off.has(`${ns}:${r.id}`));
  const offL = (list, ns) => list.filter((r) => off.has(`${ns}:${r.id}`));
  const L = [
    "# Active rules",
    "",
    "Written by ravyn (ravyn > Rules). Do not edit by hand: change the switches in ravyn and this file is rewritten.",
    "Order of authority: rules/TASTE.md first, then these switches, then the docs.",
    "",
    `## Style for new reels: ${style ? style.name : switches.style}`,
    "",
    `Read \`styles/${switches.style}/STYLE.md\` before building. A reel can use another style when I ask for it by name.`,
    "",
    "## King rules (every reel, every style)",
    "",
    ...on(king, "king").map((r) => `- ${r.rule}`),
    "",
  ];
  if (style) L.push(`## ${style.name} rules`, "", ...on(style.rules, style.id).map((r) => `- ${r.rule}`), "");
  const offs = [...offL(king, "king"), ...(style ? offL(style.rules, style.id) : [])];
  if (offs.length) L.push("## Switched OFF by me (do not apply these, even where the docs say so)", "", ...offs.map((r) => `- ${r.rule}`), "");
  L.push("## My taste", "", taste.length ? `rules/TASTE.md holds ${taste.length} confirmed rule(s); they beat everything above:` : "rules/TASTE.md has no confirmed rules yet.", ...taste.map((t) => `- ${t}`), "");
  return L.join("\n");
}
