// Small DOM builders, cover art tiles, weekly chart, toast, and formatting helpers.
import { entries, dayStart, round } from "./state.js";

export const $ = id => document.getElementById(id);

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function btn(cls, text, fn) {
  const b = el("button", cls, text);
  b.type = "button";
  if (fn) b.onclick = fn;
  return b;
}

export const artUrl = u => "url(" + JSON.stringify(String(u)) + ")";
export const hue = t => [...String(t || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
export const starsText = g => g.rating ? "★".repeat(Math.floor(g.rating / 2)) + (g.rating % 2 ? "½" : "") : "Not rated";
export const metaText = g => [g.hours ? g.hours + " h" : "", g.rating ? "★ " + g.rating / 2 : ""].filter(Boolean).join("  ") || g.status;

let toastTimer = 0;
let toastUndoHook = () => {};
export function setToastUndoHook(fn) { toastUndoHook = fn; }

export function toast(t, undo) {
  const n = $("toast");
  n.textContent = "";
  n.append(el("span", null, t));
  if (undo) {
    n.append(btn(null, "Undo", () => {
      n.hidden = true;
      undo();
      toastUndoHook();
    }));
  }
  n.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { n.hidden = true; }, undo ? 5000 : 1800);
}

export function cover(g) {
  const a = el("div", "art");
  a.append(el("b", null, g.name));
  if (g.cover || g.fallbackCover) {
    const i = el("img");
    i.alt = "";
    i.loading = "lazy";
    i.decoding = "async";
    i.crossOrigin = "anonymous";
    let triedFallback = false;
    i.onerror = () => {
      if (!triedFallback && g.fallbackCover && i.src !== g.fallbackCover) {
        triedFallback = true;
        i.src = g.fallbackCover;
      } else {
        i.remove();
      }
    };
    i.src = g.cover || g.fallbackCover;
    a.append(i);
  }
  return a;
}

export function backdrop(g) {
  const d = el("div", "backdrop");
  const src = g.cover || g.fallbackCover;
  if (src) d.style.backgroundImage = artUrl(src);
  return d;
}

export function head(title, action, fn) {
  const h = el("div", "head");
  h.append(el("h2", null, title));
  if (action) h.append(btn(null, action, fn));
  return h;
}

export function tile(g, fn, label) {
  const b = btn("tile", null, fn);
  b.setAttribute("aria-label", g.name);
  b.title = g.name;
  const t = el("div");
  t.style.minWidth = 0;
  t.append(el("strong", null, g.name), el("small", null, label || [metaText(g), g.platform].filter(Boolean).join(", ")));
  if (!label && g.achTotal) {
    const a = el("div", "ach"), i = el("i");
    i.style.width = g.achDone / g.achTotal * 100 + "%";
    a.title = g.achDone + " of " + g.achTotal + " achievements";
    a.append(i);
    t.append(a);
  }
  b.append(cover(g), t);
  return b;
}

export function field(label, value, attrs) {
  const w = el("div");
  const i = el(attrs?.area ? "textarea" : "input", "field");
  i.value = value || "";
  for (const [k, v] of Object.entries(attrs || {})) if (k !== "area") i.setAttribute(k, v);
  i.setAttribute("aria-label", label);
  w.append(el("span", "label", label), i);
  return [w, i];
}

export function busy(button, out, fn) {
  return async () => {
    button.disabled = true;
    out.textContent = "";
    try { await fn(); }
    catch (e) { out.textContent = e.message; }
    button.disabled = false;
  };
}

export function weekChart() {
  const box = el("div", "week"), days = [], today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    days.push({ d, h: 0 });
  }
  for (const e of entries()) {
    const x = days.find(y => y.d.getTime() === dayStart(e.t));
    if (x) x.h += e.h;
  }
  const sum = round(days.reduce((a, x) => a + x.h, 0));
  const max = Math.max(1, ...days.map(x => x.h));
  const h = el("header");
  h.append(el("span", null, "Last 7 days"), el("span", "big", sum + " h"));
  const cols = el("div", "cols");
  days.forEach((x, n) => {
    const c = el("div", n === 6 ? "today" : "");
    const i = el("i", x.h ? "has" : "");
    i.style.height = x.h / max * 70 + "%";
    c.title = round(x.h) + " h";
    c.append(i, el("span", null, x.d.toLocaleDateString("en", { weekday: "narrow" })));
    cols.append(c);
  });
  box.append(h, cols);
  return box;
}

export function downloadFile(file) {
  const a = el("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
