// Box art, character avatars and wallpapers.
// Box art: IGDB covers every platform and needs free Twitch app keys (IGDB_ID, IGDB_SECRET). Without them, Steam's own art.
// Avatars and wallpapers: the official ones each game publishes for the Steam Points Shop, plus IGDB's character portraits.
import { fail, plain } from "./http.js";

const STEAM_ASSETS = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/";
const ITEMS = "https://shared.fastly.steamstatic.com/community_assets/images/items/";
const IGDB_IMG = "https://images.igdb.com/igdb/image/upload/";
const AVATAR = 15, BACKGROUND = 3; // Steam community item classes
const dayCache = { cf: { cacheTtlByStatus: { "200-299": 86400, "300-599": 0 }, cacheEverything: true } };

export const steamCover = app => STEAM_ASSETS + app + "/library_600x900.jpg";
export const hasIgdb = env => !!(env.IGDB_ID && env.IGDB_SECRET);
const appFromSites = sites => (sites || []).map(s => String(s.url).match(/store\.steampowered\.com\/app\/(\d+)/)?.[1]).find(Boolean) || null;

let token = null;
async function igdb(env, endpoint, body) {
  if (!token || token.id !== env.IGDB_ID || token.until < Date.now()) {
    const r = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: env.IGDB_ID, client_secret: env.IGDB_SECRET, grant_type: "client_credentials" })
    });
    if (!r.ok) throw new Error("Twitch refused the IGDB keys (" + r.status + ")");
    const j = await r.json();
    token = { id: env.IGDB_ID, value: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000 };
  }
  const r = await fetch("https://api.igdb.com/v4/" + endpoint, {
    method: "POST",
    headers: { "Client-ID": env.IGDB_ID, Authorization: "Bearer " + token.value, Accept: "application/json" },
    body
  });
  if (!r.ok) {
    if (r.status === 401) token = null;
    throw new Error("IGDB answered " + r.status);
  }
  return r.json();
}

const quoted = s => '"' + String(s).replace(/["\\;]/g, " ").trim() + '"';
const GAME_FIELDS = "fields name,cover.image_id,first_release_date,platforms.abbreviation,websites.url;";

export function fromIgdb(g) {
  const year = g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : "";
  const on = (g.platforms || []).map(p => p.abbreviation).filter(Boolean).slice(0, 4).join(", ");
  return {
    igdb: g.id,
    name: g.name,
    steam: appFromSites(g.websites),
    cover: g.cover?.image_id ? IGDB_IMG + "t_cover_big_2x/" + g.cover.image_id + ".jpg" : null,
    desc: [year, on].filter(Boolean).join(", ") || "Video game"
  };
}

async function steamSearch(term) {
  const r = await fetch("https://store.steampowered.com/api/storesearch/?cc=us&l=english&term=" + encodeURIComponent(term), dayCache);
  if (!r.ok) throw new Error("Steam answered " + r.status);
  return ((await r.json()).items || []).filter(i => i.type === "app").map(i => ({
    name: i.name, steam: String(i.id), cover: steamCover(i.id), fallbackCover: i.tiny_image || null, desc: "On Steam"
  }));
}

export async function searchGames(env, term) {
  if (hasIgdb(env)) {
    // A bad key shouldn't take search down, so Steam is the backup.
    try { return (await igdb(env, "games", "search " + quoted(term) + "; " + GAME_FIELDS + " limit 20;")).map(fromIgdb); }
    catch (e) { console.error(e.message); }
  }
  return steamSearch(term);
}

// Well-known games with box art, for the daily cover.
export async function popularGames(env, offset) {
  if (!hasIgdb(env)) return [];
  const rows = await igdb(env, "games", GAME_FIELDS + " where cover != null & total_rating_count > 150 & version_parent = null; sort total_rating_count desc; limit 30; offset " + offset + ";");
  return rows.map(fromIgdb).filter(g => g.cover);
}

async function pointsShop(env, app, type) {
  const q = new URLSearchParams({ "appids[0]": app, "community_item_classes[0]": String(type), count: "40", language: "english" });
  if (env.STEAM_KEY) q.set("key", env.STEAM_KEY);
  const r = await fetch("https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/?" + q, dayCache);
  if (!r.ok) throw new Error("Points Shop answered " + r.status);
  return ((await r.json()).response?.definitions || []).flatMap(d => {
    const data = d.community_item_data || {};
    // Animated items keep a still picture in item_image_large, which is what we use.
    const file = data.item_image_large || data.item_image_small;
    if (!/^[\w.-]+$/.test(file || "")) return [];
    return [{ url: ITEMS + app + "/" + file, name: data.item_title || data.item_name || "" }];
  });
}

async function gameArt(env, name, app, igdbId) {
  const avatars = [], backs = [];
  const problems = [];
  const attempt = async fn => { try { await fn(); } catch (e) { problems.push(e.message); } };

  let entry = null;
  if (hasIgdb(env)) {
    await attempt(async () => {
      const fields = "fields name,websites.url,artworks.image_id,screenshots.image_id;";
      const rows = await igdb(env, "games", /^\d+$/.test(igdbId) ? fields + " where id = " + igdbId + ";" : "search " + quoted(name) + "; " + fields + " limit 10;");
      entry = rows.find(g => plain(g.name) === plain(name)) || (/^\d+$/.test(igdbId) ? rows[0] : null);
    });
    app ||= appFromSites(entry?.websites);
  }
  if (!app && name) {
    await attempt(async () => { app = (await steamSearch(name)).find(g => plain(g.name) === plain(name))?.steam || null; });
  }

  if (app) {
    await Promise.all([
      attempt(async () => avatars.push(...await pointsShop(env, app, AVATAR))),
      attempt(async () => backs.push(...await pointsShop(env, app, BACKGROUND)))
    ]);
    backs.unshift({ url: STEAM_ASSETS + app + "/library_hero.jpg", name: "Key art" });
  }

  if (entry) {
    await attempt(async () => {
      const people = await igdb(env, "characters", "fields name,mug_shot.image_id; where games = (" + entry.id + ") & mug_shot != null; limit 30;");
      avatars.push(...people.filter(p => p.mug_shot?.image_id).map(p => ({ url: IGDB_IMG + "t_cover_big_2x/" + p.mug_shot.image_id + ".jpg", name: p.name })));
    });
    backs.push(...[...(entry.artworks || []), ...(entry.screenshots || [])].slice(0, 16).map(a => ({ url: IGDB_IMG + "t_720p/" + a.image_id + ".jpg", name: "Artwork" })));
  }
  return { avatars, backs, problems };
}

export async function handleArt(url, env) {
  const path = url.pathname.slice(5);
  const q = k => (url.searchParams.get(k) || "").trim().slice(0, 100);

  if (path === "art/search") {
    if (q("q").length < 2) return Response.json([]);
    return Response.json(await searchGames(env, q("q")), { headers: { "Cache-Control": "public, max-age=3600" } });
  }

  if (path === "art/game") {
    const app = /^\d{1,10}$/.test(q("app")) ? q("app") : null;
    if (!app && !q("name")) return fail("Pick a game.", 400);
    const { avatars, backs, problems } = await gameArt(env, q("name"), app, q("igdb"));
    if (problems.length) console.error(problems.join("; "));
    // Don't let a half-answer sit in caches.
    return Response.json({ avatars, backs, igdb: hasIgdb(env), problems: problems.length }, {
      headers: { "Cache-Control": problems.length ? "no-store" : "public, max-age=86400" }
    });
  }

  return fail("not found", 404);
}
