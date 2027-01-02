// Cloudflare Worker entry point: routes API requests to small modules and serves static assets.
import { fail } from "./worker/http.js";
import { handleAccount } from "./worker/accounts.js";
import { handleExternalAccounts, handleFindSteamApp, handleSteamAchievements } from "./worker/achievements.js";
import { handleDaily } from "./worker/daily.js";
import { handleDiscover } from "./worker/discover.js";
import { handleArt } from "./worker/art.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/find") {
      try { return await handleFindSteamApp(url); }
      catch (e) { return fail(e.message, e.status || 502); }
    }

    if (path === "/api/achievements") {
      try { return await handleSteamAchievements(url, env); }
      catch (e) { return fail(e.message, e.status || 502); }
    }

    if (/^\/api\/(account|billing|u)\//.test(path)) {
      try { return await handleAccount(url, request, env); }
      catch (e) { return fail(e.status ? e.message : "Something went wrong on the server.", e.status || 500); }
    }

    if (/^\/api\/(ra|steam|xbox)\//.test(path)) {
      try { return await handleExternalAccounts(url, request, env); }
      catch (e) { return fail(e.message, e.status || 502); }
    }

    if (path === "/api/daily" || path.startsWith("/api/daily/")) {
      try { return await handleDaily(url, request, env); }
      catch (e) { return fail(e.status ? e.message : "Couldn't load today's cover.", e.status || 500); }
    }

    if (path.startsWith("/api/art/")) {
      try { return await handleArt(url, env); }
      catch (e) { return fail("Couldn't load game art.", e.status || 502); }
    }

    if (path.startsWith("/api/discover/")) {
      try { return await handleDiscover(url); }
      catch (e) { return fail(e.status ? e.message : "Couldn't load discovery feed.", e.status || 502); }
    }

    return env.ASSETS.fetch(request);
  }
};
