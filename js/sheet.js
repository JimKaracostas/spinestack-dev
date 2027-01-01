// Navigation, modal sheet lifecycle, and live play-timer bar.
import { SKEY, logHours, state } from "./state.js";
import { $, btn, el, toast } from "./dom.js";

const views = {};
let seq = 0;
let timer = 0;
let closing = false;
let saveHook = () => {};

export function registerViews(map) { Object.assign(views, map); }
export function setSheetSaveHook(fn) { saveHook = fn; }
export function getViews() { return views; }

export function refresh() {
  if (views[state.view]) views[state.view]();
}

export function go(v) {
  state.view = v;
  for (const b of document.querySelectorAll("nav [data-v]")) b.toggleAttribute("aria-current", b.dataset.v === v);
  for (const k in views) {
    const sec = $("view-" + k);
    if (sec) sec.hidden = k !== v;
  }
  refresh();
  scrollTo(0, 0);
}

export function currentSeq() { return seq; }
export function nextSeq() { return ++seq; }
export function isClosing() { return closing; }
export function clearSheetTimer() { clearTimeout(timer); }
export function setSheetTimer(id) { timer = id; }

export function sheet() {
  const s = $("sheet");
  if (s.hidden) {
    history.pushState({ sheet: 1 }, "");
    s.hidden = false;
    document.body.style.overflow = "hidden";
    $("main").inert = true;
  }
  s.scrollTop = 0;
  $("session").hidden = true;
  const b = $("sheetbody");
  $("stash").append($("topfour"), $("together"));
  b.scrollTop = 0;
  b.textContent = "";
  b.classList.remove("game");
  seq++;
  clearTimeout(timer);
  return b;
}

export function page(title) {
  const b = sheet(), top = el("div", "top");
  top.append(el("h1", null, title), btn("close", "×", close));
  b.append(top);
  return b;
}

export function hide() {
  closing = false;
  $("stash").append($("topfour"), $("together"));
  $("sheet").hidden = true;
  document.body.style.overflow = "";
  $("main").inert = false;
  seq++;
  clearTimeout(timer);
  refresh();
  paintSession();
}

export function close() {
  if (closing || $("sheet").hidden) return;
  closing = true;
  history.back();
}

export function savePoint(g) {
  if (!$("sheet").hidden) return;
  const b = sheet(), top = el("div", "top");
  top.append(el("h1", null, "Save point"), btn("close", "×", close));
  const i = el("input", "field");
  i.value = g.next || "";
  i.maxLength = 140;
  i.setAttribute("aria-label", "What to do next time");
  const ok = btn("cta", "Save", () => { g.next = i.value.trim(); saveHook(); close(); });
  ok.style.marginTop = "14px";
  b.append(top, el("p", null, "What should you do next time in " + g.name + "?"), i, ok);
}

export function paintSession() {
  const bar = $("session");
  const g = state.session && state.list.find(x => x.name === state.session.name);
  bar.hidden = !g || !$("sheet").hidden;
  if (bar.hidden) return;
  const s = Math.floor((Date.now() - state.session.t) / 1000);
  const pad = n => String(n).padStart(2, "0");
  if (bar.dataset.name !== g.name || !bar.firstChild) {
    bar.textContent = "";
    bar.dataset.name = g.name;
    bar.append(el("span", null, g.name), el("b"), btn(null, "Stop", stopSession));
  }
  bar.querySelector("b").textContent = Math.floor(s / 3600) + ":" + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
}

export function startSession(g) {
  if (state.session) stopSession();
  state.session = { name: g.name, t: Date.now() };
  try { localStorage.setItem(SKEY, JSON.stringify(state.session)); } catch {}
  paintSession();
  toast("Timer started");
}

export function stopSession() {
  const g = state.list.find(x => x.name === state.session?.name);
  const h = (Date.now() - state.session.t) / 36e5;
  state.session = null;
  try { localStorage.removeItem(SKEY); } catch {}
  if (h > 16) toast("Timer ran over 16 hours, so nothing was logged");
  else if (g && h >= 1 / 60) {
    const undo = logHours(g, h);
    saveHook();
    refresh();
    toast("Logged " + Math.round(h * 60) + " min", undo);
    savePoint(g);
  } else {
    toast("Under a minute, nothing logged");
  }
  paintSession();
}
