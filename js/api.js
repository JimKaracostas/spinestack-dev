// API helpers for Cloudflare Worker endpoints (accounts, achievements, daily cover, discover).
import { getGuestPlayerId, keepAcc, state } from "./state.js";

export async function accountApi(method, path, data) {
  const r = await fetch("api/" + path, {
    method,
    headers: {
      ...(state.acc.token ? { Authorization: "Bearer " + state.acc.token } : {}),
      ...(data ? { "Content-Type": "application/json" } : {})
    },
    body: data && JSON.stringify(data)
  }).catch(() => { throw new Error("No connection."); });
  if (!(r.headers.get("content-type") || "").includes("json")) {
    throw new Error("Accounts switch on once the app is hosted on Cloudflare.");
  }
  const j = await r.json();
  if (!r.ok) {
    if (r.status === 401 && state.acc.token) {
      state.acc.token = state.acc.user = null;
      keepAcc();
    }
    throw Object.assign(new Error(j.error || "Request failed."), { status: r.status, body: j });
  }
  return j;
}

export async function serverApi(path, params) {
  const r = await fetch("api/" + path + "?" + new URLSearchParams(params), {
    headers: state.acct.code ? { "X-Sync-Code": state.acct.code } : {}
  });
  if (!(r.headers.get("content-type") || "").includes("json")) {
    throw new Error("This needs the app hosted on Cloudflare.");
  }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "The server didn't answer.");
  return j;
}

export async function dailyApi(method, path, data) {
  const player = getGuestPlayerId();
  const suffix = method === "GET" ? (path.includes("?") ? "&" : "?") + "player=" + encodeURIComponent(player) : "";
  const body = data ? { ...data, player } : undefined;
  const r = await fetch("api/" + path + suffix, {
    method,
    headers: {
      ...(state.acc.token ? { Authorization: "Bearer " + state.acc.token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body && JSON.stringify(body)
  }).catch(() => { throw new Error("No connection."); });
  if (!(r.headers.get("content-type") || "").includes("json")) {
    throw new Error("Daily cover needs the app hosted on Cloudflare.");
  }
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error || "Couldn't load today's cover."), { status: r.status });
  return j;
}

export async function discoverApi(path, params) {
  const qs = params ? "?" + new URLSearchParams(params) : "";
  const r = await fetch("api/discover/" + path + qs).catch(() => { throw new Error("No connection."); });
  if (!(r.headers.get("content-type") || "").includes("json")) {
    throw new Error("Discover needs the app hosted on Cloudflare.");
  }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Couldn't load discovery feed.");
  return j;
}

export async function findSteamId(g) {
  if (g.steam) return g.steam;
  const get = async (host, p) => (await fetch("https://" + host + "/w/api.php?" + new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...p }))).json();
  const q = await get("en.wikipedia.org", { action: "query", prop: "pageprops", ppprop: "wikibase_item", redirects: "1", ...(g.wiki ? { pageids: g.wiki } : { titles: g.name }) });
  const id = q.query?.pages?.[0]?.pageprops?.wikibase_item;
  if (id) {
    const c = await get("www.wikidata.org", { action: "wbgetclaims", entity: id, property: "P1733" });
    const app = c.claims?.P1733?.[0]?.mainsnak?.datavalue?.value;
    if (app) return app;
  }
  return searchSteamId(g.name);
}

export async function searchSteamId(name) {
  const r = await fetch("api/find?name=" + encodeURIComponent(name));
  if (!r.ok || !(r.headers.get("content-type") || "").includes("json")) throw new Error("server");
  return (await r.json()).app;
}

export async function fetchSteamAchievements(app) {
  const key = "shelf-life-ach-" + app;
  try { const c = JSON.parse(localStorage.getItem(key)); if (c?.length) return c; } catch {}
  const r = await fetch("api/achievements?app=" + encodeURIComponent(app));
  if (!(r.headers.get("content-type") || "").includes("json")) throw new Error("server");
  const a = await r.json();
  if (!r.ok) throw new Error(a.error || "server");
  try { if (a.length) localStorage.setItem(key, JSON.stringify(a)); } catch {}
  return a;
}

let serverSeen = null;
export async function hasServer() {
  if (serverSeen) return true;
  try {
    const r = await fetch("api/achievements?app=x");
    serverSeen = (r.headers.get("content-type") || "").includes("json");
  } catch { serverSeen = false; }
  return serverSeen;
}

export function rarest(a, got) {
  const x = a.filter(y => got.includes(y.name) && parseFloat(y.pct) > 0).sort((p, q) => parseFloat(p.pct) - parseFloat(q.pct))[0];
  return x ? { name: x.name, pct: x.pct, icon: x.icon } : null;
}
