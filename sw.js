// App files: network first, so a new upload shows up. Covers: saved copy first, so the shelf is instant and works offline.
const APP="spinestack",ART="spinestack-art",ART_HOSTS=/(^|\.)(wikimedia\.org|steamstatic\.com|steamcdn-a\.akamaihd\.net|retroachievements\.org|xboxlive\.com|images\.igdb\.com)$/;
self.addEventListener("fetch",e=>{
 const q=e.request,u=new URL(q.url);
 if(q.method!=="GET")return;
 if(q.destination==="image"&&ART_HOSTS.test(u.hostname)){
  e.respondWith(caches.open(ART).then(async c=>{
   const hit=await c.match(q);if(hit)return hit;
   const r=await fetch(q);
   if(r.ok){await c.put(q,r.clone());const keys=await c.keys();if(keys.length>400)await c.delete(keys[0])}
   return r;
  }));
 }else if(u.origin===location.origin&&!u.pathname.startsWith("/api/")){
  e.respondWith(fetch(q).then(r=>{if(r.ok){const copy=r.clone();caches.open(APP).then(c=>c.put(q,copy))}return r}).catch(()=>caches.match(q)));
 }
});
