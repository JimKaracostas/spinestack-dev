// Game art from our own server: search with box art, and character/wallpaper suggestions.
async function ask(path, params) {
  const r = await fetch("api/art/" + path + "?" + new URLSearchParams(params)).catch(() => { throw new Error("No connection."); });
  if (!(r.headers.get("content-type") || "").includes("json")) throw new Error("Game art needs the app hosted on Cloudflare.");
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || "Couldn't load game art.");
  return j;
}

export const searchGames = q => ask("search", { q });
export const gameArt = g => ask("game", { name: g.name, ...(g.steam ? { app: g.steam } : {}), ...(g.igdb ? { igdb: g.igdb } : {}) });

const plain = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export async function lookupGame(name) {
  const hits = await searchGames(name);
  const p = hits.find(h => plain(h.name) === plain(name)) || hits[0];
  return p ? { name: p.name, cover: p.cover, steam: p.steam || null, igdb: p.igdb || null } : { name, cover: null };
}

// Character portraits fill a circle as they are; box art needs zooming in on the middle.
export const avatarCss = url => "url(" + JSON.stringify(String(url)) + ") " +
  (/community_assets|t_cover_big_2x/.test(url) && !/library_600x900/.test(url) ? "center/cover" : "center 25%/180%");

// Older shelves have Wikipedia pictures. Swap each for real box art, but only on an exact title match.
export async function upgradeCovers(list, save) {
  const old = list.filter(g => /wikimedia\.org/.test(g.cover || "")).slice(0, 12);
  let changed = 0;
  for (const g of old) {
    try {
      const hit = (await searchGames(g.name)).find(h => h.cover && plain(h.name) === plain(g.name));
      if (hit) { g.cover = hit.cover; g.steam ||= hit.steam || null; if (hit.igdb) g.igdb = hit.igdb; changed++; }
    } catch { break; }
  }
  if (changed) save();
}
