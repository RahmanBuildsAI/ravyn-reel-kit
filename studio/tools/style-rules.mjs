// Turn each style's "Checklist before you render" (or "before you post") into styles/<name>/rules.json,
// so its rules show up as switches in ravyn > Rules.
//   node tools/style-rules.mjs            every style that has no rules.json yet
//   node tools/style-rules.mjs <name>     one style (rewrites its rules.json)
//   node tools/style-rules.mjs --all      every style (rewrites them all; switches you saved stay valid
//                                         as long as the checklist lines keep their wording)
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const STYLES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "styles");
const args = process.argv.slice(2);
const all = args.includes("--all"), only = args.find((a) => !a.startsWith("--"));

for (const s of readdirSync(STYLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
  if (only && s !== only) continue;
  const spec = join(STYLES, s, "STYLE.md"), out = join(STYLES, s, "rules.json");
  if (!existsSync(spec)) continue;
  if (!only && !all && existsSync(out)) continue;
  const lines = readFileSync(spec, "utf8").split(/\r?\n/);
  const name = (lines.find((l) => /^# /.test(l)) || s).replace(/^# (Style:\s*)?/i, "").trim();
  const at = lines.findIndex((l) => /^## Checklist/i.test(l));
  if (at < 0) { console.log(`${s}: no "## Checklist" section in STYLE.md, skipped`); continue; }
  const rules = [], seen = new Set();
  for (let k = at + 1; k < lines.length && !/^## /.test(lines[k]); k++) {
    const m = lines[k].match(/^- \[ \] (.+)/); if (!m) continue;
    let id = m[1].toLowerCase().replace(/`[^`]*`/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 5).join("-") || "rule";
    while (seen.has(id)) id += "-2";
    seen.add(id); rules.push({ id, rule: m[1].trim() });
  }
  writeFileSync(out, JSON.stringify({ style: s, name, about: "From the checklist in STYLE.md. Switch any of these off in ravyn > Rules.", rules }, null, 2) + "\n");
  console.log(`${s}: ${rules.length} rules -> styles/${s}/rules.json`);
}
