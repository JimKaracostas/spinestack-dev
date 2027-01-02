// Stats view: yearly recap, Pro insights, shelf breakdown, achievements, platforms, badges, diary, Steam import, and JSON backup.
import { BADGES, DAY, PLATFORMS, SOURCES, STATUS, colorFor, earned, entries, isPro, recap, round, saveAccountsLocal, state, total } from "../state.js";
import { $, btn, cover, downloadFile, el, head, toast, weekChart } from "../dom.js";
import { serverApi } from "../api.js";
import { save, saveGoal, saveMe } from "../sync.js";
import { refresh } from "../sheet.js";
import { shareRecap } from "../features/share.js";
import { proSheet } from "../features/account.js";

function proStatsCard() {
  const card = el("div", "recap");
  if (!isPro()) {
    card.append(el("strong", null, "Backlog forecast, cost per hour and your year by month"), el("br"), btn("soft", "See Pro", proSheet));
    return card;
  }
  const recent = entries().filter(e => e.t > Date.now() - 28 * DAY).reduce((s, e) => s + e.h, 0) / 4;
  const done = state.list.filter(g => g.status === "Finished" && g.hours);
  const avg = done.length ? done.reduce((s, g) => s + g.hours, 0) / done.length : 0;
  const left = state.list.filter(g => g.status === "Backlog" || g.status === "Playing").reduce((s, g) => s + Math.max(0, avg - (g.hours || 0)), 0);
  let text = "Finish a game with hours logged, and log some play this month, to get a forecast.";
  if (avg && recent) {
    const end = new Date(Date.now() + left / recent * 7 * DAY);
    text = left ? "At " + round(recent) + " h a week, your pile clears around " + end.toLocaleDateString("en", { month: "long", year: "numeric" }) + "." : "Your pile is clear.";
  }
  card.append(el("strong", null, "Backlog forecast"), el("p", null, text));
  const months = [...Array(12)].map((_, i) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - 11 + i, 1); });
  const sum = months.map(m => entries().filter(e => { const d = new Date(e.t); return d.getMonth() === m.getMonth() && d.getFullYear() === m.getFullYear(); }).reduce((s, e) => s + e.h, 0));
  const cols = el("div", "cols");
  cols.style.gridTemplateColumns = "repeat(12,1fr)";
  months.forEach((m, i) => {
    const c = el("div"), bar = el("i", sum[i] ? "has" : "");
    bar.style.height = sum[i] / Math.max(1, ...sum) * 70 + "%";
    c.title = round(sum[i]) + " h";
    c.append(bar, el("span", null, m.toLocaleDateString("en", { month: "narrow" })));
    cols.append(c);
  });
  card.append(cols);
  const paid = state.list.filter(g => g.price > 0 && g.hours > 0).sort((a, b) => a.price / a.hours - b.price / b.hours);
  card.append(el("p", null, paid.length ? "Best value: " + paid.slice(0, 3).map(g => g.name + " (" + (g.price / g.hours).toFixed(2) + " per hour)").join(", ") : "Add what you paid on a game's page to see cost per hour."));
  return card;
}

export function statsView() {
  const box = $("stats");
  box.textContent = "";
  const hours = state.list.reduce((s, g) => s + (g.hours || 0), 0);
  const rated = state.list.filter(g => g.rating);
  const r = recap();
  if (r.hours) {
    const c = el("div", "recap");
    c.append(
      el("span", null, r.y + " so far"),
      el("span", "big", r.hours + " hours"),
      el("span", null, r.games + (r.games === 1 ? " game" : " games") + (r.top ? ", mostly " + r.top.name : "")),
      el("br"),
      btn("soft", "Share my " + r.y, shareRecap)
    );
    box.append(c);
  }
  const nums = el("div", "nums");
  nums.style.marginTop = "14px";
  for (const [n, t] of [
    [hours, "hours played"],
    [state.list.filter(g => g.status === "Finished").length, "finished"],
    [rated.length ? "★ " + (rated.reduce((s, g) => s + g.rating, 0) / rated.length / 2).toFixed(1) : "–", "average rating"]
  ]) {
    const c = el("div", "num");
    c.append(el("span", "big", n), el("span", null, t));
    nums.append(c);
  }
  box.append(nums, head("Your shelf"));
  const split = el("div", "split"), legend = el("div", "legend");
  for (const s of STATUS) {
    const n = state.list.filter(g => g.status === s).length;
    if (n) { const i = el("i"); i.style.cssText = "flex:" + n + ";background:" + colorFor(s); split.append(i); }
    const l = el("span", null, s + " " + n);
    l.style.setProperty("--c", colorFor(s));
    legend.append(l);
  }
  box.append(split, legend, weekChart());

  const unlocked = total("achDone");
  const best = state.list.filter(g => g.rare).sort((a, b) => parseFloat(a.rare.pct) - parseFloat(b.rare.pct))[0];
  if (unlocked) {
    box.append(head("Achievements"), el("p", null, unlocked + " unlocked across your games."));
    if (best) {
      const row = el("div", "entry"), mid = el("div");
      let icon = el("span");
      if (String(best.rare.icon).startsWith("https://")) { icon = el("img"); icon.alt = ""; icon.src = best.rare.icon; icon.width = 36; }
      mid.append(el("span", null, best.rare.name), el("small", null, "Your rarest, from " + best.name));
      row.append(icon, mid, el("b", null, best.rare.pct));
      box.append(row);
    }
  }

  const plats = PLATFORMS.map(p => [p, state.list.filter(g => g.platform === p).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  if (plats.length) {
    box.append(head("Platforms"));
    for (const [p, n] of plats) {
      const row = el("div", "line"), w = el("div"), m = el("div", "meter");
      m.style.width = n / plats[0][1] * 100 + "%";
      w.append(m);
      row.append(el("span", null, p), w, el("b", null, n));
      box.append(row);
    }
  }

  const grid = el("div", "badges"), got = earned();
  for (const [name, how, mark, goal, progress] of BADGES) {
    const has = got.includes(name), c = el("div", "badge" + (has ? " got" : ""));
    c.append(el("i", null, mark), el("b", null, name), el("span", null, has ? "Earned" : how + " (" + Math.floor(Math.min(progress(), goal)) + "/" + goal + ")"));
    grid.append(c);
  }
  box.append(head("Badges, " + got.length + " of " + BADGES.length), grid);

  const diary = entries().slice(0, 20);
  if (diary.length) {
    box.append(head("Diary"));
    for (const e of diary) {
      const row = el("div", "entry"), mid = el("div");
      mid.append(el("span", null, e.g.name), el("small", null, new Date(e.t).toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" })));
      row.append(cover(e.g), mid, el("b", null, e.h < 1 ? Math.round(e.h * 60) + " min" : e.h + " h"));
      box.append(row);
    }
  }

  const top = state.list.filter(g => g.hours).sort((a, b) => b.hours - a.hours).slice(0, 5);
  if (top.length) {
    box.append(head("Most played"));
    for (const g of top) {
      const row = el("div", "rank"), mid = el("div"), m = el("div", "meter");
      m.style.width = g.hours / top[0].hours * 100 + "%";
      mid.append(el("div", null, g.name), m);
      row.append(cover(g), mid, el("b", null, g.hours + " h"));
      box.append(row);
    }
  }

  // Group section cards for the desktop 2-column masonry layout.
  const cards = el("div", "cards");
  let card_ = null;
  for (const n of [...box.children]) {
    if (n.classList.contains("head")) { card_ = el("div", "card"); cards.append(card_); }
    if (card_) card_.append(n);
  }
  box.append(cards);
  box.prepend(proStatsCard());
}

export function wireStatsControls() {
  $("steamuser").value = state.acct.user;
  $("synccode").value = state.acct.code;
  $("steamuser").oninput = $("synccode").oninput = () => {
    state.acct = { user: $("steamuser").value.trim(), code: $("synccode").value };
    saveAccountsLocal();
  };

  $("steamimport").onclick = async () => {
    const msg = $("importmsg"), b = $("steamimport");
    if (!state.acct.user) { msg.textContent = "Fill in your Steam profile first."; return; }
    b.disabled = true;
    msg.textContent = "Reading your Steam library…";
    try {
      const games = await serverApi("steam/library", { user: state.acct.user });
      let added = 0, updated = 0;
      for (const s of games) {
        const hours = round(s.minutes / 60);
        const g = state.list.find(x => x.steam === s.app || x.name.toLowerCase() === s.name.toLowerCase());
        if (g) { g.steam = s.app; if (hours > (g.hours || 0)) { g.hours = hours; updated++; } continue; }
        added++;
        state.list.push({
          name: s.name,
          steam: s.app,
          cover: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + s.app + "/library_600x900.jpg",
          status: s.last * 1000 > Date.now() - 14 * DAY ? "Playing" : "Backlog",
          platform: "PC",
          hours,
          rating: null,
          note: ""
        });
      }
      save();
      refresh();
      msg.textContent = "Added " + added + " games, updated hours on " + updated + ".";
    } catch (e) { msg.textContent = e.message; }
    b.disabled = false;
  };

  $("export").onclick = () => downloadFile(new File([JSON.stringify({ games: state.list, me: state.me, goal: state.goal })], "spinestack-backup.json", { type: "application/json" }));
  $("import").onclick = () => $("file").click();
  $("file").onchange = async () => {
    const f = $("file").files[0];
    if (!f) return;
    try {
      const file_ = JSON.parse(await f.text()), data = Array.isArray(file_) ? file_ : file_.games;
      if (file_.me && !state.me.name) {
        const m = file_.me, a = x => Array.isArray(x) ? x.filter(y => typeof y === "string") : [];
        state.me = { name: String(m.name || ""), when: a(m.when), mic: a(m.mic), vibe: a(m.vibe) };
        saveMe();
      }
      if (+file_.goal > 0 && !state.goal) { state.goal = +file_.goal; saveGoal(); }
      if (!Array.isArray(data) || !data.every(g => typeof g?.name === "string")) throw 0;
      const have = new Set(state.list.map(g => g.name));
      const added = data.filter(g => !have.has(g.name)).map(g => ({
        name: g.name,
        cover: /^(https:\/\/|data:image\/)/.test(g.cover) ? g.cover : null,
        status: STATUS.includes(g.status) ? g.status : "Backlog",
        hours: +g.hours || 0,
        rating: +g.rating || null,
        note: String(g.note || ""),
        review: String(g.review || ""),
        next: String(g.next || ""),
        price: +g.price || null,
        updated: +g.updated || 0,
        wiki: +g.wiki || null,
        igdb: +g.igdb || null,
        lists: Array.isArray(g.lists) ? g.lists.filter(n => typeof n === "string").map(n => n.slice(0, 30)) : [],
        finished: +g.finished || null,
        started: +g.started || null,
        steam: /^\d+$/.test(g.steam) ? g.steam : null,
        source: SOURCES.some(x => x[0] === g.source) ? g.source : "steam",
        ra: /^\d+$/.test(g.ra) ? g.ra : null,
        xbox: /^\d+$/.test(g.xbox) ? g.xbox : null,
        console: +g.console || null,
        marks: Object.fromEntries(SOURCES.map(([k]) => [k, Array.isArray(g.marks?.[k]) ? g.marks[k].filter(n => typeof n === "string") : []])),
        rare: g.rare && typeof g.rare.name === "string" ? { name: g.rare.name, pct: String(g.rare.pct), icon: String(g.rare.icon) } : null,
        got: Array.isArray(g.got) ? g.got.filter(n => typeof n === "string") : [],
        achDone: Math.max(0, +g.achDone || 0),
        achTotal: Math.max(0, +g.achTotal || 0),
        platform: PLATFORMS.includes(g.platform) ? g.platform : "",
        log: (Array.isArray(g.log) ? g.log : []).filter(e => Number.isFinite(e?.t) && Number.isFinite(e?.h)).map(e => ({ t: e.t, h: e.h }))
      }));
      state.list.push(...added);
      save();
      refresh();
      toast("Restored " + added.length + " games");
    } catch { toast("That isn't a Spinestack backup"); }
    $("file").value = "";
  };
}
