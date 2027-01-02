// Profile view: banner, avatar, handles, pinned achievement, 3D shelves, themes, Top Four, and written reviews.
import { BACKS, COLORS, HANDLES, THEMES, earned, favourites, isPro, owned, round, state, total } from "../state.js";
import { $, artUrl, btn, cover, el, head, hue, starsText, toast } from "../dom.js";
import { saveMe } from "../sync.js";
import { avatarCss } from "../art.js";
import { close, page, sheet } from "../sheet.js";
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

// Identity card: backdrop, avatar, totals, pin and the three things you do most.
function idCard() {
  const me = state.me, card = el("aside", "idcard"), games = owned();
  const top = favourites().find(g => g.cover);
  // Until you pick a backdrop, your top game's art stands in, softened.
  const auto = !me.back && me.grad == null && top;
  const back = el("div", "idback" + (auto ? " blur" : ""));
  back.style.setProperty("--back", me.back ? artUrl(me.back) : auto ? artUrl(top.cover) : BACKS[me.grad || 0][1]);

  const name = me.name || state.acc.user?.name || "";
  const av = el("span", "avatar", me.avatar ? "" : (name.trim()[0] || "?").toUpperCase());
  av.style.background = me.avatar ? avatarCss(me.avatar) : me.color || COLORS[0];

  card.append(back, av, el("h2", null, name || "Your profile"));
  if (me.bio) card.append(el("p", "bio", me.bio));

  const chips = el("div", "tags");
  for (const [k, l] of HANDLES) if (me.handles?.[k]) chips.append(el("span", "tag", l + ": " + me.handles[k]));
  if (chips.children.length) card.append(chips);

  const facts = el("dl", "facts");
  for (const [n, t] of [
    [games.length, "games"],
    [Math.round(total("hours")), "hours"],
    [games.filter(g => g.status === "Finished").length, "finished"],
    [earned().length, "badges"]
  ]) {
    const f = el("div");
    f.append(el("dt", null, t), el("dd", null, n));
    facts.append(f);
  }
  card.append(facts);

  if (me.pin) {
    const p = el("div", "plaque"), t = el("div"), safe = String(me.pin.icon).startsWith("https://");
    const i = el(safe ? "img" : "b", null, safe ? null : "★");
    if (safe) { i.src = me.pin.icon; i.alt = ""; }
    t.append(el("strong", null, me.pin.name), el("small", null, me.pin.from));
    p.append(i, t);
    card.append(p);
  }

  const bar = el("div", "idacts");
  bar.append(
    btn("cta", "Edit profile", () => editProfile(earned)),
    btn("soft", "Share", openTopFour),
    btn("soft", "More", moreSheet)
  );
  card.append(bar);
  return card;
}

// The less frequent actions, so the card isn't a wall of buttons.
function moreSheet() {
  const b = page("Profile");
  const add = (label, fn) => { const x = btn("soft", label, fn); x.style.marginTop = "10px"; b.append(x); };
  add("Play together", openTogether);
  if (state.acc.token && state.me.public) {
    add("Copy profile link", async () => {
      const u = location.origin + location.pathname + "#u=" + state.acc.user.name;
      try { await navigator.clipboard.writeText(u); toast("Link copied"); } catch { toast(u); }
    });
  }
  add(state.acc.token ? "Account" : "Sign in", accountSheet);
  add(isPro() ? "Spinestack Pro" : "Get Pro", proSheet);
}

function picker(label, options, value, onChange) {
  const s = el("select", "pick_");
  s.setAttribute("aria-label", label);
  for (const [k, n] of options) s.append(new Option(n, k));
  s.value = value;
  s.onchange = () => { onChange(s.value); const y = scrollY; profileView(); scrollTo(0, y); };
  return s;
}

export function profileView() {
  const v = $("view-profile");
  v.textContent = "";
  sizer?.disconnect();

  const page_ = el("div", "pf"), main = el("div", "pfmain");
  page_.append(idCard(), main);
  v.append(page_);

  if (!state.list.length) {
    main.append(el("p", "status", "Your collection shows up here once you add a game."));
    return;
  }

  const four = el("div", "four");
  favourites().forEach(g => four.append(slot(g)));
  if (four.children.length) main.append(head("Top four", "Change", openTopFour), four);

  const theme = state.previewTheme || (isPro() && state.me.theme) || "indigo";
  v.dataset.theme = theme;

  const bar = el("div", "shelfbar");
  bar.append(
    el("h2", null, "Collection"),
    picker("Sort the collection", [["new", "Newest"], ["name", "A to Z"], ["hours", "Most played"], ["rating", "Best rated"]], state.shelfSort, k => { state.shelfSort = k; }),
    picker("Shelf style", THEMES.map(([k, n, paid]) => [k, n + (paid && !isPro() ? " (Pro)" : "")]), theme, k => {
      const paid = THEMES.find(t => t[0] === k)[2];
      if (paid && !isPro()) { state.previewTheme = k; toast("Preview only. Pro keeps it."); }
      else { state.previewTheme = null; state.me.theme = k; saveMe(); }
    })
  );

  const shelf = el("div", "shelf3d");
  const all = owned();
  if (state.shelfSort === "name") all.sort((a, b) => a.name.localeCompare(b.name));
  else if (state.shelfSort !== "new") all.sort((a, b) => (b[state.shelfSort] || 0) - (a[state.shelfSort] || 0));
  all.forEach(g => shelf.append(slot(g)));
  main.append(bar, shelf);

  const written = state.list.filter(g => g.review);
  if (written.length) {
    const box = el("div", "reviews");
    for (const g of written) {
      const r = btn("review", null, () => detail(g)), t = el("span", "t");
      t.append(el("strong", null, g.name), el("small", null, starsText(g)), el("span", null, g.review.length > 180 ? g.review.slice(0, 180) + "…" : g.review));
      r.append(cover(g), t);
      box.append(r);
    }
    main.append(head("Reviews"), box);
  }

  v.querySelectorAll(".box3d").forEach(b => sizer?.observe(b));
}
