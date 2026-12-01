// While your agent rebuilds the reel you have open, the things a rebuild would wipe are paused:
// new notes, note changes, scene good / not right, and edits in the Advanced editor. Watching,
// playing, scrubbing and switching views stay open. A bar says why; it all opens again the moment
// the agent finishes. (The checks live in state.js commit/live/undo/redo and notes.js; this file
// only decides when the lock is on.)
import { S, bus, api } from "/ui/state.js";
import { $, el } from "/ui/util.js";
import { notes } from "/ui/notes.js";
import { queuedFor } from "/ui/agent.js";

let pollTimer = 0, agentName = "Your agent";

function paint() {
  document.body.classList.toggle("locked", !!S.locked);
  $("#lockBar")?.remove();
  if (!S.locked) return;
  if (S.noteMode) { try { notes.disarm(); } catch {} }   // a note being placed: cancel it
  const bar = el("div", { id: "lockBar" },
    el("span", { class: "upd-spin" }),
    el("b", { text: `${agentName} is rebuilding this reel` }),
    el("span", { class: "dim", text: "Notes and edits are paused so nothing you add gets wiped. Watch and play all you like: it all opens again when it's done." }));
  ($("#boardBar") || $("#updateBar") || $("#top")).after(bar);
}
function set(on) {
  const was = !!S.locked; S.locked = !!on;
  if (was === S.locked) return;
  paint();
  clearInterval(pollTimer);
  // never stuck: while locked, ask every few seconds whether the agent is really still working on it
  if (S.locked) pollTimer = setInterval(check, 4000);
  else bus.emit("toast", { text: "Your agent is done: notes and edits are open again." });
}
async function check() {
  if (!S.project) return set(false);
  try {
    const r = await api("/api/agent");
    const name = r.agents?.[r.agent]?.name; if (name) agentName = name;
    set((!!r.running && r.runningProject === S.project.id) || (queuedFor(S.project.id) && !!r.running));
  } catch { /* the server is restarting: keep what we have, the next check decides */ }
}

export function initLock() {
  S.locked = false;
  bus.on("agent-event", (d) => {
    if (!S.project || d.project !== S.project.id) return;
    if (d.kind === "start") set(true);
    if (d.kind === "done") set(queuedFor(S.project.id));   // the next queued message starts right after
  });
  bus.on("project", (o) => { if (o?.reason === "load") check(); });
  setTimeout(check, 800);
}
