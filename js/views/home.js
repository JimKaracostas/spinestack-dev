// Home view: Now Playing hero cards, weekly activity, yearly goal, Daily Cover, Discover shortcut, and status shelves.
import { YEAR, logHours, state } from "../state.js";
import { $, backdrop, btn, cover, el, head, tile, toast, weekChart } from "../dom.js";
import { save, saveGoal } from "../sync.js";
import { close, go, sheet, startSession } from "../sheet.js";
import { detail } from "../features/detail.js";
import { finder } from "../features/finder.js";
import { dailyPanel } from "../features/daily.js";

function goalPanel() {
  const done = state.list.filter(g => g.finished && new Date(g.finished).getFullYear() === YEAR).length;
  const p = btn("panel", null, () => {
    const b = sheet(), top = el("div", "top");
    top.append(el("h1", null, YEAR + " goal"), btn("close", "×", close));
    const i = el("input", "field");
    i.type = "number"; i.min = 1; i.inputMode = "numeric"; i.value = state.goal || 12; i.setAttribute("aria-label", "Games to finish this year");
    const go_ = btn("cta", "Save goal", () => {
      state.goal = Math.max(0, Math.floor(+i.value || 0));
      saveGoal();
      close();
    });
    go_.style.marginTop = "14px";
    b.append(top, el("p", "note", "How many games do you want to finish this year?"), i, go_);
  });
  const ring = el("span", "ring");
  ring.style.setProperty("--p", (state.goal ? Math.min(100, done / state.goal * 100) : 0) + "%");
  ring.append(el("b", null, done));
  const t = el("div");
  t.append(
    el("strong", null, YEAR + " goal"),
    el("small", null, !state.goal ? "Set how many games you'll finish" : done >= state.goal ? "Done: " + done + " finished" : done + " of " + state.goal + " games finished")
  );
  p.append(ring, t);
  return p;
}

function discoverPanel() {
  const p = btn("panel", null, () => go("discover")), t = el("div");
  t.append(el("strong", null, "Discover games"), el("small", null, "Trending, deals, genres and picks from your shelf"));
  p.append(el("span", "qmark spark", "✦"), t);
  return p;
}

export function homeView() {
  const v = $("view-home");
  v.textContent = "";
  const top = el("div", "top"), brand = el("div", "brand");
  brand.innerHTML = '<svg class="logo" viewBox="0 0 48 48" aria-hidden="true"><rect x="4" y="10" width="11" height="32" rx="3" fill="#7ea8ff"/><rect x="18" y="4" width="11" height="38" rx="3" fill="#ffb627"/><rect x="31" y="12" width="11" height="30" rx="3" fill="#ff7a8a" transform="rotate(14 42 42)"/></svg>';
  brand.append(el("h1", null, "Spinestack"));
  top.append(brand);
  v.append(top);

  if (!state.list.length) {
    const e = el("div", "empty"), fan = el("div", "fan");
    fan.append(el("i"), el("i"), el("i"));
    const actions = el("div", "duo");
    actions.append(btn("cta", "Add your first game", () => finder()), btn("soft", "Browse Discover", () => go("discover")));
    e.append(fan, el("h2", null, "Start your shelf"), el("p", null, "Add what you're playing now, or browse Discover to find something next."), actions);
    v.append(e, dailyPanel());
    return;
  }

  const cols = el("div", "home"), lead = el("div", "lead"), rest = el("div", "rest");
  const playing = state.list.filter(g => g.status === "Playing");
  if (playing.length) {
    const hero = el("div", "hero");
    for (const g of playing) {
      const c = el("div", "now"), info = el("div", "info"), acts = el("div", "acts");
      acts.append(
        btn("log", "▶ Play", () => startSession(g)),
        btn("log ghost", "+1 hour", () => {
          const undo = logHours(g, 1);
          save();
          const x = hero.scrollLeft;
          homeView();
          const h = document.querySelector(".hero");
          if (h) h.scrollLeft = x;
          toast("Logged 1 hour", undo);
        })
      );
      const art = cover(g);
      art.onclick = () => detail(g);
      info.append(
        el("span", null, "Now playing"),
        el("h3", null, g.name),
        el("span", null, (g.hours || 0) + " hours in"),
        ...(g.next ? [el("span", "next", "Next: " + g.next)] : []),
        acts
      );
      c.append(backdrop(g), art, info);
      hero.append(c);
    }
    lead.append(hero);
  }

  const panels = el("div", "panels");
  panels.append(weekChart(), goalPanel(), dailyPanel(), discoverPanel());
  cols.append(lead, panels, rest);
  v.append(cols);

  for (const s of ["Backlog", "Finished", "Dropped", "Wishlist"]) {
    const games = state.list.filter(g => g.status === s);
    if (!games.length) continue;
    const strip = el("div", "strip");
    games.forEach(g => strip.append(tile(g, () => detail(g))));
    rest.append(head(s, "See all " + games.length, () => { state.only = s; go("library"); }), strip);
  }

  const back = state.list.filter(g => g.status === "Backlog");
  if (back.length > 1) {
    rest.append(btn("soft", "Pick my next game", () => detail(back[Math.floor(Math.random() * back.length)])));
  }
}
