// The Rules screen: pick the style for new reels, switch king rules and style rules on or off,
// see your taste rules. Save writes rules/switches.json and rules/active.md (lib/rules.mjs), which
// every agent reads before it builds or edits.
import { bus, api } from "/ui/state.js";
import { $, el } from "/ui/util.js";

let data = null, style = "window", off = new Set();

const toggle = (key, rule, why) => {
  const input = el("input", { type: "checkbox" }); input.checked = !off.has(key);
  input.onchange = () => { input.checked ? off.delete(key) : off.add(key); count(); };
  return el("label", { class: "rl-row" + (why ? "" : " short") }, el("span", { class: "rl-switch" }, input, el("i")),
    el("div", {}, el("div", { text: rule }), why ? el("div", { class: "dim", text: why }) : null));
};

function count() {
  const s = data.styles.find((x) => x.id === style);
  const keys = [...data.king.map((r) => `king:${r.id}`), ...(s ? s.rules.map((r) => `${s.id}:${r.id}`) : [])];
  const n = keys.filter((k) => !off.has(k)).length;
  $("#rlCount").textContent = `${n} of ${keys.length} rules on`;
}

function paintStyles() {
  const grid = $("#rlStyles"); grid.textContent = "";
  for (const s of data.styles) {
    grid.append(el("button", { class: "rl-style" + (s.id === style ? " on" : ""), title: s.blurb, onclick: () => { style = s.id; paintStyles(); paintRules(); } },
      s.preview ? el("img", { src: s.preview, alt: "", loading: "lazy" }) : el("div", { class: "rl-noimg" }),
      el("b", { text: s.name.charAt(0) + s.name.slice(1).toLowerCase() })));
  }
}

function paintRules() {
  const box = $("#rlRules"); box.textContent = "";
  const s = data.styles.find((x) => x.id === style);
  // king rules, grouped
  box.append(el("h4", {}, document.createTextNode("King rules "), el("span", { class: "dim", text: "· every reel, every style" })));
  const groups = [...new Set(data.king.map((r) => r.group || "Other"))];
  for (const g of groups) {
    box.append(el("div", { class: "rl-group", text: g }));
    for (const r of data.king.filter((x) => (x.group || "Other") === g)) box.append(toggle(`king:${r.id}`, r.rule, r.why));
  }
  if (s) {
    box.append(el("h4", {}, document.createTextNode(`${s.name.charAt(0) + s.name.slice(1).toLowerCase()} rules `), el("span", { class: "dim", text: "· this style only" })));
    if (s.blurb) box.append(el("p", { class: "dim rl-blurb", text: s.blurb }));
    for (const r of s.rules) box.append(toggle(`${s.id}:${r.id}`, r.rule));
  }
  box.append(el("h4", {}, document.createTextNode("My taste "), el("span", { class: "dim", text: "· always on, beats everything above" })));
  if (data.taste.length) for (const t of data.taste) box.append(el("div", { class: "rl-taste", text: t }));
  else box.append(el("p", { class: "dim", text: "No taste rules yet. React to your reels (\"too slow\", \"love this\") and your agent turns it into a rule you approve." }));
  count();
}

async function open() {
  try { data = await api("/api/rules"); } catch (e) { return bus.emit("toast", { text: e.message, bad: true }); }
  style = data.switches.style; off = new Set(data.switches.off);
  paintStyles(); paintRules();
  $("#dlgRules").showModal();
  $("#rlStyles .on")?.scrollIntoView({ block: "nearest" });
}

export function initRules() {
  $("#btnRules").onclick = open;
  $("#rlAllOn").onclick = () => { off.clear(); paintRules(); };
  $("#rlCancel").onclick = () => $("#dlgRules").close();
  $("#rlSave").onclick = async () => {
    try {
      await api("/api/rules", { style, off: [...off] });
      $("#dlgRules").close();
      bus.emit("toast", { text: "Rules saved. Your agent follows them from the next request." });
    } catch (e) { bus.emit("toast", { text: e.message, bad: true }); }
  };
  bus.on("open-rules", open);
}
