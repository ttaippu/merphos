"use strict";
// Merphos notebook UI. The Python side owns the data; this file only draws it and forwards actions.

const $ = (sel, root = document) => root.querySelector(sel);
const nb = $("#nb");
const cells = new Map();       // id -> {el, editor, data}
let order = [];                // ids in display order
let focusedId = null;
let lastDeleted = null;        // {index, cell} restorable with Cmd+Z until the next edit
let status = "starting";
const MAX_LINES = 200;

const call = (name, ...args) => window.pywebview.api[name](...args).catch(() => null);
const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// ---------------------------------------------------------------- building cells
function makeCell(data, atIndex) {
  const el = document.createElement("section");
  el.className = "cell";
  el.dataset.id = data.id;
  el.innerHTML = `
    <div class="gutter">
      <button class="run" tabindex="-1" title="Run (⌘↩)"><span>▶</span></button>
      <button class="del" tabindex="-1" title="Delete cell (⌘⇧⌫)" aria-label="Delete cell"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9h6.6L12 4M6.5 6.5v4M9.5 6.5v4"/></svg></button>
    </div>
    <div class="body"><div class="editor"></div><div class="output" hidden></div></div>`;
  const adder = document.createElement("div");
  adder.className = "adder";
  adder.innerHTML = `<button tabindex="-1">+ Code</button>`;

  const rec = { el, adder, data };
  let t = null;
  rec.editor = MLabCM.createEditor($(".editor", el), {
    doc: data.source,
    onChange: (doc) => {
      lastDeleted = null;
      rec.data.source = doc;
      clearTimeout(t);
      t = setTimeout(() => call("set_source", data.id, doc), 50);
    },
    onBlur: () => { clearTimeout(t); call("set_source", data.id, rec.editor.getDoc()); },
    onUpAtTop: () => { const i = order.indexOf(data.id); if (i > 0) { focusCell(order[i - 1], "end"); return true; } return false; },
    onDownAtBottom: () => { const i = order.indexOf(data.id); if (i < order.length - 1) { focusCell(order[i + 1], "start"); return true; } return false; },
  });
  $(".editor", el).addEventListener("focusin", () => setFocus(data.id));
  $(".run", el).addEventListener("click", () => runCell(data.id));
  $(".del", el).addEventListener("click", () => deleteCell(data.id));
  $("button", adder).addEventListener("click", () => addCell(order.indexOf(data.id) + 1, true));

  // each cell is followed by its "+ Code" divider
  const before = atIndex < order.length ? cells.get(order[atIndex]).el : null;
  nb.insertBefore(el, before);
  nb.insertBefore(adder, before);
  cells.set(data.id, rec);
  order.splice(atIndex, 0, data.id);
  paint(rec);
  return rec;
}

function setFocus(id) {
  if (focusedId && cells.has(focusedId)) cells.get(focusedId).el.classList.remove("focus");
  focusedId = id;
  cells.get(id)?.el.classList.add("focus");
}
function focusCell(id, where = "end") { const c = cells.get(id); if (c) { c.editor.focus(where); c.el.scrollIntoView({ block: "nearest" }); } }

// ---------------------------------------------------------------- drawing outputs
function paint(rec) {
  const { el, data } = rec;
  el.classList.toggle("running", data.state === "running");
  el.classList.toggle("queued", data.state === "queued");
  const box = $(".output", el);
  const out = data.out;
  if (!out) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.classList.toggle("stale", !!data.stale);
  const parts = [];
  if (out.text) parts.push(textBlock(out.text));
  for (const src of out.images || []) {
    const img = new Image();
    img.src = src;
    img.onload = () => { img.style.width = Math.round(img.naturalWidth / 2) + "px"; };  // saved at 2x for sharpness
    parts.push(img);
  }
  for (const w of out.warnings || []) parts.push(line("warn", w));
  if (out.error) {
    parts.push(line("err", out.error));
    const b = document.createElement("button");
    b.className = "askerr";
    b.textContent = "Ask Claude";
    b.onclick = () => askClaude("Why does this cell give this error, and how do I fix it?", data.id);
    parts.push(b);
  }
  box.replaceChildren(...parts);
}
function line(cls, text) { const d = document.createElement("div"); d.className = cls; d.textContent = text; return d; }
function textBlock(text) {
  const pre = document.createElement("pre");
  const lines = text.split("\n");
  if (lines.length <= MAX_LINES) { pre.textContent = text; return pre; }
  const wrap = document.createElement("div");
  pre.textContent = lines.slice(0, MAX_LINES).join("\n");
  const more = document.createElement("button");
  more.className = "more";
  more.textContent = `Show ${lines.length - MAX_LINES} more lines`;
  more.onclick = () => { pre.textContent = text; more.remove(); };
  wrap.append(pre, more);
  return wrap;
}
function setStreamText(id, text) {
  const rec = cells.get(id);
  if (!rec) return;
  rec.data.out = { text, images: [], warnings: [], error: null };
  rec.data.stale = false;
  paint(rec);
  if (rec.data.state === "running" && nearBottom(rec.el)) rec.el.scrollIntoView({ block: "nearest" });
}
const nearBottom = (el) => el.getBoundingClientRect().bottom < innerHeight + 200;

// ---------------------------------------------------------------- actions
async function runCell(id) {
  const rec = cells.get(id);
  if (!rec || rec.data.state !== "idle") return;
  await call("set_source", id, rec.editor.getDoc());
  call("run", id);
}
function addCell(index, focus = true) {
  const id = uid();
  const data = { id, source: "", out: null, stale: false, state: "idle" };
  call("insert_cell", id, index);
  makeCell(data, index);
  if (focus) focusCell(id, "start");
  return id;
}
async function deleteCell(id) {
  const rec = cells.get(id);
  if (!rec) return;
  const i = order.indexOf(id);
  const info = await call("delete_cell", id);
  if (!info) return;
  dropCell(id);
  lastDeleted = { id, index: info.index, replacement: info.replacement && info.replacement.id };
  if (info.replacement) { makeCell(info.replacement, 0); focusCell(info.replacement.id, "start"); }
  else focusCell(order[Math.min(i, order.length - 1)], "start");
  toast("Cell deleted · ⌘Z to undo");
}
function dropCell(id) {
  const r = cells.get(id);
  if (!r) return;
  r.editor.destroy(); r.el.remove(); r.adder.remove();
  cells.delete(id); order.splice(order.indexOf(id), 1);
}
async function restoreDeleted() {
  const d = lastDeleted;
  lastDeleted = null;
  const cell = await call("restore_cell", d.id, d.index, d.replacement);
  if (!cell) return;
  if (d.replacement) dropCell(d.replacement);
  makeCell(cell, Math.min(d.index, order.length));
  focusCell(cell.id, "start");
}
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2500);
}

// ---------------------------------------------------------------- events from Python
window.mlab = {
  onEvent(ev) {
    switch (ev.t) {
      case "status": setStatus(ev.state); break;
      case "cell": { const r = cells.get(ev.id); if (r) { r.data.state = ev.state; paint(r); updateBar(); } break; }
      case "out": setStreamText(ev.id, ev.text); break;
      case "done": { const r = cells.get(ev.id); if (r) { r.data = { ...ev.cell, source: r.data.source }; paint(r); updateBar(); } break; }
      case "claude": onClaude(ev); break;
      case "stale": for (const id of ev.ids) { const r = cells.get(id); if (r) { r.data.stale = true; paint(r); } } break;
    }
  },
};
function setStatus(s) {
  status = s;
  updateBar();
}
function anyBusy() { return [...cells.values()].some(r => r.data.state !== "idle"); }
function updateBar() {
  const busy = anyBusy();
  const dot = $("#dot"), txt = $("#statustext");
  dot.className = status === "starting" ? "starting" : busy ? "busy" : "";
  txt.textContent = status === "starting" ? "Loading libraries…" : busy ? "Running" : "Ready";
  $("#stop").disabled = !busy;
}

// ---------------------------------------------------------------- toolbar + shortcuts
$("#runall").onclick = runAll;
$("#stop").onclick = () => call("stop");
$("#restart").onclick = () => call("restart");
$("#save").onclick = saveNow;
$("#data").onclick = () => call("open_data_folder");
let saveTimer;
async function saveNow() {
  const sources = {};
  for (const [id, r] of cells) sources[id] = r.editor.getDoc();
  const at = await call("save", sources);
  const b = $("#save");
  b.textContent = at ? "Saved ✓" : "Save failed";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => (b.textContent = "Save"), 1800);
  toast(at ? `Saved at ${at}` : "Could not save. Try again.");
}
async function runAll() {
  for (const [id, r] of cells) await call("set_source", id, r.editor.getDoc());
  call("run_all");
}
window.addEventListener("keydown", async (e) => {
  if (e.metaKey && e.key.toLowerCase() === "l") { e.preventDefault(); e.stopPropagation(); toggleClaude(); return; }
  if (e.target.closest && e.target.closest("#claude")) return;  // typing to Claude never runs or deletes cells
  if (!e.metaKey) {
    if (e.key === "Enter" && e.shiftKey && focusedId) { e.preventDefault(); e.stopPropagation(); shiftEnter(); }
    return;
  }
  const k = e.key.toLowerCase();
  let handled = true;
  if (e.key === "Enter" && e.shiftKey) runAll();
  else if (e.key === "Enter") focusedId && runCell(focusedId);
  else if (k === "b" && !e.shiftKey) addCell(order.indexOf(focusedId) + 1);
  else if (k === "b" && e.shiftKey) addCell(Math.max(0, order.indexOf(focusedId)));
  else if (e.key === "Backspace" && e.shiftKey) focusedId && deleteCell(focusedId);
  else if (e.key === ".") call("stop");
  else if (k === "r" && e.shiftKey) call("restart");
  else if (k === "s" && !e.shiftKey) saveNow();
  else if (k === "z" && !e.shiftKey && lastDeleted) await restoreDeleted();
  else handled = false;
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}, true);

function shiftEnter() {
  const id = focusedId, i = order.indexOf(id);
  runCell(id);
  if (i < order.length - 1) focusCell(order[i + 1], "start"); else addCell(order.length);
}

// ---------------------------------------------------------------- startup
async function boot() {
  const s = await call("get_state");
  for (const c of s.cells) makeCell(c, order.length);
  setStatus(s.status);
  focusCell(order[0], "start");
}
if (window.pywebview && window.pywebview.api) boot();
else window.addEventListener("pywebviewready", boot);
