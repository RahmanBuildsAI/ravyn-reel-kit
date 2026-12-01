// "ravyn 2.1 is out": a bar under the top bar when a newer version exists (checked once a day when
// ravyn opens, or now with Check for updates in the gear menu). Nothing changes until you press
// Update now: then ravyn gets it (lib/update.mjs), keeps a backup, restarts and reloads this page.
import { S, bus, api } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { agentBusy } from "/ui/agent.js";

const SKIP = "ravyn.update.later";   // the version you said Later to
let info = null;

function bar() {
  $("#updateBar")?.remove();
  if (!info?.available) return;
  let later = null; try { later = localStorage.getItem(SKIP); } catch {}
  if (later && later === String(info.latest)) return;
  const b = el("div", { id: "updateBar" },
    el("span", { class: "gem" }),
    el("b", { text: info.how === "git" ? "A new ravyn is ready" : `ravyn ${info.latest} is out` }),
    el("span", { class: "dim", text: info.how === "git" ? `${info.behind || 1} change${info.behind > 1 ? "s" : ""} since yours` : `you have ${info.current}` }),
    el("button", { class: "primary", text: "Update now", onclick: go }),
    info.notes ? el("button", { class: "quiet", text: "What's new", onclick: notes }) : null,
    el("button", { class: "quiet", text: "Later", onclick: () => { try { localStorage.setItem(SKIP, String(info.latest)); } catch {} b.remove(); } }));
  $("#top").after(b);
}

function notes() {
  const d = el("dialog", { class: "upd-notes" },
    el("h3", { text: info.name || (info.how === "git" ? "What's new" : `What's new in ravyn ${info.latest}`) }),
    el("pre", { text: info.notes || "No notes for this one." }),
    el("div", { class: "row" }, el("span", { class: "spacer" }), el("button", { class: "quiet", text: "Close", onclick: () => d.close() }), el("button", { class: "primary", text: "Update now", onclick: () => { d.close(); go(); } })));
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
}

async function go() {
  if (agentBusy()) return bus.emit("toast", { text: "Your agent is still working. Update when it's done.", bad: true });
  if (!confirm("Update ravyn now?\n\nYour reels, scripts, recordings, CLAUDE.md and taste rules are never touched. The old files are kept as a backup. ravyn restarts by itself.")) return;
  const b = $("#updateBar"); if (b) { b.textContent = ""; b.append(el("span", { class: "upd-spin" }), el("b", { text: "Updating ravyn… don't close this window" })); }
  let r;
  try { r = await api("/api/update/apply", {}); }
  catch (e) { if (b) { b.textContent = ""; b.append(el("b", { text: "The update didn't work: " }), el("span", { text: e.message })); } return; }
  if (r.nothing) { b?.remove(); return bus.emit("toast", { text: "You already have the newest ravyn." }); }
  if (b) { b.textContent = ""; b.append(el("span", { class: "upd-spin" }), el("b", { text: "Updated. Starting the new version…" })); }
  // the server restarts itself; wait for it, then load the new page
  const t0 = Date.now();
  await new Promise((ok) => setTimeout(ok, 1500));
  while (Date.now() - t0 < 60000) {
    try { const s = await fetch("/api/state", { cache: "no-store" }); if (s.ok) { location.reload(); return; } } catch {}
    await new Promise((ok) => setTimeout(ok, 700));
  }
  if (b) { b.textContent = ""; b.append(el("b", { text: "Updated. Start ravyn again to use the new version." })); }
}

/* the gear menu's Check for updates */
export async function checkNow() {
  bus.emit("toast", { text: "Checking for updates…" });
  try { info = await api("/api/update?fresh=1"); } catch (e) { return bus.emit("toast", { text: e.message, bad: true }); }
  if (info.error) return bus.emit("toast", { text: `Couldn't check: ${info.error}`, bad: true });
  if (!info.available) return bus.emit("toast", { text: `You have the newest ravyn (${info.current}).` });
  try { localStorage.removeItem(SKIP); } catch {}
  bar();
}
export const version = () => info?.current || "";

/* a new board (made by your agent, the Board button or a terminal): say so, one click opens it */
let boardSeen = {};
function boardBar(d) {
  if (!S.project || d.id !== S.project.id) return;
  if (boardSeen[d.id] && d.mtime - boardSeen[d.id] < 3000) return; boardSeen[d.id] = d.mtime;
  const wiz = $("#dlgWizard");
  if (wiz?.open && wiz.querySelector(".wz-board")) return;   // the board is on screen already: it updates itself
  $("#boardBar")?.remove();
  const b = el("div", { id: "boardBar" },
    el("span", { class: "gem" }), el("b", { text: "Your new board is ready" }), el("span", { class: "dim", text: "one still per scene, for your notes" }),
    el("button", { class: "primary", text: "Open the board", onclick: () => { b.remove(); bus.emit("open-wizard", { reel: S.project?.reel, view: "board" }); } }),
    el("button", { class: "quiet", text: "✕", title: "hide", onclick: () => b.remove() }));
  ($("#updateBar") || $("#top")).after(b);
}

export function initUpdate() {
  bus.on("board-ready", boardBar);
  // once a day at most (the server remembers when it last asked), a few seconds after ravyn opens
  setTimeout(async () => { try { info = await api("/api/update"); bar(); } catch {} }, 4000);
}
