// Game discoverability feeds powered by Steam's public store APIs.
import { decodeHtml, fail, plain } from "./http.js";

const HARDWARE = /\b(steam deck|steam frame|valve index|steam controller|steam machine|docking station)\b/i;

export const DISCOVER_TAGS = [
  { slug: "rpg", id: 122, label: "RPG" },
  { slug: "action", id: 19, label: "Action" },
  { slug: "indie", id: 492, label: "Indie" },
  { slug: "story", id: 1742, label: "Story Rich" },
  { slug: "roguelike", id: 1716, label: "Roguelike" },
  { slug: "strategy", id: 9, label: "Strategy" },
  { slug: "cozy", id: 1654, label: "Cozy" },
  { slug: "horror", id: 1667, label: "Horror" },
  { slug: "coop", id: 1685, label: "Co-op" },
  { slug: "metroidvania", id: 1628, label: "Metroidvania" },
  { slug: "soulslike", id: 29482, label: "Souls-like" },
  { slug: "puzzle", id: 1664, label: "Puzzle" },
  { slug: "platformer", id: 1625, label: "Platformer" },
  { slug: "adventure", id: 21, label: "Adventure" }
];

// Broad tags that match too many unrelated games when picking "similar to X".
const GENERIC_TAGS = new Set([4182, 3859, 492, 19, 21, 597, 599, 113, 493, 4191, 4166, 4305, 4726, 7481, 1695]);

const portraitCover = app => "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + app + "/library_600x900.jpg";
const headerCover = app => "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + app + "/header.jpg";

export function parseSteamSearchHtml(html) {
  const seen = new Set();
  const items = [];
  const chunks = String(html || "").split(/<a\s+href="https:\/\/store\.steampowered\.com\/app\//).slice(1);
  for (const chunk of chunks) {
    const app = chunk.match(/data-ds-appid="([^"]+)"/)?.[1] || "";
    if (!/^\d+$/.test(app) || seen.has(app)) continue;
    const name = decodeHtml(chunk.match(/<span class="title">([\s\S]*?)<\/span>/)?.[1] || "");
    if (!name || HARDWARE.test(name)) continue;
    seen.add(app);

    const released = decodeHtml(chunk.match(/class="[^"]*search_released[^"]*">([\s\S]*?)<\/div>/)?.[1] || "");
    const rawTooltip = chunk.match(/data-tooltip-html="([^"]+)"/)?.[1] || "";
    const tooltip = decodeHtml(rawTooltip.replace(/&lt;br\s*\/?&gt;/gi, "\n"));
    const review = tooltip.split("\n")[0]?.replace(/\d+%.*$/, "").trim() || "";
    const reviewPct = tooltip.match(/(\d{1,3})%/)?.[1] ? tooltip.match(/(\d{1,3})%/)[1] + "%" : "";
    const discAttr = chunk.match(/data-discount="(\d+)"/)?.[1];
    const discPct = decodeHtml(chunk.match(/class="discount_pct">([\s\S]*?)<\/div>/)?.[1] || "");
    const discount = discPct || (discAttr && +discAttr > 0 ? "-" + discAttr + "%" : "");
    const price = decodeHtml(chunk.match(/class="discount_final_price">([\s\S]*?)<\/div>/)?.[1] || "");
    const capsule = chunk.match(/class="[^"]*search_capsule[^"]*"><img[^>]+src="(https:\/\/[^"]+)"/)?.[1] || headerCover(app);
    const rawTags = chunk.match(/data-ds-tagids="\[([0-9,\s]+)\]"/)?.[1] || "";
    const tags = rawTags ? rawTags.split(",").map(n => +n.trim()).filter(Boolean) : [];

    items.push({
      app,
      name,
      cover: portraitCover(app),
      fallbackCover: capsule,
      released,
      review,
      reviewPct,
      discount,
      price,
      tags
    });
  }
  return items;
}

async function steamBrowse(params, ttl = 1800) {
  const qs = new URLSearchParams({
    query: "",
    start: "0",
    count: "20",
    dynamic_data: "",
    sort_by: "_ASC",
    infinite: "1",
    category1: "998",
    cc: "us",
    l: "english",
    ...params
  });
  const r = await fetch("https://store.steampowered.com/search/results/?" + qs, {
    headers: { "Accept-Language": "en-US,en;q=0.9" },
    cf: { cacheTtl: ttl, cacheEverything: true }
  });
  if (!r.ok) throw new Error("Steam store answered " + r.status);
  const j = await r.json();
  return { items: parseSteamSearchHtml(j.results_html), total: j.total_count || 0 };
}

export async function handleDiscover(url) {
  const path = url.pathname.slice(5); // after /api/

  if (path === "discover/feed") {
    const [trending, newReleases, deals, upcoming] = await Promise.all([
      steamBrowse({ filter: "topsellers", count: "18" }),
      steamBrowse({ filter: "popularnew", count: "18" }),
      steamBrowse({ specials: "1", filter: "topsellers", count: "18" }),
      steamBrowse({ filter: "popularwishlist", count: "18" })
    ]);

    const spotlight =
      trending.items.find(g => g.reviewPct && parseInt(g.reviewPct, 10) >= 85) ||
      newReleases.items[0] ||
      trending.items[0] ||
      null;

    return Response.json({
      spotlight,
      shelves: [
        { id: "trending", title: "Trending now", items: trending.items.slice(0, 14) },
        { id: "new", title: "Popular new releases", items: newReleases.items.slice(0, 14) },
        { id: "deals", title: "On sale right now", items: deals.items.slice(0, 14) },
        { id: "upcoming", title: "Most wishlisted upcoming", items: upcoming.items.slice(0, 14) }
      ],
      tags: DISCOVER_TAGS
    }, { headers: { "Cache-Control": "public, max-age=1800" } });
  }

  if (path === "discover/browse") {
    const slug = (url.searchParams.get("tag") || "").toLowerCase();
    const sort = (url.searchParams.get("sort") || "popular").toLowerCase();
    const term = (url.searchParams.get("q") || "").trim().slice(0, 80);
    const tag = DISCOVER_TAGS.find(t => t.slug === slug);

    const params = { count: "24" };
    if (tag) params.tags = String(tag.id);
    if (term) params.term = term;
    if (sort === "new") params.filter = "popularnew";
    else if (sort === "deals") { params.specials = "1"; params.filter = "topsellers"; }
    else if (sort === "upcoming") params.filter = "popularwishlist";
    else if (!term) params.filter = "topsellers";

    const res = await steamBrowse(params, 900);
    return Response.json({
      tag: tag || null,
      sort,
      items: res.items,
      total: res.total
    }, { headers: { "Cache-Control": "public, max-age=900" } });
  }

  if (path === "discover/similar") {
    const name = (url.searchParams.get("name") || "").trim().slice(0, 100);
    const app = (url.searchParams.get("app") || "").trim();
    if (!name && !/^\d{1,10}$/.test(app)) return fail("Pass a game name or Steam app id.", 400);

    // Search Steam for the seed title to grab its exact community tag IDs.
    const found = await steamBrowse({ term: name || app, count: "8" }, 3600);
    const seed =
      found.items.find(i => /^\d+$/.test(app) && i.app === app) ||
      found.items.find(i => plain(i.name) === plain(name)) ||
      found.items[0];

    if (!seed || !seed.tags.length) {
      return Response.json({ seed: name || app, items: [] }, { headers: { "Cache-Control": "public, max-age=1800" } });
    }

    const specific = seed.tags.filter(t => !GENERIC_TAGS.has(t));
    const chosenTags = (specific.length >= 2 ? specific : seed.tags).slice(0, 2);
    let rec = await steamBrowse({ tags: chosenTags.join(","), filter: "topsellers", count: "20" }, 1800);
    if (rec.items.length < 5 && chosenTags.length > 1) {
      rec = await steamBrowse({ tags: String(chosenTags[0]), filter: "topsellers", count: "20" }, 1800);
    }

    const seedPlain = plain(seed.name);
    const items = rec.items.filter(i => i.app !== seed.app && plain(i.name) !== seedPlain).slice(0, 14);
    return Response.json({ seed: seed.name, app: seed.app, items }, { headers: { "Cache-Control": "public, max-age=1800" } });
  }

  if (path === "discover/game") {
    const app = url.searchParams.get("app") || "";
    if (!/^\d{1,10}$/.test(app)) return fail("bad app id", 400);
    const r = await fetch("https://store.steampowered.com/api/appdetails?appids=" + app + "&cc=us&l=english", {
      cf: { cacheTtl: 21600, cacheEverything: true }
    });
    if (!r.ok) return fail("Steam store answered " + r.status, 502);
    const data = (await r.json())?.[app]?.data;
    if (!data) return fail("Game details not found on Steam.", 404);

    const p = data.price_overview;
    return Response.json({
      app,
      name: data.name,
      cover: portraitCover(app),
      fallbackCover: data.header_image || headerCover(app),
      summary: decodeHtml(data.short_description || ""),
      released: data.release_date?.date || "",
      comingSoon: !!data.release_date?.coming_soon,
      genres: (data.genres || []).map(g => g.description).slice(0, 5),
      developers: (data.developers || []).slice(0, 2),
      metacritic: data.metacritic?.score || null,
      price: data.is_free ? "Free" : p?.final_formatted || "",
      discount: p?.discount_percent ? "-" + p.discount_percent + "%" : "",
      platforms: [
        data.platforms?.windows && "Windows",
        data.platforms?.mac && "Mac",
        data.platforms?.linux && "Linux"
      ].filter(Boolean)
    }, { headers: { "Cache-Control": "public, max-age=21600" } });
  }

  return fail("not found", 404);
}
