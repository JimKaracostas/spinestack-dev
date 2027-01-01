// Cloudflare Worker: proxies achievement APIs and stores synced accounts in D1.

const plain=s=>String(s).toLowerCase().replace(/^(.*?), the\b/,"the $1").replace(/^the /,"").replace(/[^\p{L}\p{N}]/gu,"");
const fail=(error,status)=>Response.json({error},{status});
async function getJson(url,init){const r=await fetch(url,init);if(!r.ok)throw new Error(new URL(url).hostname+" answered "+r.status);return r.json()}

// Keys live in Cloudflare secrets and never reach the browser.
async function accounts(url,request,env){
 const q=k=>(url.searchParams.get(k)||"").slice(0,120),path=url.pathname.slice(5);
 const need=k=>{if(!env[k])throw Object.assign(new Error("Add "+k+" as a secret in Cloudflare, then deploy again."),{status:501})};
 const mine=()=>{if(env.SYNC_CODE&&request.headers.get("X-Sync-Code")!==env.SYNC_CODE)throw Object.assign(new Error("Wrong or missing sync code. Set it in Stats, under Accounts."),{status:401})};
 const number=k=>{const v=q(k);if(!/^\d{1,20}$/.test(v))throw Object.assign(new Error("bad "+k),{status:400});return v};

 if(path.startsWith("ra/")){
  need("RA_KEY");const base="https://retroachievements.org/API/",key="y="+encodeURIComponent(env.RA_KEY);
  if(path==="ra/games"){
   const all=await getJson(base+"API_GetGameList.php?"+key+"&f=1&i="+number("console"),{cf:{cacheTtl:86400,cacheEverything:true}});
   const want=plain(q("name"));if(!want)return Response.json([]);
   return Response.json(all.filter(g=>!g.Title.startsWith("~")&&plain(g.Title).includes(want)).sort((a,b)=>a.Title.length-b.Title.length).slice(0,8).map(g=>({id:String(g.ID),name:g.Title})));
  }
  if(path==="ra/achievements"){
   const g=await getJson(base+"API_GetGameExtended.php?"+key+"&i="+number("game"),{cf:{cacheTtl:86400,cacheEverything:true}});
   const players=g.NumDistinctPlayers||g.NumDistinctPlayersCasual||0;
   return Response.json(Object.values(g.Achievements||{}).sort((a,b)=>a.DisplayOrder-b.DisplayOrder).map(a=>({name:a.Title,desc:a.Description,pct:players?(a.NumAwarded/players*100).toFixed(1)+"%":"",icon:"https://media.retroachievements.org/Badge/"+a.BadgeName+".png"})));
  }
 }
 if(path.startsWith("steam/")){
  need("STEAM_KEY");mine();const base="https://api.steampowered.com/",key="key="+encodeURIComponent(env.STEAM_KEY);
  let id=q("user").trim().replace(/\/+$/,"").split("/").pop();
  if(!id)return fail("Enter your Steam profile link or name.",400);
  if(!/^\d{17}$/.test(id)){
   const v=await getJson(base+"ISteamUser/ResolveVanityURL/v1/?"+key+"&vanityurl="+encodeURIComponent(id));
   if(!v.response?.steamid)return fail("No Steam profile with that name.",404);id=v.response.steamid;
  }
  if(path==="steam/library"){
   const r=await getJson(base+"IPlayerService/GetOwnedGames/v1/?"+key+"&include_appinfo=1&include_played_free_games=1&steamid="+id);
   if(!r.response?.games)return fail("Steam shared no games. Set Game details to Public in your Steam privacy settings.",404);
   return Response.json(r.response.games.map(g=>({app:String(g.appid),name:g.name,minutes:g.playtime_forever||0,last:g.rtime_last_played||0})));
  }
  if(path==="steam/unlocked"){
   const res=await fetch(base+"ISteamUserStats/GetPlayerAchievements/v1/?"+key+"&l=english&steamid="+id+"&appid="+number("app"));
   const r=await res.json().catch(()=>({}));
   if(!res.ok)return fail(r.playerstats?.error||"api.steampowered.com answered "+res.status,res.status===403?403:502);
   return Response.json((r.playerstats?.achievements||[]).filter(a=>a.achieved).map(a=>a.name||a.apiname));
  }
 }
 if(path.startsWith("xbox/")){
  need("XBL_KEY");mine();
  const xbl=async p=>{const j=await getJson("https://xbl.io/api/v2/"+p,{headers:{"X-Authorization":env.XBL_KEY,"Accept":"application/json","Accept-Language":"en-US"}});return j.content||j};
  const account=await xbl("account"),xuid=account?.profileUsers?.[0]?.id||account?.people?.[0]?.xuid||account?.xuid;
  if(!xuid){
   console.error(JSON.stringify({event:"xbox_account_unexpected",keys:Object.keys(account||{}),code:account?.code,message:account?.message,description:account?.description}));
   return fail(account?.description||account?.message||"Xbox account not found for this key.",502);
  }
  if(path==="xbox/games"){
   const want=plain(q("name"));
   return Response.json(((await xbl("player/titleHistory/"+xuid)).titles||[]).filter(t=>want&&plain(t.name).includes(want)).slice(0,8).map(t=>({id:String(t.titleId),name:t.name})));
  }
  if(path==="xbox/achievements"){
   const r=await xbl("achievements/player/"+xuid+"/"+number("game"));
   return Response.json((r.achievements||[]).map(a=>({name:a.name,desc:a.progressState==="Achieved"?a.description:a.lockedDescription||a.description,pct:a.rarity?.currentPercentage!=null?a.rarity.currentPercentage+"%":"",icon:a.mediaAssets?.find(m=>m.type==="Icon")?.url?.replace(/^http:/,"https:")||null,done:a.progressState==="Achieved"})));
  }
 }
 return fail("not found",404);
}

/* ---------- accounts (D1 database bound as DB) ---------- */
const DAYMS=864e5,LIFETIME=4102444800000,LIMIT=900000;
const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const sha=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
async function hashPassword(password,salt){
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(salt),iterations:100000},key,256));
}
const same=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0};
const err=(m,s)=>Object.assign(new Error(m),{status:s});
let ready;
function tables(db){
 return ready||=(async()=>{for(const q of [
  "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE NOT NULL,hash TEXT NOT NULL,salt TEXT NOT NULL,profile TEXT NOT NULL DEFAULT '{}',library TEXT,version INTEGER NOT NULL DEFAULT 0,pro_until INTEGER NOT NULL DEFAULT 0,customer TEXT,recovery TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user INTEGER NOT NULL,expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS attempts(k TEXT NOT NULL,at INTEGER NOT NULL)"])await db.prepare(q).run();
  // databases made before recovery codes get the column here
  await db.prepare("ALTER TABLE users ADD COLUMN recovery TEXT").run().catch(e=>{if(!/duplicate column/i.test(e.message))throw e})})().catch(e=>{ready=null;throw e});
}
async function throttle(db,k,max,minutes){
 const since=Date.now()-minutes*6e4;
 const n=(await db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE k=? AND at>?").bind(k,since).first()).n;
 if(n>=max)throw err("Too many tries. Wait a few minutes.",429);
}
const note=(db,k)=>db.prepare("INSERT INTO attempts(k,at) VALUES(?,?)").bind(k,Date.now()).run();
// 80 random bits, shown once and stored hashed. Dashes, spaces and case don't matter when typed back.
const newCode=()=>random(10).toUpperCase().match(/.{5}/g).join("-");
const codeHash=c=>sha(String(c||"").toUpperCase().replace(/[^0-9A-F]/g,""));
async function body(request){
 const t=await request.text();if(t.length>LIMIT)throw err("That's too much to sync. Remove some custom covers.",413);
 try{return JSON.parse(t||"{}")}catch(e){throw err("Bad request",400)}
}
const publicUser=u=>({name:u.name,pro:u.pro_until>Date.now(),billing:!!u.customer});
async function session(db,user){
 const token=random(32);
 await db.prepare("DELETE FROM sessions WHERE expires<?").bind(Date.now()).run();
 await db.prepare("INSERT INTO sessions(token,user,expires) VALUES(?,?,?)").bind(await sha(token),user,Date.now()+60*DAYMS).run();
 return token;
}
async function signedIn(db,request){
 const token=(request.headers.get("Authorization")||"").replace(/^Bearer /,"");
 const u=token&&await db.prepare("SELECT users.* FROM sessions JOIN users ON users.id=sessions.user WHERE token=? AND expires>?").bind(await sha(token),Date.now()).first();
 if(!u)throw err("Please sign in again.",401);
 return u;
}
async function stripe(env,path,fields){
 const r=await fetch("https://api.stripe.com/v1/"+path,{method:"POST",headers:{Authorization:"Bearer "+env.STRIPE_SECRET,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(fields)});
 const j=await r.json();if(!r.ok)throw err("Payment service: "+(j.error?.message||r.status),502);return j;
}
async function webhook(request,env){
 if(!env.STRIPE_WEBHOOK_SECRET)throw err("Payments aren't set up.",501);
 const raw=await request.text(),head=request.headers.get("Stripe-Signature")||"";
 const t=head.match(/t=(\d+)/)?.[1],sigs=[...head.matchAll(/v1=([0-9a-f]+)/g)].map(m=>m[1]);
 const key=await crypto.subtle.importKey("raw",enc.encode(env.STRIPE_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const want=hex(await crypto.subtle.sign("HMAC",key,enc.encode(t+"."+raw)));
 if(!t||Math.abs(Date.now()/1000-t)>300||!sigs.some(s=>same(s,want)))throw err("Bad signature",400);
 const {type,data}=JSON.parse(raw),o=data.object,db=env.DB;await tables(db);
 const year=Date.now()+368*DAYMS;
 if((type==="checkout.session.completed"||type==="checkout.session.async_payment_succeeded")&&o.payment_status==="paid")
  await db.prepare("UPDATE users SET pro_until=MAX(pro_until,?),customer=? WHERE id=?").bind(o.mode==="payment"?LIFETIME:year,o.customer||null,+o.client_reference_id).run();
 else if(type==="invoice.paid")await db.prepare("UPDATE users SET pro_until=MAX(pro_until,?) WHERE customer=?").bind(year,o.customer).run();
 else if(type==="customer.subscription.deleted")await db.prepare("UPDATE users SET pro_until=? WHERE customer=? AND pro_until<?").bind(Date.now(),o.customer,LIFETIME).run();
 else if(type==="charge.refunded"&&o.refunded)await db.prepare("UPDATE users SET pro_until=0 WHERE customer=?").bind(o.customer).run();
 return Response.json({ok:true});
}
async function account(url,request,env){
 const route=request.method+" "+url.pathname.slice(5);
 if(!env.DB)throw err("Accounts need a D1 database bound as DB in Cloudflare.",501);
 if(route==="POST billing/webhook")return webhook(request,env);
 const db=env.DB;await tables(db);
 const ip=request.headers.get("CF-Connecting-IP")||"local";

 if(route==="POST account/signup"){
  const b=await body(request),name=String(b.username||"").trim().toLowerCase(),password=String(b.password||"");
  if(!/^[a-z0-9_]{3,20}$/.test(name))throw err("Usernames are 3 to 20 letters, numbers or _.",400);
  if(password.length<8||password.length>200)throw err("Use a password of at least 8 characters.",400);
  if(b.age!==true)throw err("You need to be 13 or older.",400);
  await throttle(db,"signup:"+ip,5,60);await note(db,"signup:"+ip);
  const salt=random(16),recovery=newCode();let id;
  try{id=(await db.prepare("INSERT INTO users(name,hash,salt,recovery) VALUES(?,?,?,?)").bind(name,await hashPassword(password,salt),salt,await codeHash(recovery)).run()).meta.last_row_id}
  catch(e){if(/UNIQUE/i.test(e.message))throw err("That username is taken.",409);throw e}
  return Response.json({token:await session(db,id),user:{name,pro:false,billing:false},recovery});
 }
 if(route==="POST account/login"){
  const b=await body(request),name=String(b.username||"").trim().toLowerCase(),k="login:"+ip+":"+name;
  await throttle(db,k,8,15);
  const u=await db.prepare("SELECT * FROM users WHERE name=?").bind(name).first();
  const h=await hashPassword(String(b.password||""),u?.salt||"none");
  if(!u||!same(h,u.hash)){await note(db,k);throw err("Wrong username or password.",401)}
  return Response.json({token:await session(db,u.id),user:publicUser(u)});
 }
 if(route==="POST account/recover"){
  const b=await body(request),name=String(b.username||"").trim().toLowerCase(),next=String(b.password||""),k="recover:"+name,mine="recover-ip:"+ip;
  if(next.length<8||next.length>200)throw err("Use a password of at least 8 characters.",400);
  await throttle(db,k,8,60);await throttle(db,mine,20,60);
  const u=await db.prepare("SELECT * FROM users WHERE name=?").bind(name).first();
  if(!u?.recovery||!same(await codeHash(b.code),u.recovery)){await note(db,k);await note(db,mine);throw err("That username and recovery code don't match.",401)}
  const salt=random(16),recovery=newCode();
  // the WHERE on the old code means one code can't be spent twice
  const r=await db.prepare("UPDATE users SET hash=?,salt=?,recovery=? WHERE id=? AND recovery=?").bind(await hashPassword(next,salt),salt,await codeHash(recovery),u.id,u.recovery).run();
  if(!r.meta.changes)throw err("That username and recovery code don't match.",401);
  await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
  return Response.json({token:await session(db,u.id),user:publicUser(u),recovery});
 }
 if(route.startsWith("GET u/")){
  const u=await db.prepare("SELECT * FROM users WHERE name=?").bind(decodeURIComponent(route.slice(6)).toLowerCase()).first();
  const p=u&&JSON.parse(u.profile);
  if(!p?.public)throw err("That profile doesn't exist or is private.",404);
  const games=(JSON.parse(u.library||"{}").games||[]).filter(g=>g.status!=="Wishlist");
  const art=x=>/^https:\/\/([\w-]+\.)*(wikimedia\.org|steamstatic\.com|steamcdn-a\.akamaihd\.net|retroachievements\.org|xboxlive\.com)\//.test(x)?x:null,text=(x,n)=>String(x||"").slice(0,n);
  return Response.json({avatar:art(p.avatar),back:art(p.back),grad:+p.grad||0,handles:Object.fromEntries(["psn","xbox","steam","switch"].map(k=>[k,text(p.handles?.[k],30)])),
   pin:p.pin?{name:text(p.pin.name,80),from:text(p.pin.from,80),icon:art(p.pin.icon)}:null,name:u.name,pro:u.pro_until>Date.now(),display:p.name||u.name,bio:p.bio||"",color:p.color||"",games:games.length,hours:Math.round(games.reduce((s,g)=>s+(+g.hours||0),0)),
   four:(p.four||[]).map(n=>games.find(g=>g.name===n)).filter(Boolean).slice(0,4).map(g=>({name:g.name,cover:art(g.cover)}))});
 }

 const u=await signedIn(db,request);
 if(route==="GET account/me")return Response.json(publicUser(u));
 if(route==="POST account/logout"){await db.prepare("DELETE FROM sessions WHERE token=?").bind(await sha((request.headers.get("Authorization")||"").slice(7))).run();return Response.json({ok:true})}
 if(route==="GET account/library")return Response.json({version:u.version,data:u.library?JSON.parse(u.library):null});
 if(route==="PUT account/library"){
  const b=await body(request),d=b.data;
  if(!d||!Array.isArray(d.games))throw err("Bad library",400);
  const r=await db.prepare("UPDATE users SET library=?,profile=?,version=version+1 WHERE id=? AND version=?").bind(JSON.stringify(d),JSON.stringify(d.me||{}),u.id,+b.base).run();
  if(!r.meta.changes){const now=await db.prepare("SELECT library,version FROM users WHERE id=?").bind(u.id).first();return Response.json({error:"conflict",version:now.version,data:JSON.parse(now.library)},{status:409})}
  return Response.json({version:+b.base+1});
 }
 if(route==="PUT account/password"||route==="DELETE account/me"||route==="POST account/recovery"){
  const b=await body(request),k="login:"+ip+":"+u.name;await throttle(db,k,8,15);
  if(!same(await hashPassword(String(b.password||""),u.salt),u.hash)){await note(db,k);throw err("Your current password is wrong.",403)}
  if(route==="POST account/recovery"){
   const recovery=newCode();
   await db.prepare("UPDATE users SET recovery=? WHERE id=?").bind(await codeHash(recovery),u.id).run();
   return Response.json({recovery});
  }
  if(route==="PUT account/password"){
   if(String(b.next||"").length<8)throw err("Use a password of at least 8 characters.",400);
   const salt=random(16);
   await db.prepare("UPDATE users SET hash=?,salt=? WHERE id=?").bind(await hashPassword(String(b.next),salt),salt,u.id).run();
   await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
   return Response.json({token:await session(db,u.id)});
  }
  if(u.customer&&u.pro_until>Date.now()&&u.pro_until<LIFETIME)throw err("Cancel your subscription first, under Manage billing.",409);
  await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
  await db.prepare("DELETE FROM users WHERE id=?").bind(u.id).run();
  return Response.json({ok:true});
 }
 if(route==="POST billing/checkout"){
  const plan=(await body(request)).plan==="lifetime"?"lifetime":"yearly",price=env["STRIPE_PRICE_"+plan.toUpperCase()];
  if(!env.STRIPE_SECRET||!price)throw err("Payments aren't set up yet.",501);
  if(u.pro_until>Date.now())throw err("You already have Pro.",409);
  const s=await stripe(env,"checkout/sessions",{mode:plan==="lifetime"?"payment":"subscription","line_items[0][price]":price,"line_items[0][quantity]":"1",client_reference_id:String(u.id),
   ...(u.customer?{customer:u.customer}:plan==="lifetime"?{customer_creation:"always"}:{}),success_url:url.origin+"/?paid=1",cancel_url:url.origin+"/"});
  return Response.json({url:s.url});
 }
 if(route==="POST billing/portal"){
  if(!u.customer)throw err("There's no subscription on this account.",404);
  return Response.json({url:(await stripe(env,"billing_portal/sessions",{customer:u.customer,return_url:url.origin+"/"})).url});
 }
 throw err("not found",404);
}

export default{
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname==="/api/find"){
   // Steam's own store search, for games Wikidata has no Steam id for. Exact title only, so we never show another game's list.
   const name=(url.searchParams.get("name")||"").slice(0,100);
   const r=await fetch("https://store.steampowered.com/api/storesearch/?cc=us&l=english&term="+encodeURIComponent(name),{cf:{cacheTtl:86400,cacheEverything:true}});
   if(!r.ok)return Response.json({error:"steam "+r.status},{status:502});
   const plain=s=>String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
   const hit=((await r.json()).items||[]).find(i=>i.type==="app"&&plain(i.name)===plain(name));
   return Response.json({app:hit?String(hit.id):null});
  }
  if(/^\/api\/(account|billing|u)\//.test(url.pathname)){
   try{return await account(url,request,env)}catch(e){return fail(e.status?e.message:"Something went wrong on the server.",e.status||500)}
  }
  if(/^\/api\/(ra|steam|xbox)\//.test(url.pathname)){
   try{const r=await accounts(url,request,env);return r}catch(e){return fail(e.message,e.status||502)}
  }
  if(url.pathname!=="/api/achievements")return env.ASSETS.fetch(request);
  const app=url.searchParams.get("app")||"";
  if(!/^\d{1,10}$/.test(app))return Response.json({error:"bad app id"},{status:400});
  if(!env.STEAM_KEY)return fail("Add STEAM_KEY as a secret in Cloudflare, then deploy again.",501);
  // Steam's public achievements page switched to client rendering, so read the schema and global percentages from the Web API.
  const base="https://api.steampowered.com/ISteamUserStats/";
  const [schemaRes,pctRes]=await Promise.all([
   fetch(base+"GetSchemaForGame/v2/?key="+encodeURIComponent(env.STEAM_KEY)+"&appid="+app+"&l=english"),
   fetch(base+"GetGlobalAchievementPercentagesForApp/v2/?gameid="+app,{cf:{cacheTtl:86400,cacheEverything:true}}).catch(()=>null)
  ]);
  if(!schemaRes.ok)return fail("steam "+schemaRes.status,502);
  const schema=await schemaRes.json().catch(()=>({}));
  const pctData=pctRes?.ok?await pctRes.json().catch(()=>({})):{};
  const pcts=new Map((pctData.achievementpercentages?.achievements||[]).map(p=>[String(p.name).toLowerCase(),Number(p.percent)]));
  const list=(schema.game?.availableGameStats?.achievements||[]).map(a=>{
   const p=pcts.get(String(a.name).toLowerCase());
   return {
    name:a.displayName||a.name,
    desc:a.description||"",
    pct:Number.isFinite(p)?p.toFixed(1)+"%":"",
    icon:a.icon?a.icon.replace(/^http:/,"https:"):null
   };
  }).filter(a=>a.name);
  return Response.json(list,{headers:{"Cache-Control":list.length?"public, max-age=86400":"no-store"}});
 }
};
