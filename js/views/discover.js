// Discover view: trending games, new releases, deals, upcoming, genre/mood browsing, "Because you loved X", and rich game previews.
import { findOnShelf, owned, state } from "../state.js";
import { $, backdrop, btn, cover, el, head, toast } from "../dom.js";
import { discoverApi } from "../api.js";
import { save } from "../sync.js";
import { close, currentSeq, refresh, sheet } from "../sheet.js";
import { detail } from "../features/detail.js";
import { finder } from "../features/finder.js";

const SORTS = [
  ["popular", "Popular"],
  ["new", "New releases"],
  ["deals", "On sale"],
  ["upcoming", "Most wishlisted"]
];

let browseSeq = 0;
let searchDebounce = 0;

function pickShelfSeed(excludeName = null) {
  const pool = owned()
    .filter(g => g.name !== excludeName)
    .sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.hours || 0) - (a.hours || 0));
  if (!pool.length) return owned()[0] || null;
  const top = pool.slice(0, Math.min(8, pool.length));
  return top[Math.floor(Math.random() * top.length)];
}

function quickAdd(game, status = "Wishlist") {
  const have = findOnShelf(game.name, game.app);
  if (have) {
    detail(have);
    return;
  }
  state.list.unshift({
    name: game.name,
    steam: game.app || null,
    cover: game.cover || game.fallbackCover || null,
    platform: "PC",
    status,
    hours: 0,
    rating: null,
    note: ""
  });
  save();
  toast("Added to " + status);
  refresh();
}

function discoverCard(g) {
  const wrap = el("div", "discover-card");
  const have = findOnShelf(g.name, g.app);

  const open = btn("open-btn", null, () => previewGame(g));
  open.setAttribute("aria-label", g.name);
  open.title = g.name;
  open.append(cover(g));

  const title = el("span", "title", g.name);
  const subParts = [];
  if (g.reviewPct) subParts.push(g.reviewPct + " positive");
  else if (g.released) subParts.push(g.released);
  if (g.price) subParts.push(g.price);
  open.append(title, el("small", null, subParts.join(" · ") || "Explore"));
  wrap.append(open);

  if (g.discount) {
    wrap.append(el("span", "pill deal badge-float", g.discount));
  } else if (have) {
    wrap.append(el("span", "pill owned badge-float", have.status));
  }

  const wishBtn = btn("quick-wish", have ? "✓" : "+", e => {
    e.stopPropagation();
    if (have) detail(have);
    else quickAdd(g, "Wishlist");
  });
  wishBtn.setAttribute("aria-pressed", String(!!have));
  wishBtn.setAttribute("aria-label", have ? "Open " + g.name + " on your shelf" : "Add " + g.name + " to Wishlist");
  wishBtn.title = have ? "On your shelf (" + have.status + ")" : "Add to Wishlist";
  wrap.append(wishBtn);

  return wrap;
}

export async function previewGame(g) {
  const b = sheet(), mineSeq = currentSeq();
  const have = findOnShelf(g.name, g.app);

  const topCover = el("div", "cover");
  const x = btn("close", "×", close);
  x.setAttribute("aria-label", "Close");
  x.style.cssText = "display:block;margin:0 0 0 auto";
  const pills = el("div", "preview-meta");
  if (g.review) pills.append(el("span", "pill score", g.review + (g.reviewPct ? " · " + g.reviewPct : "")));
  if (g.discount) pills.append(el("span", "pill deal", g.discount + (g.price ? " · " + g.price : "")));
  else if (g.price) pills.append(el("span", "pill", g.price));
  if (have) pills.append(el("span", "pill owned", "On your shelf · " + have.status));

  topCover.append(backdrop(g), x, cover(g), el("h2", null, g.name), pills);

  const actions = el("div", "preview-actions");
  if (have) {
    const openLog = btn("cta full", "Open on my shelf", () => detail(have));
    actions.append(openLog);
  } else {
    actions.append(
      btn("cta", "+ Wishlist", () => { quickAdd(g, "Wishlist"); close(); }),
      btn("soft", "+ Backlog", () => { quickAdd(g, "Backlog"); close(); }),
      btn("soft full", "Add & edit details", () => detail({ name: g.name, steam: g.app || null, cover: g.cover || g.fallbackCover || null, platform: "PC", status: "Wishlist" }, true))
    );
  }

  const infoBox = el("div");
  infoBox.append(el("p", "status", "Loading details…"));
  const similarBox = el("div");
  b.append(topCover, actions, infoBox, similarBox);

  // Load rich details + similar games in parallel.
  if (g.app) {
    discoverApi("game", { app: g.app }).then(d => {
      if (mineSeq !== currentSeq()) return;
      infoBox.textContent = "";
      if (d.summary) infoBox.append(el("p", "preview-summary", d.summary));
      const metaParts = [];
      if (d.developers?.length) metaParts.push(d.developers.join(", "));
      if (d.released) metaParts.push(d.comingSoon ? "Coming " + d.released : d.released);
      if (d.metacritic) metaParts.push("Metacritic " + d.metacritic);
      if (metaParts.length) infoBox.append(el("p", "note", metaParts.join(" · ")));
      if (d.genres?.length) {
        const row = el("div", "discover-pills");
        d.genres.forEach(gen => row.append(el("span", "pill", gen)));
        infoBox.append(row);
      }
    }).catch(() => {
      if (mineSeq === currentSeq()) infoBox.textContent = "";
    });

    discoverApi("similar", { app: g.app, name: g.name }).then(res => {
      if (mineSeq !== currentSeq() || !res.items?.length) return;
      similarBox.textContent = "";
      similarBox.append(head("More like this"));
      const strip = el("div", "strip");
      res.items.slice(0, 10).forEach(item => strip.append(discoverCard(item)));
      similarBox.append(strip);
    }).catch(() => {});
  } else {
    infoBox.textContent = "";
  }
}

async function loadFeed(container) {
  const d = state.discover;
  if (!d.feed) {
    container.textContent = "";
    container.append(el("p", "status", "Loading games to discover…"));
    try {
      d.feed = await discoverApi("feed");
    } catch (e) {
      container.textContent = "";
      container.append(el("p", "status", e.message || "Couldn't load discovery feed."), btn("soft", "Try again", () => discoverView()));
      return;
    }
  }
  if (state.view !== "discover") return;
  paintDiscover();
}

async function loadBrowse(tag, sort, query) {
  const id = ++browseSeq;
  state.discover.browse = { loading: true, items: [] };
  paintDiscover();
  try {
    const params = { sort };
    if (tag) params.tag = tag;
    if (query) params.q = query;
    const res = await discoverApi("browse", params);
    if (id !== browseSeq) return;
    state.discover.browse = { loading: false, items: res.items || [], total: res.total || 0 };
  } catch (e) {
    if (id !== browseSeq) return;
    state.discover.browse = { loading: false, error: e.message, items: [] };
  }
  if (state.view === "discover") paintDiscover();
}

async function loadSimilar(forceNewSeed = false) {
  const d = state.discover;
  if (!owned().length) return;
  if (forceNewSeed || !d.similarSeed) {
    d.similarSeed = pickShelfSeed(forceNewSeed ? d.similarSeed?.name : null);
  }
  if (!d.similarSeed) return;
  const seed = d.similarSeed;
  d.similar = { loading: true, seed: seed.name, items: [] };
  if (state.view === "discover") paintDiscover();
  try {
    const params = { name: seed.name };
    if (seed.steam) params.app = seed.steam;
    const res = await discoverApi("similar", params);
    if (d.similarSeed?.name !== seed.name) return;
    const fresh = (res.items || []).filter(g => !findOnShelf(g.name, g.app));
    d.similar = { loading: false, seed: seed.name, items: fresh };
  } catch {
    if (d.similarSeed?.name !== seed.name) return;
    d.similar = { loading: false, seed: seed.name, items: [] };
  }
  if (state.view === "discover") paintDiscover();
}

function paintDiscover() {
  const v = $("view-discover");
  const d = state.discover;
  const existingInput = v.querySelector("#discover-q");
  const hadFocus = document.activeElement === existingInput;
  const caret = hadFocus ? existingInput.selectionStart : null;

  v.textContent = "";
  const top = el("div", "top");
  top.append(el("h1", null, "Discover"));
  v.append(top);

  // Search bar for exploring Steam + quick fallback to Wikipedia finder
  const searchRow = el("div", "discover-search");
  const q = el("input", "field");
  q.id = "discover-q";
  q.type = "search";
  q.value = d.query;
  q.placeholder = "Explore by title, series, or genre…";
  q.setAttribute("aria-label", "Search games to discover");
  q.oninput = () => {
    d.query = q.value;
    clearTimeout(searchDebounce);
    const val = q.value.trim();
    if (!val && !d.tag) {
      d.browsing = false;
      d.browse = null;
      paintDiscover();
      return;
    }
    d.browsing = true;
    searchDebounce = setTimeout(() => loadBrowse(d.tag, d.sort, val), 320);
  };
  const wikiBtn = btn("soft", "Any platform", () => finder(d.query.trim()));
  wikiBtn.title = "Search Wikipedia for games on any console";
  searchRow.append(q, wikiBtn);
  v.append(searchRow);

  if (hadFocus) {
    q.focus();
    if (caret != null) q.setSelectionRange(caret, caret);
  }

  const body = el("div");
  v.append(body);

  if (!d.feed) {
    loadFeed(body);
    return;
  }

  // Genre / mood chips
  const chips = el("div", "chips");
  const allChip = btn(null, "Featured", () => {
    d.browsing = false;
    d.tag = "";
    d.query = "";
    d.browse = null;
    paintDiscover();
  });
  allChip.setAttribute("aria-pressed", String(!d.browsing && !d.tag && !d.query.trim()));
  chips.append(allChip);
  for (const t of d.feed.tags || []) {
    const c = btn(null, t.label, () => {
      d.tag = d.tag === t.slug ? "" : t.slug;
      d.browsing = !!(d.tag || d.query.trim());
      if (d.browsing) loadBrowse(d.tag, d.sort, d.query.trim());
      else { d.browse = null; paintDiscover(); }
    });
    c.setAttribute("aria-pressed", String(d.tag === t.slug));
    chips.append(c);
  }
  body.append(chips);

  // Filtered browse or search mode
  if (d.browsing || d.tag || d.query.trim()) {
    const sorts = el("div", "discover-sorts");
    for (const [k, lbl] of SORTS) {
      const s = btn(null, lbl, () => {
        d.sort = k;
        loadBrowse(d.tag, d.sort, d.query.trim());
      });
      s.setAttribute("aria-pressed", String(d.sort === k));
      sorts.append(s);
    }
    body.append(sorts);

    if (!d.browse || d.browse.loading) {
      body.append(el("p", "status", "Finding games…"));
      return;
    }
    if (d.browse.error) {
      body.append(el("p", "status", d.browse.error), btn("soft", "Try again", () => loadBrowse(d.tag, d.sort, d.query.trim())));
      return;
    }
    if (!d.browse.items.length) {
      const empty = el("div", "discover-empty");
      empty.append(el("p", null, "No matches in the store catalog."), btn("soft", "Search Wikipedia instead", () => finder(d.query.trim())));
      body.append(empty);
      return;
    }
    const grid = el("div", "discover-grid");
    d.browse.items.forEach(item => grid.append(discoverCard(item)));
    body.append(grid);
    return;
  }

  // Featured Spotlight hero
  if (d.feed.spotlight) {
    const sp = d.feed.spotlight;
    const have = findOnShelf(sp.name, sp.app);
    const hero = el("div", "discover-hero");
    const art = cover(sp);
    art.onclick = () => previewGame(sp);
    const info = el("div", "info");
    const pills = el("div", "discover-pills");
    if (sp.review) pills.append(el("span", "pill score", sp.review + (sp.reviewPct ? " · " + sp.reviewPct : "")));
    if (sp.discount) pills.append(el("span", "pill deal", sp.discount + (sp.price ? " · " + sp.price : "")));
    else if (sp.price) pills.append(el("span", "pill", sp.price));
    const acts = el("div", "acts");
    acts.append(
      btn("log", have ? "On your shelf" : "+ Wishlist", () => have ? detail(have) : quickAdd(sp, "Wishlist")),
      btn("log ghost", "Details", () => previewGame(sp))
    );
    info.append(el("span", null, "Spotlight"), el("h3", null, sp.name), pills, acts);
    hero.append(backdrop(sp), art, info);
    body.append(hero);
  }

  // Personalized shelf ("Because you loved X")
  if (owned().length) {
    if (!d.similar) {
      loadSimilar(false);
    } else if (d.similar.loading) {
      body.append(head("Because you loved " + d.similar.seed), el("p", "status", "Finding similar games…"));
    } else if (d.similar.items.length) {
      const strip = el("div", "strip");
      d.similar.items.forEach(g => strip.append(discoverCard(g)));
      body.append(head("Because you loved " + d.similar.seed, "Shuffle", () => loadSimilar(true)), strip);
    }
  }

  // Curated shelves
  for (const shelf of d.feed.shelves || []) {
    if (!shelf.items?.length) continue;
    const strip = el("div", "strip");
    shelf.items.forEach(g => strip.append(discoverCard(g)));
    const sortMap = { trending: "popular", new: "new", deals: "deals", upcoming: "upcoming" };
    body.append(head(shelf.title, "See more", () => {
      d.browsing = true;
      d.tag = "";
      d.query = "";
      d.sort = sortMap[shelf.id] || "popular";
      loadBrowse("", d.sort, "");
    }), strip);
  }
}

export function discoverView() {
  paintDiscover();
}
