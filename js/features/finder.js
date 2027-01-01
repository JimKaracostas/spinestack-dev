// Add a game search sheet and bulk list importer.
import { state } from "../state.js";
import { btn, cover, el, toast } from "../dom.js";
import { lookupWikiGame, wikiQuery } from "../wiki.js";
import { save } from "../sync.js";
import { clearSheetTimer, close, currentSeq, nextSeq, setSheetTimer, sheet } from "../sheet.js";
import { detail } from "./detail.js";

async function search(text, out) {
  const mine = nextSeq();
  let found = [], failed = false;
  try {
    const sets = await Promise.all([
      wikiQuery({ generator: "prefixsearch", gpssearch: text, gpslimit: "15" }),
      wikiQuery({ generator: "search", gsrsearch: text + " video game", gsrlimit: "20" })
    ]);
    const seen = new Set();
    for (const p of sets.flat()) {
      const d = p.description || "";
      if (seen.has(p.pageid) || !/\bgame\b/i.test(d) || /series|franchise|developer|publisher|company|character|designer/i.test(d)) continue;
      seen.add(p.pageid);
      found.push({ wiki: p.pageid, name: p.title.replace(/ \((\d{4} )?(video )?game\)$/i, ""), cover: p.thumbnail?.source || null, desc: d });
    }
  } catch { failed = true; }
  if (mine !== currentSeq()) return;
  out.textContent = "";
  if (failed) out.append(el("p", "status", "Search didn't load. Check your connection and type again."));
  else if (!found.length) out.append(el("p", "status", "No match for that title."));
  for (const g of found.slice(0, 15)) {
    const have = state.list.find(x => x.name === g.name);
    const r = btn("result", null, () => detail(have || { name: g.name, cover: g.cover, wiki: g.wiki }, !have));
    const t = el("span", null, g.name);
    t.append(el("small", null, have ? "On your shelf" : g.desc));
    r.append(cover(g), t);
    out.append(r);
  }
  const own = btn("soft", "Add “" + text + "” without a cover", () => detail({ name: text, cover: null }, true));
  own.style.marginTop = "14px";
  out.append(own);
}

export function importList() {
  const b = sheet(), mine = currentSeq();
  const top = el("div", "top");
  top.append(el("h1", null, "Add a list"), btn("close", "×", close));
  const area = el("textarea", "field");
  area.rows = 8; area.placeholder = "One game per line, up to 50"; area.setAttribute("aria-label", "Your games, one per line");
  const out = el("div");
  const find = btn("cta", "Find these games", async () => {
    const names = [...new Set(area.value.split("\n").map(x => x.trim()).filter(Boolean))].slice(0, 50);
    if (!names.length) return;
    find.disabled = true;
    const found = [];
    let failed = 0;
    for (const [n, name] of names.entries()) {
      find.textContent = "Looking up " + (n + 1) + " of " + names.length;
      try { found.push(await lookupWikiGame(name)); }
      catch { failed++; found.push({ name, cover: null }); }
      if (mine !== currentSeq()) return;
    }
    area.hidden = find.hidden = true;
    if (failed) out.append(el("p", "note", failed + " couldn't be looked up and have no cover."));
    const boxes = [];
    for (const g of found) {
      if (state.list.some(x => x.name === g.name) || boxes.some(x => x.g.name === g.name)) continue;
      const row = el("label", "pick"), c = el("input");
      c.type = "checkbox"; c.checked = true;
      row.append(cover(g), el("span", null, g.name), c);
      out.append(row);
      boxes.push({ c, g });
    }
    if (!boxes.length) { out.append(el("p", "status", "All of these are already on your shelf.")); return; }
    out.append(btn("cta", "Add ticked games to backlog", () => {
      const add = boxes.filter(x => x.c.checked).map(x => ({ ...x.g, status: "Backlog", hours: 0, rating: null, note: "" }));
      state.list.unshift(...add);
      save();
      toast("Added " + add.length + " games");
      close();
    }));
  });
  find.style.marginTop = "12px";
  b.append(top, area, find, out);
}

export function finder(initialQuery = "") {
  const b = sheet();
  const top = el("div", "top");
  top.append(el("h1", null, "Add a game"), btn("close", "×", close));
  const q = el("input", "field");
  q.type = "search"; q.id = "q"; q.placeholder = "Search by title"; q.setAttribute("aria-label", "Search by title");
  const out = el("div");
  out.id = "results"; out.setAttribute("aria-live", "polite");
  const many = btn("soft", "Add a whole list", importList);
  many.style.marginTop = "12px";
  b.append(top, q, out, many);
  q.oninput = () => {
    clearSheetTimer();
    nextSeq();
    out.textContent = "";
    many.hidden = false;
    const t = q.value.trim();
    if (t.length < 2) return;
    many.hidden = true;
    out.append(el("p", "status", "Searching…"));
    setSheetTimer(setTimeout(() => search(t, out), 300));
  };
  if (initialQuery) {
    q.value = initialQuery;
    q.oninput();
  }
  q.focus();
}
