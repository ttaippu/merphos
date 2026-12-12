"use strict";
// The Claude side panel. Replies are untrusted text: built with textContent only, never innerHTML.

const panel = $("#claude"), messages = $("#messages"), question = $("#question"), sendBtn = $("#send");
let pending = null;   // the reply being written
let reference = null; // {text, cellId}: the selection the next question is about

const modelPick = $("#model");

// Drag the panel's left edge to size it. CSS keeps it within sensible limits.
const resizer = $("#resizer");
function setWidth(pixels) { panel.style.width = pixels ? pixels + "px" : ""; }
resizer.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  resizer.setPointerCapture(e.pointerId);
  resizer.classList.add("dragging");
  const move = (ev) => setWidth(Math.round(panel.getBoundingClientRect().right - ev.clientX));
  const done = () => {
    resizer.removeEventListener("pointermove", move);
    resizer.removeEventListener("lostpointercapture", done);
    resizer.classList.remove("dragging");
    call("set_claude_width", Math.round(panel.getBoundingClientRect().width));
  };
  resizer.addEventListener("pointermove", move);
  resizer.addEventListener("lostpointercapture", done);
});
resizer.addEventListener("dblclick", () => { setWidth(0); call("set_claude_width", 0); });
modelPick.onchange = async () => { modelPick.value = await call("set_agent_model", modelPick.value); question.focus(); };

function toggleClaude(open = panel.hidden) {
  // the saved choice; asked for on opening, when the app is certainly ready
  if (open && panel.hidden) {
    call("agent_model").then((m) => { if (m) modelPick.value = m; });
    call("claude_width").then((w) => { if (w) setWidth(w); });
  }
  if (open && panel.hidden) { const sel = typeof picked !== "undefined" && picked; if (sel) setReference(sel); }
  panel.hidden = !open;
  resizer.hidden = !open;
  $("#ask").classList.toggle("on", open);
  if (open) question.focus();
  else if (focusedId) focusCell(focusedId);
}

const SPARK = "http://www.w3.org/2000/svg";
let writer = null;    // {text, shown, done, timer}: the reply being typed out

function spark() {
  const svg = document.createElementNS(SPARK, "svg"), use = document.createElementNS(SPARK, "use");
  svg.setAttribute("class", "spark");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#spark");
  svg.append(use);
  return svg;
}

function scrollDown() { messages.scrollTop = messages.scrollHeight; }

function addMessage(cls, text) {
  const d = document.createElement("div");
  d.className = "msg " + cls;
  d.textContent = text;
  messages.append(d);
  scrollDown();
  return d;
}

// Claude's side of the chat: the logo, then the words.
function addReply() {
  const d = addMessage("agent thinking", "");
  const body = document.createElement("div");
  body.className = "body";
  body.append(el("span", "Thinking…"));
  d.append(spark(), body);
  scrollDown();
  return d;
}

function setBusy(busy) {
  sendBtn.classList.toggle("busy", busy);
  sendBtn.title = busy ? "Stop" : "Send (↩)";
  sendBtn.setAttribute("aria-label", busy ? "Stop" : "Send");
}

function setReference(sel) {
  reference = sel;
  $("#ref").hidden = !sel;
  $("#reftext").textContent = sel ? sel.text : "";
}

function askClaude(text, cellId = focusedId, sel = null) {
  if (pending || !text.trim()) return;
  toggleClaude(true);
  $("#hello").hidden = true;
  const mine = addMessage("user", text.trim());
  if (sel) { const q = el("pre", sel.text); q.className = "quote"; mine.prepend(q); }
  pending = addReply();
  setBusy(true);
  const sources = {};
  for (const [id, r] of cells) sources[id] = r.editor.getDoc();
  call("ask_claude", text, cellId, sources, sel && sel.text);
}

function signInButton(box) {
  const b = el("button", "Sign in");
  b.type = "button";
  b.className = "signin";
  b.onclick = () => { b.disabled = true; b.textContent = "Finish signing in in your browser…"; call("claude_login"); };
  box.append(document.createElement("br"), b);
}

function onClaude(ev) {
  if (ev.kind === "signin") {
    messages.querySelectorAll(".signin").forEach((b) => b.closest(".msg").remove());
    addMessage(ev.ok ? "note" : "error", ev.text);
    return;
  }
  if (!pending) return;
  if (ev.kind === "error") {
    clearTimeout(writer && writer.timer);
    writer = null;
    pending.className = "msg error"; pending.textContent = ev.text;
    if (ev.signin) signInButton(pending);
    finishReply();
    scrollDown();
    return;
  }
  if (!writer) writer = { text: "", shown: 0, done: false, timer: null };
  writer.text = ev.text;
  writer.done = ev.kind === "done";
  if (!writer.timer) typeOut();
}

// Words arrive in lumps; show them at an even pace, quicker when more is waiting.
function typeOut() {
  const w = writer;
  w.timer = null;
  const left = w.text.length - w.shown;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  w.shown = still ? w.text.length : w.shown + Math.min(left, Math.max(2, Math.ceil(left / 24)));
  const over = w.done && w.shown >= w.text.length;
  const follow = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
  pending.className = "msg agent" + (over ? "" : " writing");
  renderReply(pending.querySelector(".body"), w.text.slice(0, w.shown), !over);
  if (follow) scrollDown();
  if (over) { writer = null; finishReply(); }
  else if (w.shown < w.text.length) w.timer = setTimeout(typeOut, 28);
}

function finishReply() { pending = null; setBusy(false); }

// The newest letters start faint, so the text seems to surface as it is written.
function fadeTail(body) {
  const last = body.lastElementChild;
  if (!last || last.tagName !== "SPAN") return;
  let node = last;
  while (node.lastChild) node = node.lastChild;
  if (node.nodeType !== 3) return;
  const text = node.textContent, keep = Math.max(0, text.length - 18);
  const tail = [];
  for (let i = keep, k = 0; i < text.length; i += 3, k++) {
    const piece = el("span", text.slice(i, i + 3));
    piece.style.opacity = Math.max(0.15, 1 - ((i - keep + 3) / 18) * 0.85);
    tail.push(piece);
  }
  node.textContent = text.slice(0, keep);
  node.after(...tail);
}

function renderReply(box, text, writing = false) {
  const parts = text.split(/```[\w+-]*[ \t]*\n?/);   // even: prose, odd: code
  box.replaceChildren(...parts.map((part, i) => (i % 2 ? codeBlock(part.replace(/\n$/, "")) : prose(part))));
  if (writing) fadeTail(box);
}

function prose(text) {
  const span = document.createElement("span");
  for (const bit of text.replace(/^\n+|\n+$/g, "").split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/)) {
    if (bit.startsWith("`") && bit.endsWith("`") && bit.length > 1) span.append(el("code", bit.slice(1, -1)));
    else if (bit.startsWith("**") && bit.endsWith("**") && bit.length > 4) span.append(el("b", bit.slice(2, -2)));
    else span.append(bit);
  }
  return span;
}
function el(tag, text) { const e = document.createElement(tag); e.textContent = text; return e; }

function codeBlock(code) {
  const box = document.createElement("div");
  box.className = "code";
  const copy = el("button", "Copy to new cell");
  copy.type = "button";
  copy.onclick = () => {
    const after = order.indexOf(focusedId);
    const id = addCell(after < 0 ? order.length : after + 1);
    cells.get(id).editor.setDoc(code);   // not run: you read it first
  };
  box.append(el("pre", code), copy);
  return box;
}

function stopClaude() {
  if (!pending) return;
  call("stop_claude");
  const body = pending.querySelector(".body");
  if (writer) {
    clearTimeout(writer.timer);
    renderReply(body, writer.text.slice(0, writer.done ? writer.text.length : writer.shown));
    writer = null;
  } else body.replaceChildren(el("span", "Stopped."));
  pending.className = "msg agent";
  finishReply();
}

$("#ask").onclick = () => toggleClaude();
$("#closechat").onclick = () => toggleClaude(false);
$("#newchat").onclick = () => {
  stopClaude();
  call("clear_claude");
  messages.querySelectorAll(".msg").forEach((m) => m.remove());
  $("#hello").hidden = false;
  setReference(null);
  question.focus();
};
$("#askform").onsubmit = (e) => {
  e.preventDefault();
  if (pending) return stopClaude();
  const text = question.value, sel = reference;
  if (!text.trim()) return;
  question.value = "";
  grow();
  setReference(null);
  askClaude(text, sel ? sel.cellId : focusedId, sel);
};
function grow() {
  question.style.height = "auto";
  question.style.height = Math.min(question.scrollHeight, 140) + "px";
}
question.addEventListener("input", grow);
question.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!pending) $("#askform").requestSubmit(); }
});

// ---------------------------------------------------------------- menu on selected text
const selMenu = $("#selmenu");
let picked = null;

// Selected code in a cell, or selected text in an output.
function currentSelection() {
  for (const [id, r] of cells) {
    const view = r.editor.view;
    if (!view.hasFocus) continue;
    const s = view.state.selection.main;
    if (s.empty) return null;
    const text = view.state.sliceDoc(s.from, s.to);
    const at = view.coordsAtPos(s.to);
    return text.trim() && at ? { text, cellId: id, x: at.left, y: at.bottom } : null;
  }
  const s = window.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const node = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement;
  const output = node && node.closest(".output");
  if (!output || !s.toString().trim()) return null;
  const rects = s.getRangeAt(0).getClientRects(), last = rects[rects.length - 1];
  return last ? { text: s.toString(), cellId: output.closest(".cell").dataset.id, x: last.right, y: last.bottom } : null;
}

function hideSelMenu() { selMenu.hidden = true; picked = null; }
function showSelMenu() {
  picked = currentSelection();
  if (!picked) return hideSelMenu();
  selMenu.hidden = false;
  const w = selMenu.offsetWidth, h = selMenu.offsetHeight;
  selMenu.style.left = Math.max(6, Math.min(picked.x, innerWidth - w - 6)) + "px";
  selMenu.style.top = (picked.y + 6 + h < innerHeight ? picked.y + 6 : picked.y - h - 28) + "px";
}

window.addEventListener("mouseup", (e) => { if (!e.target.closest("#selmenu, #claude, #resizer, #bar")) setTimeout(showSelMenu, 0); });
window.addEventListener("keyup", (e) => { if (e.shiftKey && /^(Arrow|Home|End)/.test(e.key) && !e.target.closest("#claude")) showSelMenu(); });
window.addEventListener("mousedown", (e) => { if (!e.target.closest("#selmenu")) hideSelMenu(); });
window.addEventListener("keydown", (e) => { if (!["Shift", "Meta", "Alt", "Control"].includes(e.key)) hideSelMenu(); }, true);
$("#nb").addEventListener("scroll", hideSelMenu);
selMenu.addEventListener("mousedown", (e) => e.preventDefault());   // keep the text selected

function attach(sel) {
  toggleClaude(true);
  setReference(sel);
  question.placeholder = "Ask about the selected text…";
}
selMenu.addEventListener("click", (e) => {
  const act = e.target.dataset.act, sel = picked;
  if (!act || !sel) return;
  hideSelMenu();
  if (act === "ask") attach(sel);
  else if (act === "explain") askClaude("Explain the selected text.", sel.cellId, sel);
  else if (act === "fix") askClaude("What is wrong with the selected text, and how do I fix it?", sel.cellId, sel);
  else navigator.clipboard.writeText(sel.text).then(() => toast("Copied"), () => toast("Press ⌘C to copy"));
});
$("#refclear").onclick = () => { setReference(null); question.placeholder = "What's wrong with this code?"; };
