// Play Together: shareable friend compatibility card encoded right in the link.
import { ASK, state } from "../state.js";
import { $, btn, el, toast } from "../dom.js";
import { saveMe } from "../sync.js";
import { close, sheet } from "../sheet.js";

const myCard = () => ({
  n: state.me.name.slice(0, 30),
  w: state.me.when,
  m: state.me.mic,
  v: state.me.vibe,
  p: [...new Set(state.list.map(g => g.platform).filter(Boolean))],
  g: state.list.filter(g => g.status === "Playing" || g.status === "Backlog").slice(0, 40).map(g => g.name)
});

export const encodeCard = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function decodeCard(text) {
  try {
    const raw = String(text).trim().split("#p=").pop().replace(/-/g, "+").replace(/_/g, "/");
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw), c => c.charCodeAt(0))));
    const arr = a => Array.isArray(a) ? a.filter(x => typeof x === "string").slice(0, 40) : [];
    return { n: String(o.n || "Your friend").slice(0, 30), w: arr(o.w), m: arr(o.m), v: arr(o.v), p: arr(o.p), g: arr(o.g) };
  } catch { return null; }
}

export function compareCards(a, b) {
  const both = (x, y) => x.filter(i => y.some(j => j.toLowerCase() === i.toLowerCase()));
  const games = both(a.g, b.g), when = both(a.w, b.w), plats = both(a.p, b.p), vibe = both(a.v, b.v), mic = both(a.m, b.m);
  const score = Math.min(100, Math.min(games.length, 3) * 15 + (when.length ? 20 : 0) + (plats.length ? 15 : 0) + (vibe.length ? 12 : 0) + (mic.length ? 8 : 0));
  return { games, when, plats, vibe, mic, score };
}

function renderTogether() {
  const box = $("together");
  box.textContent = "";
  const name = el("input", "field");
  name.value = state.me.name;
  name.placeholder = "Your name or tag";
  name.setAttribute("aria-label", "Your name or tag");
  name.oninput = () => { state.me.name = name.value; saveMe(); };
  box.append(name);

  const out = el("div");
  function result() {
    out.textContent = "";
    if (!state.friend) return;
    const r = compareCards(myCard(), state.friend), sc = el("div", "score");
    sc.append(el("span", "big", r.score + "%"), el("span", null, "match with " + state.friend.n));
    out.append(sc);
    for (const [t, v] of [["Games in common", r.games], ["Both free", r.when], ["Platforms", r.plats], ["Style", [...r.vibe, ...r.mic]]]) {
      out.append(el("span", "label", t), el("div", null, v.length ? v.join(", ") : "Nothing yet"));
    }
  }

  for (const [k, title] of [["when", "When you play"], ["mic", "Mic"], ["vibe", "How you play"]]) {
    const w = el("div", "wrap");
    for (const o of ASK[k]) {
      const c = btn(null, o, () => {
        state.me[k] = state.me[k].includes(o) ? state.me[k].filter(x => x !== o) : k === "mic" ? [o] : [...state.me[k], o];
        saveMe();
        [...w.children].forEach(n => n.setAttribute("aria-pressed", state.me[k].includes(n.textContent)));
        result();
      });
      c.setAttribute("aria-pressed", state.me[k].includes(o));
      w.append(c);
    }
    box.append(el("span", "label", title), w);
  }

  const code = el("textarea", "field");
  code.hidden = true; code.readOnly = true; code.setAttribute("aria-label", "Your card link");
  const send = btn("cta", "Copy my card for a friend", async () => {
    const link = location.protocol.startsWith("http") ? location.origin + location.pathname + "#p=" + encodeCard(myCard()) : encodeCard(myCard());
    try { await navigator.clipboard.writeText(link); toast("Copied. Send it to a friend"); }
    catch { code.value = link; code.hidden = false; code.select(); }
  });
  send.style.marginTop = "20px";

  const inp = el("input", "field");
  inp.placeholder = "Paste a friend's card";
  inp.setAttribute("aria-label", "Paste a friend's card");
  inp.oninput = () => {
    const f = decodeCard(inp.value);
    if (f) { state.friend = f; result(); }
    else { out.textContent = ""; if (inp.value) out.append(el("p", "note", "That isn't a Spinestack card.")); }
  };
  box.append(send, code, el("span", "label", "Compare with a friend"), inp, out);
  result();
}

export function openTogether() {
  const b = sheet(), top = el("div", "top");
  top.append(el("h1", null, "Play together"), btn("close", "×", close));
  b.append(top, $("together"));
  renderTogether();
}
