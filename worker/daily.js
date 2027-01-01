// Truly daily server-locked cover guessing game backed by D1.
import { DAYMS, err, fail, plain, readBody } from "./http.js";
import { ensureTables } from "./db.js";
import { optionalUser } from "./auth.js";

const EPOCH = Date.UTC(2027, 0, 1);
const MAX_TRIES = 5;
const WIKI_UA = "Spinestack/1.0 (https://github.com/JimKaracostas/spinestack-dev)";

export function utcDay(offsetDays = 0, now = Date.now()) {
  const d = new Date(now + offsetDays * DAYMS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayNum(dayStr) {
  const [y, m, d] = dayStr.split("-").map(Number);
  return Math.max(1, Math.floor((Date.UTC(y, m - 1, d) - EPOCH) / DAYMS) + 1);
}

export function nextUtcMidnight(now = Date.now()) {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

function cleanHint(desc, title) {
  const year = (desc || "").match(/\b(19[789]\d|20[0123]\d)\b/)?.[1] || "";
  let hint = String(desc || "")
    .replace(/\b(19[789]\d|20[0123]\d)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (title) {
    const words = title.split(/\s+/).filter(w => w.length > 3);
    for (const w of words) {
      hint = hint.replace(new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "gi"), "•••");
    }
  }
  return { year, hint: hint.replace(/^[,.\-–:\s]+|[,.\-–:\s]+$/g, "") };
}

async function pickCandidateFromWiki(num, usedNames, usedWikis) {
  const baseOffset = (num * 37 + 13) % 360;
  for (let round = 0; round < 3; round++) {
    const offset = (baseOffset + round * 19) % 380;
    const url = "https://en.wikipedia.org/w/api.php?" + new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      generator: "search",
      gsrsearch: 'hastemplate:"Infobox video game"',
      gsrsort: "incoming_links_desc",
      gsrlimit: "12",
      gsroffset: String(offset),
      prop: "pageimages|description",
      piprop: "thumbnail",
      pithumbsize: "500",
      pilicense: "any"
    });
    const r = await fetch(url, { headers: { "User-Agent": WIKI_UA } });
    if (!r.ok) continue;
    const pages = ((await r.json()).query?.pages || []).sort((a, b) => a.index - b.index);
    for (const p of pages) {
      const desc = p.description || "";
      if (!p.thumbnail?.source) continue;
      if (!/\bgame\b/i.test(desc) || /series|franchise|developer|publisher|company|character|console|list of|engine/i.test(desc)) continue;
      const name = p.title.replace(/ \((\d{4} )?(video )?game\)$/i, "").trim();
      if (!name || usedWikis.has(p.pageid) || usedNames.has(plain(name))) continue;
      const { year, hint } = cleanHint(desc, name);
      return { name, wiki: p.pageid, steam: null, cover: p.thumbnail.source, year, hint };
    }
  }
  return null;
}

async function pickCandidateFromSteam(num, usedNames) {
  const r = await fetch("https://store.steampowered.com/api/featuredcategories?cc=us&l=english");
  if (!r.ok) return null;
  const fc = await r.json();
  const pool = [...(fc.top_sellers?.items || []), ...(fc.specials?.items || []), ...(fc.new_releases?.items || [])]
    .filter(i => i?.id && i?.name && !/steam deck|steam frame|valve index|steam controller/i.test(i.name));
  for (let i = 0; i < pool.length; i++) {
    const g = pool[(num * 7 + i) % pool.length];
    if (usedNames.has(plain(g.name))) continue;
    return {
      name: g.name,
      wiki: null,
      steam: String(g.id),
      cover: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + g.id + "/library_600x900.jpg",
      year: "",
      hint: "Popular PC game"
    };
  }
  return null;
}

export async function getOrCreateDailyGame(db, dayStr) {
  let row = await db.prepare("SELECT * FROM daily_games WHERE day=?").bind(dayStr).first();
  if (row) return row;

  const num = dayNum(dayStr);
  const existing = (await db.prepare("SELECT name, wiki FROM daily_games").all()).results || [];
  const usedNames = new Set(existing.map(x => plain(x.name)));
  const usedWikis = new Set(existing.map(x => x.wiki).filter(Boolean));

  const picked = (await pickCandidateFromWiki(num, usedNames, usedWikis).catch(() => null)) || (await pickCandidateFromSteam(num, usedNames).catch(() => null));
  if (!picked) throw err("Could not pick today's cover right now. Try again in a moment.", 502);

  await db.prepare(
    "INSERT OR IGNORE INTO daily_games(day,num,name,wiki,steam,cover,hint,year,created) VALUES(?,?,?,?,?,?,?,?,?)"
  ).bind(dayStr, num, picked.name, picked.wiki, picked.steam, picked.cover, picked.hint, picked.year, Date.now()).run();

  return db.prepare("SELECT * FROM daily_games WHERE day=?").bind(dayStr).first();
}

function resolvePlayerKey(user, rawPlayer) {
  if (user) return "u:" + user.id;
  const p = String(rawPlayer || "").trim();
  if (/^[a-z0-9_-]{8,64}$/i.test(p)) return "g:" + p;
  return null;
}

function computeStreaks(rows, todayStr) {
  const wonDays = new Set(rows.filter(r => r.won).map(r => r.day));
  const sorted = [...wonDays].sort();
  let best = 0, run = 0, prevMs = null;
  for (const d of sorted) {
    const [y, m, day] = d.split("-").map(Number);
    const ms = Date.UTC(y, m - 1, day);
    run = prevMs !== null && ms - prevMs === DAYMS ? run + 1 : 1;
    best = Math.max(best, run);
    prevMs = ms;
  }
  // Current streak counts back from today (or yesterday if today isn't solved yet).
  let current = 0;
  let offset = wonDays.has(todayStr) ? 0 : -1;
  while (wonDays.has(utcDay(offset))) {
    current++;
    offset--;
  }
  return { streak: current, bestStreak: best, totalWon: wonDays.size };
}

function buildHints(row, tries, done) {
  return {
    year: (done || tries >= 2) && row.year ? row.year : null,
    desc: (done || tries >= 3) && row.hint ? row.hint : null
  };
}

async function dayStats(db, dayStr) {
  const s = await db.prepare("SELECT COUNT(*) AS played, COALESCE(SUM(won),0) AS solved FROM daily_plays WHERE day=? AND done=1").bind(dayStr).first();
  const played = s?.played || 0;
  const solved = s?.solved || 0;
  return { played, solved, solveRate: played ? Math.round(solved / played * 100) : null };
}

async function playerSummary(db, playerKey, todayStr, row) {
  if (!playerKey) {
    return {
      mine: { guesses: [], tries: 0, done: false, won: false, hints: buildHints(row, 0, false), answer: null },
      streak: 0,
      bestStreak: 0,
      totalWon: 0,
      history: []
    };
  }
  const allRows = (await db.prepare("SELECT day, won, tries, done, guesses FROM daily_plays WHERE player=? ORDER BY day DESC LIMIT 60").bind(playerKey).all()).results || [];
  const todayPlay = allRows.find(r => r.day === todayStr);
  const guesses = todayPlay ? JSON.parse(todayPlay.guesses || "[]") : [];
  const done = !!todayPlay?.done;
  const won = !!todayPlay?.won;
  const tries = todayPlay?.tries || 0;
  const streaks = computeStreaks(allRows, todayStr);

  const byDay = new Map(allRows.map(r => [r.day, r]));
  const history = [];
  for (let i = 6; i >= 0; i--) {
    const d = utcDay(-i);
    const hit = byDay.get(d);
    history.push({ day: d, status: !hit?.done ? "none" : hit.won ? "won" : "lost", tries: hit?.tries || 0 });
  }

  return {
    mine: {
      guesses,
      tries,
      done,
      won,
      hints: buildHints(row, tries, done),
      answer: done ? { name: row.name, wiki: row.wiki, steam: row.steam, cover: row.cover, year: row.year, hint: row.hint } : null
    },
    ...streaks,
    history
  };
}

export async function handleDaily(url, request, env) {
  if (!env.DB) throw err("Daily cover needs a D1 database bound as DB in Cloudflare.", 501);
  const db = env.DB;
  await ensureTables(db);
  const path = url.pathname.slice(5); // after /api/

  if (request.method === "GET" && path === "daily") {
    const todayStr = utcDay();
    const row = await getOrCreateDailyGame(db, todayStr);
    const user = await optionalUser(db, request);
    const playerKey = resolvePlayerKey(user, url.searchParams.get("player"));
    const [stats, summary, prev] = await Promise.all([
      dayStats(db, todayStr),
      playerSummary(db, playerKey, todayStr, row),
      db.prepare("SELECT day, num, name, wiki, steam, cover FROM daily_games WHERE day=?").bind(utcDay(-1)).first()
    ]);

    return Response.json({
      day: row.day,
      num: row.num,
      nextAt: nextUtcMidnight(),
      maxTries: MAX_TRIES,
      image: "/api/daily/image?day=" + encodeURIComponent(row.day),
      signedIn: !!user,
      stats,
      ...summary,
      yesterday: prev ? { day: prev.day, num: prev.num, name: prev.name, wiki: prev.wiki, steam: prev.steam, cover: prev.cover } : null
    }, { headers: { "Cache-Control": "no-store" } });
  }

  if (request.method === "GET" && path === "daily/image") {
    const day = url.searchParams.get("day") || utcDay();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > utcDay()) return fail("Not available.", 404);
    const row = await db.prepare("SELECT cover FROM daily_games WHERE day=?").bind(day).first();
    if (!row?.cover) return fail("Not found.", 404);
    const imgRes = await fetch(row.cover, { headers: { "User-Agent": WIKI_UA }, cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!imgRes.ok) return fail("Cover unavailable.", 502);
    return new Response(imgRes.body, {
      headers: {
        "Content-Type": imgRes.headers.get("content-type") || "image/jpeg",
        "Cache-Control": "public, max-age=86400"
      }
    });
  }

  if (request.method === "POST" && path === "daily/guess") {
    const b = await readBody(request);
    const todayStr = utcDay();
    if (b.day && b.day !== todayStr) return fail("That daily cover has rolled over to a new day.", 409);

    const user = await optionalUser(db, request);
    const playerKey = resolvePlayerKey(user, b.player);
    if (!playerKey) return fail("Missing player id.", 400);

    const guessText = String(b.guess || "").trim().slice(0, 120);
    if (!guessText) return fail("Pick a game to guess.", 400);

    const row = await getOrCreateDailyGame(db, todayStr);
    const existing = await db.prepare("SELECT * FROM daily_plays WHERE day=? AND player=?").bind(todayStr, playerKey).first();
    let guesses = existing ? JSON.parse(existing.guesses || "[]") : [];
    let won = !!existing?.won;
    let done = !!existing?.done;
    let tries = existing?.tries || 0;
    let duplicate = false;
    let correct = false;

    if (!done) {
      const guessPlain = plain(guessText);
      if (guesses.some(g => plain(g) === guessPlain)) {
        duplicate = true;
      } else {
        correct = (b.wiki && row.wiki && Number(b.wiki) === Number(row.wiki)) || guessPlain === plain(row.name);
        guesses.push(guessText);
        tries = guesses.length;
        if (correct) { won = true; done = true; }
        else if (tries >= MAX_TRIES) { done = true; }

        await db.prepare(
          "INSERT INTO daily_plays(day,player,user_id,won,tries,done,guesses,at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(day,player) DO UPDATE SET user_id=excluded.user_id,won=excluded.won,tries=excluded.tries,done=excluded.done,guesses=excluded.guesses,at=excluded.at"
        ).bind(todayStr, playerKey, user?.id || null, won ? 1 : 0, tries, done ? 1 : 0, JSON.stringify(guesses), Date.now()).run();
      }
    }

    const [stats, summary] = await Promise.all([
      dayStats(db, todayStr),
      playerSummary(db, playerKey, todayStr, row)
    ]);

    return Response.json({
      day: row.day,
      num: row.num,
      correct,
      duplicate,
      stats,
      ...summary
    }, { headers: { "Cache-Control": "no-store" } });
  }

  return fail("not found", 404);
}
