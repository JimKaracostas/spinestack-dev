// Proxies RetroAchievements, Steam, and Xbox achievement APIs using Cloudflare secrets.
import { err, fail, getJson, plain } from "./http.js";

export async function handleFindSteamApp(url) {
  // Steam's own store search, for games Wikidata has no Steam id for. Exact title only, so we never show another game's list.
  const name = (url.searchParams.get("name") || "").slice(0, 100);
  const r = await fetch("https://store.steampowered.com/api/storesearch/?cc=us&l=english&term=" + encodeURIComponent(name), { cf: { cacheTtl: 86400, cacheEverything: true } });
  if (!r.ok) return Response.json({ error: "steam " + r.status }, { status: 502 });
  const exact = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const hit = ((await r.json()).items || []).find(i => i.type === "app" && exact(i.name) === exact(name));
  return Response.json({ app: hit ? String(hit.id) : null });
}

export async function handleSteamAchievements(url, env) {
  const app = url.searchParams.get("app") || "";
  if (!/^\d{1,10}$/.test(app)) return Response.json({ error: "bad app id" }, { status: 400 });
  if (!env.STEAM_KEY) return fail("Add STEAM_KEY as a secret in Cloudflare, then deploy again.", 501);

  const base = "https://api.steampowered.com/ISteamUserStats/";
  const [schemaRes, pctRes] = await Promise.all([
    fetch(base + "GetSchemaForGame/v2/?key=" + encodeURIComponent(env.STEAM_KEY) + "&appid=" + app + "&l=english"),
    fetch(base + "GetGlobalAchievementPercentagesForApp/v2/?gameid=" + app, { cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null)
  ]);
  if (!schemaRes.ok) return fail("steam " + schemaRes.status, 502);

  const schema = await schemaRes.json().catch(() => ({}));
  const pctData = pctRes?.ok ? await pctRes.json().catch(() => ({})) : {};
  const pcts = new Map((pctData.achievementpercentages?.achievements || []).map(p => [String(p.name).toLowerCase(), Number(p.percent)]));

  const list = (schema.game?.availableGameStats?.achievements || []).map(a => {
    const p = pcts.get(String(a.name).toLowerCase());
    return {
      name: a.displayName || a.name,
      desc: a.description || "",
      pct: Number.isFinite(p) ? p.toFixed(1) + "%" : "",
      icon: a.icon ? a.icon.replace(/^http:/, "https:") : null
    };
  }).filter(a => a.name);

  return Response.json(list, { headers: { "Cache-Control": list.length ? "public, max-age=86400" : "no-store" } });
}

let cachedXuid = null;
let cachedXblKey = null;

export async function handleExternalAccounts(url, request, env) {
  const q = k => (url.searchParams.get(k) || "").slice(0, 120);
  const path = url.pathname.slice(5);
  const need = k => { if (!env[k]) throw err("Add " + k + " as a secret in Cloudflare, then deploy again.", 501); };
  const mine = () => {
    if (env.SYNC_CODE && request.headers.get("X-Sync-Code") !== env.SYNC_CODE) {
      throw err("Wrong or missing sync code. Set it in Stats, under Accounts.", 401);
    }
  };
  const number = k => {
    const v = q(k);
    if (!/^\d{1,20}$/.test(v)) throw err("bad " + k, 400);
    return v;
  };

  if (path.startsWith("ra/")) {
    need("RA_KEY");
    const base = "https://retroachievements.org/API/";
    const key = "y=" + encodeURIComponent(env.RA_KEY);
    if (path === "ra/games") {
      const all = await getJson(base + "API_GetGameList.php?" + key + "&f=1&i=" + number("console"), { cf: { cacheTtl: 86400, cacheEverything: true } });
      const want = plain(q("name"));
      if (!want) return Response.json([]);
      return Response.json(all.filter(g => !g.Title.startsWith("~") && plain(g.Title).includes(want)).sort((a, b) => a.Title.length - b.Title.length).slice(0, 8).map(g => ({ id: String(g.ID), name: g.Title })));
    }
    if (path === "ra/achievements") {
      const g = await getJson(base + "API_GetGameExtended.php?" + key + "&i=" + number("game"), { cf: { cacheTtl: 86400, cacheEverything: true } });
      const players = g.NumDistinctPlayers || g.NumDistinctPlayersCasual || 0;
      return Response.json(Object.values(g.Achievements || {}).sort((a, b) => a.DisplayOrder - b.DisplayOrder).map(a => ({
        name: a.Title,
        desc: a.Description,
        pct: players ? (a.NumAwarded / players * 100).toFixed(1) + "%" : "",
        icon: "https://media.retroachievements.org/Badge/" + a.BadgeName + ".png"
      })));
    }
  }

  if (path.startsWith("steam/")) {
    need("STEAM_KEY");
    mine();
    const base = "https://api.steampowered.com/";
    const key = "key=" + encodeURIComponent(env.STEAM_KEY);
    let id = q("user").trim().replace(/\/+$/, "").split("/").pop();
    if (!id) return fail("Enter your Steam profile link or name.", 400);
    if (!/^\d{17}$/.test(id)) {
      const v = await getJson(base + "ISteamUser/ResolveVanityURL/v1/?" + key + "&vanityurl=" + encodeURIComponent(id));
      if (!v.response?.steamid) return fail("No Steam profile with that name.", 404);
      id = v.response.steamid;
    }
    if (path === "steam/library") {
      const r = await getJson(base + "IPlayerService/GetOwnedGames/v1/?" + key + "&include_appinfo=1&include_played_free_games=1&steamid=" + id);
      if (!r.response?.games) return fail("Steam shared no games. Set Game details to Public in your Steam privacy settings.", 404);
      return Response.json(r.response.games.map(g => ({ app: String(g.appid), name: g.name, minutes: g.playtime_forever || 0, last: g.rtime_last_played || 0 })));
    }
    if (path === "steam/unlocked") {
      const res = await fetch(base + "ISteamUserStats/GetPlayerAchievements/v1/?" + key + "&l=english&steamid=" + id + "&appid=" + number("app"));
      const r = await res.json().catch(() => ({}));
      if (!res.ok) return fail(r.playerstats?.error || "api.steampowered.com answered " + res.status, res.status === 403 ? 403 : 502);
      return Response.json((r.playerstats?.achievements || []).filter(a => a.achieved).map(a => a.name || a.apiname));
    }
  }

  if (path.startsWith("xbox/")) {
    need("XBL_KEY");
    mine();
    const xbl = async p => {
      const j = await getJson("https://xbl.io/api/v2/" + p, { headers: { "X-Authorization": env.XBL_KEY, Accept: "application/json", "Accept-Language": "en-US" } });
      const data = j.content || j;
      if (data?.limitType) throw err("Xbox rate limit reached. Try again in a minute.", 429);
      return data;
    };
    let xuid = cachedXblKey === env.XBL_KEY ? cachedXuid : null;
    if (!xuid) {
      const account = await xbl("account");
      xuid = account?.profileUsers?.[0]?.id || account?.people?.[0]?.xuid || account?.xuid;
      if (!xuid) {
        console.error(JSON.stringify({ event: "xbox_account_unexpected", keys: Object.keys(account || {}), code: account?.code, message: account?.message, description: account?.description }));
        return fail(account?.description || account?.message || "Xbox account not found for this key.", 502);
      }
      cachedXblKey = env.XBL_KEY;
      cachedXuid = xuid;
    }
    if (path === "xbox/games") {
      const want = plain(q("name"));
      return Response.json(((await xbl("player/titleHistory/" + xuid)).titles || []).filter(t => want && plain(t.name).includes(want)).slice(0, 8).map(t => ({ id: String(t.titleId), name: t.name })));
    }
    if (path === "xbox/achievements") {
      const r = await xbl("achievements/player/" + xuid + "/" + number("game"));
      return Response.json((r.achievements || []).map(a => ({
        name: a.name,
        desc: a.progressState === "Achieved" ? a.description : a.lockedDescription || a.description,
        pct: a.rarity?.currentPercentage != null ? a.rarity.currentPercentage + "%" : "",
        icon: a.mediaAssets?.find(m => m.type === "Icon")?.url?.replace(/^http:/, "https:") || null,
        done: a.progressState === "Achieved"
      })));
    }
  }

  return fail("not found", 404);
}
