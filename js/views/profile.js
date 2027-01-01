// Profile view: banner, avatar, handles, pinned achievement, 3D shelves, themes, Top Four, and written reviews.
import { BACKS, COLORS, HANDLES, THEMES, earned, favourites, isPro, owned, round, state, total } from "../state.js";
import { $, artUrl, btn, cover, el, head, hue, starsText, toast } from "../dom.js";
import { saveMe } from "../sync.js";
import { close, sheet } from "../sheet.js";
import { detail } from "../features/detail.js";
import { openTopFour } from "../features/share.js";
import { openTogether } from "../features/together.js";
import { accountSheet, editProfile, proSheet } from "../features/account.js";

const sizer = "ResizeObserver" in window
  ? new ResizeObserver(es => es.forEach(e => e.target.style.setProperty("--w", e.contentRect.width + "px")))
  : null;

function box3d(g) {
  const b = el("span", "box3d");
  b.style.setProperty("--spine", "hsl(" + hue(g.name) + " 42% 30%)");
  const face = n => { const f = el("span", "face " + n); b.append(f); return f; };
  face("front").append(cover(g));
  face("left").append(el("span", null, g.name));
  face("right");
  face("top");
  face("bottom");
  face("back");
  return b;
}

function inspect3d(g) {
  const b = sheet(), top = el("div", "top");
  top.append(el("h2", null, g.name), btn("close", "×", close));
  const stage = el("div", "stage"), box = box3d(g), back = box.querySelector(".back");
  back.append(
    el("strong", null, g.name),
    el("span", null, g.status + (g.platform ? " on " + g.platform : "")),
    el("span", null, (g.hours || 0) + " hours played"),
    el("span", null, starsText(g))
  );
  if (g.achTotal) back.append(el("span", null, g.achDone + " of " + g.achTotal + " achievements"));
  if (g.note) back.append(el("span", null, g.note.slice(0, 140)));

  let ry = 28, rx = -6, from = null;
  const turn = () => { box.style.transform = "rotateX(" + rx + "deg) rotateY(" + ry + "deg)"; };
  turn();
  stage.tabIndex = 0;
  stage.setAttribute("aria-label", "3D box. Drag or use arrow keys to turn it.");
  stage.onpointerdown = e => { from = [e.clientX, e.clientY, rx, ry]; stage.setPointerCapture(e.pointerId); };
  stage.onpointermove = e => {
    if (!from) return;
    ry = from[3] + (e.clientX - from[0]) * .6;
    rx = Math.max(-45, Math.min(45, from[2] - (e.clientY - from[1]) * .4));
    turn();
  };
  stage.onpointerup = stage.onpointercancel = () => { from = null; };
  stage.onkeydown = e => { const d = { ArrowLeft: -30, ArrowRight: 30 }[e.key]; if (d) { e.preventDefault(); ry += d; turn(); } };
  stage.append(box);

  const row = el("div", "duo");
  row.append(
    btn("soft", "Turn it over", () => { ry += 180; box.style.transition = "transform .5s"; turn(); setTimeout(() => { box.style.transition = ""; }, 500); }),
    btn("cta", "Open log", () => detail(g))
  );
  b.append(top, stage, el("p", "status", "Drag to spin it."), row);
}

function slot(g) {
  const s = btn("slot", null, () => inspect3d(g)), b = box3d(g);
  s.setAttribute("aria-label", g.name);
  s.append(b);
  return s;
}

export function profileView() {
  const v = $("view-profile");
  v.textContent = "";
  sizer?.disconnect();

  const me = state.me;
  const head_ = el("div", "me"), who = el("div");
  const av = el("span", "avatar", me.avatar ? "" : (me.name.trim()[0] || state.acc.user?.name?.[0] || "?").toUpperCase());
  av.style.background = me.avatar ? artUrl(me.avatar) + " center 25%/180%" : me.color || COLORS[0];
  av.style.boxShadow = "0 0 0 4px " + (me.color || COLORS[0]);

  who.append(
    el("h2", null, me.name || state.acc.user?.name || "Your name"),
    el("small", null, owned().length + " games, " + round(total("hours")) + " hours, " + earned().length + " badges")
  );
  if (me.bio) who.append(el("p", null, me.bio));

  const chips = el("div", "tags");
  if (me.pin) {
    const p = el("span", "tag");
    if (String(me.pin.icon).startsWith("https://")) { const i = el("img"); i.src = me.pin.icon; i.alt = ""; p.append(i); }
    else p.append("★ ");
    p.append(me.pin.name);
    p.title = me.pin.from;
    chips.append(p);
  }
  for (const [k, l] of HANDLES) if (me.handles?.[k]) chips.append(el("span", "tag", l + ": " + me.handles[k]));
  who.append(chips);
  head_.append(av, who);

  const duo = el("div", "duo");
  duo.append(btn("cta", "Share top four", openTopFour), btn("soft", "Play together", openTogether));
  const banner = el("div", "banner" + (me.back ? " photo" : ""));
  banner.style.setProperty("--back", me.back ? artUrl(me.back) : BACKS[me.grad || 0][1]);
  banner.append(head_, duo);

  const bar = el("div", "actions_");
  bar.append(
    btn("soft", "Edit profile", () => editProfile(earned)),
    btn("soft", state.acc.token ? "Account" : "Sign in", accountSheet),
    btn("soft", isPro() ? "Pro" : "Get Pro", proSheet)
  );
  if (state.acc.token && me.public) {
    bar.append(btn("soft", "Copy profile link", async () => {
      const u = location.origin + location.pathname + "#u=" + state.acc.user.name;
      try { await navigator.clipboard.writeText(u); toast("Link copied"); } catch { toast(u); }
    }));
  }

  v.append(banner, bar);
  if (!state.list.length) {
    v.append(el("p", "status", "Your collection shows up here once you add a game."));
    return;
  }

  const four = el("div", "four");
  favourites().forEach(g => four.append(slot(g)));
  v.append(head("Top four", "Change", openTopFour), four, head("Collection"));

  const sortChips = el("div", "chips");
  sortChips.style.marginTop = "0";
  for (const [k, n] of [["new", "Newest"], ["name", "A to Z"], ["hours", "Most played"], ["rating", "Best rated"]]) {
    const c = btn(null, n, () => { state.shelfSort = k; const y = scrollY; profileView(); scrollTo(0, y); });
    c.setAttribute("aria-pressed", String(k === state.shelfSort));
    sortChips.append(c);
  }

  const themePick = el("div", "chips");
  for (const [k, n, paid] of THEMES) {
    const x = btn(null, n + (paid && !isPro() ? " (Pro)" : ""), () => {
      if (paid && !isPro()) { state.previewTheme = k; toast("Preview only. Pro keeps it."); }
      else { state.previewTheme = null; state.me.theme = k; saveMe(); }
      const y = scrollY;
      profileView();
      scrollTo(0, y);
    });
    x.setAttribute("aria-pressed", String((state.previewTheme || (isPro() ? me.theme : null) || "indigo") === k));
    themePick.append(x);
  }
  v.dataset.theme = state.previewTheme || (isPro() && me.theme) || "indigo";

  const shelf = el("div", "shelf3d");
  const all = owned();
  if (state.shelfSort === "name") all.sort((a, b) => a.name.localeCompare(b.name));
  else if (state.shelfSort !== "new") all.sort((a, b) => (b[state.shelfSort] || 0) - (a[state.shelfSort] || 0));
  all.forEach(g => shelf.append(slot(g)));
  v.append(sortChips, themePick, shelf);

  const written = state.list.filter(g => g.review);
  if (written.length) {
    const box = el("div", "reviews");
    for (const g of written) {
      const r = btn("review", null, () => detail(g)), t = el("span", "t");
      t.append(el("strong", null, g.name), el("small", null, starsText(g)), el("span", null, g.review.length > 180 ? g.review.slice(0, 180) + "…" : g.review));
      r.append(cover(g), t);
      box.append(r);
    }
    v.append(head("Reviews"), box);
  }

  v.querySelectorAll(".box3d").forEach(b => sizer?.observe(b));
}
