// D1 database setup and rate-limiting helpers.
import { err } from "./http.js";

let ready;

export function ensureTables(db) {
  return ready ||= (async () => {
    const statements = [
      "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,salt TEXT NOT NULL,profile TEXT NOT NULL DEFAULT '{}',library TEXT,version INTEGER NOT NULL DEFAULT 0,pro_until INTEGER NOT NULL DEFAULT 0,customer TEXT,recovery TEXT)",
      "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user INTEGER NOT NULL,expires INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS attempts(k TEXT NOT NULL,at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS daily_games(day TEXT PRIMARY KEY,num INTEGER NOT NULL,name TEXT NOT NULL,wiki INTEGER,steam TEXT,cover TEXT NOT NULL,hint TEXT NOT NULL DEFAULT '',year TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS daily_plays(day TEXT NOT NULL,player TEXT NOT NULL,user_id INTEGER,won INTEGER NOT NULL DEFAULT 0,tries INTEGER NOT NULL DEFAULT 0,done INTEGER NOT NULL DEFAULT 0,guesses TEXT NOT NULL DEFAULT '[]',at INTEGER NOT NULL,PRIMARY KEY(day,player))"
    ];
    for (const q of statements) await db.prepare(q).run();
    // Databases created before recovery codes get the column here.
    await db.prepare("ALTER TABLE users ADD COLUMN recovery TEXT").run().catch(e => {
      if (!/duplicate column/i.test(e.message)) throw e;
    });
  })().catch(e => { ready = null; throw e; });
}

export async function throttle(db, k, max, minutes) {
  const since = Date.now() - minutes * 6e4;
  const row = await db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE k=? AND at>?").bind(k, since).first();
  if ((row?.n || 0) >= max) throw err("Too many tries. Wait a few minutes.", 429);
}

export const noteAttempt = (db, k) => db.prepare("INSERT INTO attempts(k,at) VALUES(?,?)").bind(k, Date.now()).run();
