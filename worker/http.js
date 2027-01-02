// Shared HTTP, text, and validation helpers for the Worker.
export const DAYMS = 864e5;
export const LIFETIME = 4102444800000;
export const LIMIT = 900000;

export const plain = s => String(s || "")
  .toLowerCase()
  .replace(/^(.*?), the\b/, "the $1")
  .replace(/^the /, "")
  .replace(/[^\p{L}\p{N}]/gu, "");

export const decodeHtml = s => String(s || "")
  .replace(/<[^>]*>/g, "")
  .replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1));
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[e.toLowerCase()] || m;
  })
  .trim();

export const err = (message, status = 500) => Object.assign(new Error(message), { status });
export const fail = (error, status = 500) => Response.json({ error }, { status });

export async function getJson(url, init) {
  const r = await fetch(url, init);
  if (!r.ok) throw new Error(new URL(url).hostname + " answered " + r.status);
  return r.json();
}

export async function readBody(request) {
  const t = await request.text();
  if (t.length > LIMIT) throw err("That's too much to sync. Remove some custom covers.", 413);
  try { return JSON.parse(t || "{}"); }
  catch { throw err("Bad request", 400); }
}

const ART_URL = /^https:\/\/([\w-]+\.)*(wikimedia\.org|steamstatic\.com|steamcdn-a\.akamaihd\.net|retroachievements\.org|xboxlive\.com|images\.igdb\.com)\//;
export const safeArt = u => (typeof u === "string" && ART_URL.test(u) ? u : null);
export const clip = (x, n) => String(x || "").slice(0, n);
