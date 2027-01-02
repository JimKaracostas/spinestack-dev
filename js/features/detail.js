// Game detail sheet: status, platform, rating, hours, dates, play history, notes, review, and achievements.
import { CONSOLES, DAY, PLATFORMS, SOURCES, STATUS, allLists, colorFor, isPro, round, state } from "../state.js";
import { backdrop, btn, cover, el, toast } from "../dom.js";
import { fetchSteamAchievements, findSteamId, hasServer, rarest, searchSteamId, serverApi } from "../api.js";
import { save } from "../sync.js";
import { close, currentSeq, isClosing, sheet, startSession } from "../sheet.js";
import { proSheet } from "./account.js";

function officialList(g, d, box, manual) {
  const home_ = currentSeq();
  let run = 0, body;
  const fresh = id => home_ === currentSeq() && id === run;
  const note = t => body.append(el("p", "note", t));
  const label = () => SOURCES.find(x => x[0] === d.source)[1];

  function choose(source) {
    d.marks[d.source] = d.got;
    d.source = source;
    d.got = d.marks[source] || [];
    d.official = 0;
    manual.hidden = false;
    load();
  }

  function frame() {
    box.textContent = "";
    const tabs = el("div", "chips");
    for (const [k, n] of SOURCES) {
      const c = btn(null, n, () => { if (k !== d.source) choose(k); });
      c.setAttribute("aria-pressed", k === d.source);
      tabs.append(c);
    }
    body = el("div");
    box.append(tabs, body);
  }

  const linkField = () => {
    const i = el("input", "field");
    i.placeholder = "Paste its Steam store link";
    i.setAttribute("aria-label", "Steam store link");
    i.onchange = () => {
      const m = i.value.match(/(?:\/app\/|^\s*)(\d+)/);
      if (m) { d.steam = g.steam = m[1]; load(); }
    };
    body.append(i);
  };

  function picker() {
    const id = ++run;
    frame();
    const q = el("input", "field");
    q.value = g.name;
    q.setAttribute("aria-label", "Title to search for");
    const con = el("select", "field");
    con.setAttribute("aria-label", "Console");
    con.style.marginBottom = "8px";
    for (const [n, t] of CONSOLES) con.append(new Option(t, n));
    con.value = d.console || 7;
    const out = el("div"), find = btn("soft", "Find on " + label(), async () => {
      out.textContent = "Searching…";
      try {
        const hits = await serverApi(d.source + "/games", { name: q.value, ...(d.source === "ra" ? { console: con.value } : {}) });
        if (!fresh(id)) return;
        out.textContent = "";
        if (!hits.length) out.append(el("p", "note", d.source === "xbox" ? "Not in your Xbox play history under that title." : "No match on that console. Try a shorter title."));
        for (const h of hits) {
          out.append(btn("result", h.name, () => {
            if (d.source === "ra") { d.ra = h.id; d.console = +con.value; }
            else d.xbox = h.id;
            load();
          }));
        }
      } catch (e) { if (fresh(id)) out.textContent = e.message; }
    });
    find.style.margin = "8px 0";
    if (d.source === "ra") body.append(con);
    body.append(q, find, out);
  }

  let filter = "All", rare = false;
  function paint(a, into) {
    into.textContent = "";
    const h = el("div", "achead"), count = el("span");
    const all = btn(null, "", () => { d.got = d.got.length === a.length ? [] : a.map(x => x.name); paint(a, into); });
    const track = el("div", "track"), fill = el("i");
    track.append(fill);
    const tally = () => {
      count.textContent = d.got.length + " of " + a.length + " unlocked, from " + label();
      all.textContent = d.got.length === a.length ? "Clear all" : "Mark all";
      fill.style.width = d.got.length / a.length * 100 + "%";
      d.rare = rarest(a, d.got);
    };
    h.append(count, all);
    const chips = el("div", "chips");
    for (const f of ["All", "Locked", "Unlocked"]) {
      const c = btn(null, f, () => { filter = f; paint(a, into); });
      c.setAttribute("aria-pressed", f === filter);
      chips.append(c);
    }
    const r = btn(null, "Rarest first", () => { rare = !rare; paint(a, into); });
    r.setAttribute("aria-pressed", rare);
    chips.append(r);
    const rows = el("div", "achs");
    let shown = a.filter(x => filter === "All" || d.got.includes(x.name) === (filter === "Unlocked"));
    if (rare) shown = [...shown].sort((x, y) => (parseFloat(x.pct) || 101) - (parseFloat(y.pct) || 101));
    for (const x of shown) {
      const b = btn(null, null, () => {
        const on = !d.got.includes(x.name);
        d.got = on ? [...d.got, x.name] : d.got.filter(n => n !== x.name);
        b.setAttribute("aria-pressed", on);
        tally();
      });
      b.setAttribute("aria-pressed", d.got.includes(x.name));
      let icon = el("span", "noicon");
      if (String(x.icon).startsWith("https://")) { icon = el("img"); icon.alt = ""; icon.loading = "lazy"; icon.src = x.icon; }
      const t = el("span");
      t.append(el("span", null, x.name), el("small", null, [x.desc || "Hidden achievement", x.pct && x.pct + " of players"].filter(Boolean).join(", ")));
      b.append(icon, t, el("em"));
      rows.append(b);
    }
    if (!shown.length) rows.append(el("p", "note", "Nothing here yet."));
    tally();
    into.append(h, track, chips, rows);
  }

  async function load() {
    const id = ++run, source = d.source;
    if (!await hasServer()) {
      if (home_ !== currentSeq() || id !== run) return;
      box.textContent = "";
      box.append(el("p", "note", "Official achievement lists switch on once the app is on Cloudflare. Until then, type your counts above."));
      return;
    }
    if (!fresh(id)) return;
    frame();
    if (source !== "steam" && !d[source]) return picker();
    note("Loading from " + label() + "…");
    try {
      let a, app;
      if (source === "steam") {
        app = d.steam || await findSteamId(g);
        if (!fresh(id)) return;
        if (!app) { body.textContent = ""; note("No Steam version found. Try another source, or type your counts."); return linkField(); }
        a = await fetchSteamAchievements(app);
        if (!a.length) {
          // Wikidata can point at an old edition or a demo with no list, so try Steam's own search too.
          const other = await searchSteamId(g.name).catch(() => null);
          if (other && other !== String(app)) {
            const b = await fetchSteamAchievements(other);
            if (b.length) { app = other; a = b; g.steam = other; }
          }
        }
        if (!fresh(id)) return;
        d.steam = app;
      } else {
        a = await serverApi(source + "/achievements", { game: d[source] });
      }
      if (!fresh(id)) return;
      if (!a.length) {
        body.textContent = "";
        note(label() + " lists no achievements for this game.");
        return source === "steam" ? linkField() : body.append(btn("soft", "Pick a different title", () => { d[source] = null; load(); }));
      }
      let synced = "";
      const steamUser = state.acct.user || state.me.handles?.steam || "";
      if (source === "steam" && steamUser) {
        try {
          const got = await serverApi("steam/unlocked", { user: steamUser, app });
          d.got = [...new Set([...d.got, ...got])];
          synced = "Your Steam unlocks are ticked.";
        } catch (e) { synced = "Couldn't read your unlocks: " + e.message; }
        if (!fresh(id)) return;
      }
      if (source === "xbox") { d.got = a.filter(x => x.done).map(x => x.name); synced = "Ticked from your Xbox account."; }
      manual.hidden = true;
      d.official = a.length;
      d.got = d.got.filter(n => a.some(x => x.name === n));
      body.textContent = "";
      const list_ = el("div");
      if (synced) note(synced);
      body.append(list_);
      paint(a, list_);
      if (source !== "steam") {
        body.append(btn("remove", "Pick a different title", () => {
          d[source] = null; d.got = []; d.official = 0; manual.hidden = false; load();
        }));
      }
    } catch (e) {
      if (!fresh(id)) return;
      body.textContent = "";
      note(source === "steam" && e.message === "server" ? "Steam's list didn't load. It needs Cloudflare and a connection." : e.message);
      body.append(btn("soft", "Try again", load));
    }
  }

  load();
}

export function detail(g, isNew = false) {
  const b = sheet();
  const d = {
    status: g.status || "Playing",
    started: g.started || null,
    finished: g.finished || null,
    hours: g.hours || 0,
    rating: g.rating || 0,
    note: g.note || "",
    review: g.review || "",
    next: g.next || "",
    price: g.price || "",
    own: null,
    log: [...(g.log || [])],
    platform: g.platform || "",
    achDone: g.achDone || 0,
    achTotal: g.achTotal || 0,
    got: [...(g.got || [])],
    rare: g.rare || null,
    source: g.source || (g.platform === "Retro" ? "ra" : g.platform?.startsWith("Xbox") ? "xbox" : "steam"),
    marks: { ...g.marks },
    ra: g.ra || null,
    xbox: g.xbox || null,
    console: g.console || null,
    steam: g.steam || null,
    igdb: g.igdb || null,
    lists: [...(g.lists || [])],
    official: 0
  };

  const c = el("div", "cover"), x = btn("close", "×", close);
  x.setAttribute("aria-label", "Close");
  x.style.cssText = "display:block;margin:0 0 0 auto";
  c.append(backdrop(g), x, cover(g), el("h2", null, g.name));
  b.append(c);

  const seg = el("div", "seg");
  const paintSeg = () => [...seg.children].forEach(n => n.setAttribute("aria-pressed", n.textContent === d.status));
  for (const s of STATUS) {
    const n = btn(null, s, () => { d.status = s; paintSeg(); });
    n.style.setProperty("--c", colorFor(s));
    seg.append(n);
  }
  paintSeg();

  const plats = el("div", "plats");
  const paintPlats = () => [...plats.children].forEach(n => n.setAttribute("aria-pressed", n.textContent === d.platform));
  for (const p of PLATFORMS) plats.append(btn(null, p, () => { d.platform = d.platform === p ? "" : p; paintPlats(); }));
  paintPlats();

  const stars = el("div", "stars");
  const paintStars = () => [...stars.children].forEach((n, i) => { n.className = d.rating >= (i + 1) * 2 ? "on" : d.rating === i * 2 + 1 ? "half" : ""; });
  for (let i = 1; i <= 5; i++) {
    const n = btn(null, "★", () => { d.rating = d.rating === i * 2 ? i * 2 - 1 : d.rating === i * 2 - 1 ? 0 : i * 2; paintStars(); });
    n.setAttribute("aria-label", i + " stars, tap again for half");
    stars.append(n);
  }
  paintStars();

  const h = el("input", "field");
  h.id = "hours"; h.type = "number"; h.min = 0; h.step = "any"; h.inputMode = "decimal"; h.value = d.hours; h.setAttribute("aria-label", "Hours played");
  const bump = n => { h.value = Math.max(0, (+h.value || 0) + n); };
  const step = el("div", "step"), minus = btn(null, "−", () => bump(-1)), plus = btn(null, "+", () => bump(1));
  minus.setAttribute("aria-label", "One hour less");
  plus.setAttribute("aria-label", "One hour more");
  step.append(minus, h, plus);

  const num = (v, label) => {
    const i = el("input", "field");
    i.type = "number"; i.min = 0; i.step = 1; i.inputMode = "numeric"; i.value = v || ""; i.placeholder = "0"; i.setAttribute("aria-label", label);
    return i;
  };
  const done = num(d.achDone, "Achievements unlocked"), all = num(d.achTotal, "Achievements in total"), pair = el("div", "pair");
  done.id = "achDone"; all.id = "achTotal";
  pair.append(done, el("span", null, "of"), all);
  const manual = el("div");
  manual.append(el("span", "label", "Achievements unlocked"), pair);
  const official = el("div");
  official.style.marginTop = "12px";

  const note = el("textarea", "field");
  note.id = "note"; note.value = d.note; note.placeholder = "Where did you leave off?"; note.setAttribute("aria-label", "Notes");
  const next = el("input", "field");
  next.value = d.next; next.maxLength = 140; next.placeholder = "Beat the water temple, sell the ore…"; next.setAttribute("aria-label", "Next time");
  const price = el("input", "field");
  price.type = "number"; price.min = 0; price.step = "any"; price.inputMode = "decimal"; price.value = d.price; price.setAttribute("aria-label", "What you paid");

  const file = el("input");
  file.type = "file"; file.accept = "image/*"; file.hidden = true;
  const own = btn("soft", "Use my own cover", () => { if (!isPro()) return proSheet(); file.click(); });
  own.style.marginTop = "18px";
  file.onchange = async () => {
    try {
      const img = await createImageBitmap(file.files[0]), canvas = el("canvas");
      canvas.width = 300; canvas.height = 450;
      const k = Math.max(300 / img.width, 450 / img.height);
      canvas.getContext("2d").drawImage(img, (300 - img.width * k) / 2, (450 - img.height * k) / 2, img.width * k, img.height * k);
      d.own = canvas.toDataURL("image/jpeg", .8);
      b.querySelector(".cover .art").replaceWith(cover({ name: g.name, cover: d.own }));
      toast("Cover ready. Save to keep it");
    } catch { toast("That picture couldn't be read"); }
  };

  const review = el("textarea", "field");
  review.value = d.review; review.placeholder = "What did you think?"; review.setAttribute("aria-label", "Your review");
  const copy = btn("soft", "Copy review", async () => {
    const text = g.name + (d.rating ? " " + "★".repeat(Math.floor(d.rating / 2)) + (d.rating % 2 ? "½" : "") : "") + "\n" + review.value.trim();
    try { await navigator.clipboard.writeText(text); toast("Review copied"); }
    catch { review.select(); toast("Select and copy the text"); }
  });
  copy.style.marginTop = "8px";

  const day = (key, label) => {
    const w = el("label"), i = el("input", "field");
    i.type = "date"; i.setAttribute("aria-label", label);
    if (d[key]) {
      const dt = new Date(d[key]);
      i.value = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
    }
    i.onchange = () => {
      d[key] = i.value ? new Date(i.value + "T12:00").getTime() : null;
      if (key === "finished" && i.value) { d.status = "Finished"; paintSeg(); }
    };
    w.append(el("span", "label", label), i);
    return w;
  };
  const dates = el("div", "dates");
  dates.append(day("started", "Started"), day("finished", "Finished"));

  // Your own lists, like "Co-op with Sam" or "Comfort games". A list exists while a game is on it.
  const lists = el("div", "plats"), newList = el("input", "field"), listRow = el("div", "newlist");
  const paintLists = () => {
    lists.textContent = "";
    for (const name of [...new Set([...allLists(), ...d.lists])]) {
      const c = btn(null, name, () => {
        d.lists = d.lists.includes(name) ? d.lists.filter(n => n !== name) : [...d.lists, name];
        paintLists();
      });
      c.setAttribute("aria-pressed", String(d.lists.includes(name)));
      lists.append(c);
    }
  };
  const addList = () => {
    const typed = newList.value.trim();
    if (!typed) return;
    const name = allLists().find(n => n.toLowerCase() === typed.toLowerCase()) || typed;
    if (!d.lists.includes(name)) d.lists.push(name);
    newList.value = "";
    paintLists();
  };
  newList.maxLength = 30;
  newList.placeholder = "New list name";
  newList.setAttribute("aria-label", "New list name");
  newList.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); addList(); } };
  listRow.append(newList, btn("soft", "Add", addList));
  paintLists();

  let fromLog = 0;
  const hist = el("div"), when = el("input", "field"), much = el("input", "field"), sessions = el("div");
  const iso = t => { const dt = new Date(t); return dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0"); };
  when.type = "date"; when.max = when.value = iso(Date.now()); when.setAttribute("aria-label", "Date played");
  much.type = "number"; much.min = 0; much.step = "any"; much.inputMode = "decimal"; much.placeholder = "Hours"; much.setAttribute("aria-label", "Hours that day");
  const change = n => { fromLog = round(fromLog + n); h.value = Math.max(0, round((+h.value || 0) + n)); };
  const paintLog = () => {
    sessions.textContent = "";
    for (const e of [...d.log].sort((a, b) => b.t - a.t).slice(0, 30)) {
      const r = el("div", "sess"), del = btn(null, "×", () => { d.log = d.log.filter(y => y !== e); change(-e.h); paintLog(); });
      del.setAttribute("aria-label", "Delete this session");
      r.append(el("span", null, new Date(e.t).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })), el("b", null, e.h + " h"), del);
      sessions.append(r);
    }
  };
  const row = el("div", "hist"), addS = btn("soft", "Log it", () => {
    const n = round(+much.value || 0), t = new Date(when.value + "T12:00").getTime();
    if (!(n > 0 && n <= 24 && t <= Date.now() + DAY / 2)) return toast("Pick a past date and up to 24 hours");
    d.log.push({ t, h: n });
    change(n);
    much.value = "";
    paintLog();
  });
  row.append(when, much, addS);
  hist.append(row, sessions);
  paintLog();

  const go_ = btn("cta", isNew ? "Add to shelf" : "Save", () => {
    if (isClosing()) return;
    addList(); // a name typed but not added yet still counts
    const hours = Math.max(0, +h.value || 0);
    const added = round(hours - (g.hours || 0) - fromLog);
    const listed = d.official;
    const achTotal = listed || Math.max(0, Math.floor(+all.value || 0));
    const achDone = listed ? d.got.length : Math.max(0, Math.floor(+done.value || 0));
    const was = g.status;
    delete d.official;
    d.marks[d.source] = d.got;
    if (d.own) g.cover = d.own;
    delete d.own;
    Object.assign(g, d, {
      rating: d.rating || null,
      note: note.value,
      review: review.value.trim(),
      next: next.value.trim(),
      price: +price.value || null,
      achTotal,
      achDone: achTotal ? Math.min(achDone, achTotal) : achDone
    });
    g.hours = hours;
    if (!isNew && added > 0) g.log = [...g.log, { t: Date.now(), h: added }];
    const moved = isNew || g.status !== was;
    if (moved && g.status === "Playing" && !g.started) g.started = Date.now();
    if (moved && g.status === "Finished" && !g.finished) g.finished = Date.now();
    if (g.status !== "Finished") g.finished = null;
    if (isNew) state.list.unshift(g);
    save();
    toast(isNew ? "Added to your shelf" : "Saved");
    close();
  });

  officialList(g, d, official, manual);
  go_.id = "savebtn";
  go_.style.marginTop = "24px";

  const info = el("div"), achs = el("div"), tabs = el("div", "tabs");
  tabs.setAttribute("role", "tablist");
  info.append(seg, el("span", "label", "Platform"), plats, el("span", "label", "Lists"), lists, listRow, el("span", "label", "Your rating"), stars, el("span", "label", "Hours played"), step, dates, el("span", "label", "Next time"), next, el("span", "label", "Review"), review, copy, el("span", "label", "Private notes"), note, el("span", "label", "Play history"), hist, el("span", "label", "What you paid"), price, own, file);
  info.firstChild.style.marginTop = "14px";
  achs.append(manual, official);
  achs.hidden = true;
  for (const [name, panel] of [["Your log", info], ["Achievements", achs]]) {
    const t = btn(null, name, () => {
      info.hidden = panel !== info;
      achs.hidden = panel !== achs;
      [...tabs.children].forEach(n => n.setAttribute("aria-selected", n === t));
    });
    t.setAttribute("role", "tab");
    t.setAttribute("aria-selected", panel === info);
    tabs.append(t);
  }
  const right = el("div", "right");
  right.append(tabs, info, achs, go_);
  b.append(right);
  b.classList.add("game");

  if (!isNew) {
    const t = btn("soft", "▶ Start play timer", () => { startSession(g); close(); });
    t.style.marginTop = "10px";
    right.append(t);
    right.append(btn("remove", "Remove from shelf", () => {
      const at = state.list.indexOf(g);
      state.list.splice(at, 1);
      save();
      close();
      toast("Removed " + g.name, () => state.list.splice(at, 0, g));
    }));
  }
}
