// Password hashing, recovery codes, and bearer session helpers.
import { DAYMS, err } from "./http.js";

const enc = new TextEncoder();

export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async s => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

export async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256));
}

export function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// 80 random bits, shown once and stored hashed. Dashes, spaces and case don't matter when typed back.
export const newRecoveryCode = () => randomHex(10).toUpperCase().match(/.{5}/g).join("-");
export const hashRecoveryCode = c => sha(String(c || "").toUpperCase().replace(/[^0-9A-F]/g, ""));

export const publicUser = u => ({ name: u.name, pro: u.pro_until > Date.now(), billing: !!u.customer });

export async function createSession(db, userId) {
  const token = randomHex(32);
  await db.prepare("DELETE FROM sessions WHERE expires<?").bind(Date.now()).run();
  await db.prepare("INSERT INTO sessions(token,user,expires) VALUES(?,?,?)").bind(await sha(token), userId, Date.now() + 60 * DAYMS).run();
  return token;
}

export async function optionalUser(db, request) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (!token) return null;
  return db.prepare("SELECT users.* FROM sessions JOIN users ON users.id=sessions.user WHERE token=? AND expires>?")
    .bind(await sha(token), Date.now())
    .first();
}

export async function signedIn(db, request) {
  const u = await optionalUser(db, request);
  if (!u) throw err("Please sign in again.", 401);
  return u;
}
