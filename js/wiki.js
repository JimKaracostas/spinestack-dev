// Wikipedia search helpers and image preloader.
const seenSearches = new Map();

export async function wikiQuery(params) {
  const k = JSON.stringify(params);
  if (seenSearches.has(k)) return seenSearches.get(k);
  const r = await fetch("https://en.wikipedia.org/w/api.php?" + new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
    prop: "pageimages|description",
    piprop: "thumbnail",
    pithumbsize: "400",
    pilicense: "any",
    pilimit: "20",
    ...params
  }));
  if (!r.ok) throw new Error(String(r.status));
  const out = ((await r.json()).query?.pages || []).sort((a, b) => a.index - b.index);
  if (seenSearches.size > 60) seenSearches.delete(seenSearches.keys().next().value);
  seenSearches.set(k, out);
  return out;
}

export async function lookupWikiGame(name) {
  const pages = await wikiQuery({ generator: "search", gsrsearch: name + " video game", gsrlimit: "8" });
  const p = pages.find(p => /\bgame\b/i.test(p.description || "") && !/series|franchise|developer|publisher|company|character|designer/i.test(p.description));
  return p
    ? { wiki: p.pageid, name: p.title.replace(/ \((\d{4} )?(video )?game\)$/i, ""), cover: p.thumbnail?.source || null }
    : { name, cover: null };
}

export const loadImage = src => new Promise(res => {
  if (!src) return res(null);
  const i = new Image();
  if (/^https?:\/\//.test(src)) i.crossOrigin = "anonymous";
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = src;
});
