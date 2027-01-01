/* Profiles, accounts, sync and Pro. Loads after the main script and shares its globals. */
const PRICES={yearly:"$14.99 a year",lifetime:"$34.99 once"}; // keep in step with the prices set in Stripe
const AKEY="spinestack-account";
const BACKS=[["Indigo","linear-gradient(135deg,#3a2f73,#1c1833)"],["Ember","linear-gradient(135deg,#8a2f3d,#2a1633)"],["Lagoon","linear-gradient(135deg,#14665f,#17213f)"],["Dusk","linear-gradient(135deg,#7a4a12,#3a1f4f)"]];
const COLORS=["#ffb627","#ff7a8a","#4fd1a5","#7ea8ff","#c79bff"];
const THEMES=[["indigo","Indigo"],["walnut","Walnut",true],["neon","Neon",true],["glass","Glass",true]];
const HANDLES=[["psn","PlayStation"],["xbox","Xbox"],["steam","Steam"],["switch","Switch code"]];
let acc={token:null,user:null,owner:null,snap:{},gone:{}},previewTheme=null;
try{acc={...acc,...JSON.parse(localStorage.getItem(AKEY))}}catch(e){}
const keepAcc=()=>{try{localStorage.setItem(AKEY,JSON.stringify(acc))}catch(e){}};
const isPro=()=>!!(acc.token&&acc.user?.pro);
const bareSaveMe=saveMe,bareSaveGoal=saveGoal;
const keepMe=()=>{me.updated=Date.now();bareSaveMe();queueSync()};
saveMe=keepMe;
saveGoal=()=>{bareSaveGoal();keepMe()};
const art=u=>"url("+JSON.stringify(String(u))+")";

/* ---------- change tracking and merge ---------- */
const sig=g=>{const t=JSON.stringify({...g,updated:0});let h=0;for(let i=0;i<t.length;i++)h=h*31+t.charCodeAt(i)|0;return h};
function stamp(){
 const names=new Set(list.map(g=>g.name));
 for(const g of list){const s=sig(g);if(acc.snap[g.name]!==s){if(g.name in acc.snap||acc.tracking)g.updated=Date.now();acc.snap[g.name]=s}delete acc.gone[g.name]}
 for(const n in acc.snap)if(!names.has(n)){acc.gone[n]=Date.now();delete acc.snap[n]}
 acc.tracking=true;keepAcc();
}
function mergeLibraries(a,b){
 const gone={...b.gone};for(const [n,t] of Object.entries(a.gone||{}))gone[n]=Math.max(t,gone[n]||0);
 const by=new Map();
 for(const g of [...a.games,...b.games]){const had=by.get(g.name);if(!had||(g.updated||0)>(had.updated||0))by.set(g.name,g)}
 const newer=(b.me?.updated||0)>(a.me?.updated||0)?b:a;
 return {games:[...by.values()].filter(g=>!(gone[g.name]>=(g.updated||0))),gone,me:newer.me,goal:newer.goal||a.goal||b.goal||0};
}
const bare=save;
save=function(){stamp();bare();stamp();queueSync()};
stamp();

/* ---------- server ---------- */
async function accountApi(method,path,data){
 const r=await fetch("api/"+path,{method,headers:{...(acc.token?{Authorization:"Bearer "+acc.token}:{}),...(data?{"Content-Type":"application/json"}:{})},body:data&&JSON.stringify(data)}).catch(()=>{throw new Error("No connection.")});
 if(!(r.headers.get("content-type")||"").includes("json"))throw new Error("Accounts switch on once the app is hosted on Cloudflare.");
 const j=await r.json();
 if(!r.ok){if(r.status===401&&acc.token){acc.token=acc.user=null;keepAcc()}throw Object.assign(new Error(j.error),{status:r.status,body:j})}
 return j;
}
let syncTimer=0,syncRun=null,syncState="";
function queueSync(){if(!acc.token)return;clearTimeout(syncTimer);syncTimer=setTimeout(()=>sync().catch(()=>{}),2500)}
async function sync(force){
 if(!acc.token)return;
 if(!force&&(syncRun||!$("sheet").hidden))return queueSync(); // never swap games out from under an open page
 while(syncRun)await syncRun.catch(()=>{});
 if(!acc.token)return;
 clearTimeout(syncTimer);
 syncRun=(async()=>{
  try{
   for(let tries=0;tries<3;tries++){
    const remote=await accountApi("GET","account/library");
    if(!force&&!$("sheet").hidden)return queueSync();
    const local={games:list,gone:acc.gone,me,goal};
    const merged=remote.data?mergeLibraries(local,remote.data):local;
    list=merged.games;me={...me,...merged.me};goal=merged.goal;acc.gone=merged.gone;acc.snap=Object.fromEntries(list.map(g=>[g.name,sig(g)]));
    bare();try{localStorage.setItem("spinestack-me",JSON.stringify(me));localStorage.setItem("spinestack-goal",goal)}catch(e){}
    keepAcc();
    try{await accountApi("PUT","account/library",{base:remote.version,data:merged});break}catch(e){if(e.status!==409||tries===2)throw e}
   }
   syncState="Synced just now";chosen=me.four?me.four.map(n=>list.find(g=>g.name===n)).filter(Boolean):chosen;refresh();
  }catch(e){syncState=e.message;throw e}
  finally{syncRun=null}
 })();
 return syncRun;
}
const bareKeepFour=keepFour;
keepFour=function(){bareKeepFour();me.four=chosen.map(g=>g.name);keepMe()};

/* ---------- small helpers ---------- */
function page(title){const b=sheet(),top=el("div","top");top.append(el("h1",null,title),btn("close","×",close));b.append(top);return b}
function field(label,value,attrs){const w=el("div"),i=el(attrs?.area?"textarea":"input","field");i.value=value||"";for(const [k,v] of Object.entries(attrs||{}))if(k!=="area")i.setAttribute(k,v);i.setAttribute("aria-label",label);w.append(el("span","label",label),i);return [w,i]}
function busy(button,out,fn){return async()=>{button.disabled=true;out.textContent="";try{await fn()}catch(e){out.textContent=e.message}button.disabled=false}}

/* ---------- sign up, sign in, account ---------- */
function showCode(code){
 const b=page("Your recovery code"),c=el("input","field");c.readOnly=true;c.value=code;c.setAttribute("aria-label","Recovery code");
 const copy=btn("cta","Copy code",async()=>{try{await navigator.clipboard.writeText(code);toast("Code copied")}catch(e){c.select();toast("Select and copy the code")}});copy.style.marginTop="12px";
 const ok=btn("soft","I've saved it",close);ok.style.marginTop="10px";
 b.append(el("p",null,"Save this somewhere safe. It's the only way back in if you forget your password, and it isn't shown again."),c,copy,ok);
}
// someone else's games stay out of this account
function enter(r,message){
 if(acc.owner&&acc.owner!==r.user.name){list=[];me={name:"",when:[],mic:[],vibe:[]};goal=0;chosen=null;acc.snap={};acc.gone={};bare()}
 acc.token=r.token;acc.user=r.user;acc.owner=r.user.name;keepAcc();toast(message);
 if(r.recovery)showCode(r.recovery);else close();
 setTimeout(()=>sync().catch(()=>{}),400); // sync waits until the code is put away
}
function forgot(){
 const b=page("Reset password"),form=el("form"),out=el("p","note");out.setAttribute("aria-live","polite");
 const [w1,name]=field("Username","",{autocomplete:"username",autocapitalize:"off",maxlength:20,required:""});
 const [w2,code]=field("Recovery code","",{autocomplete:"off",autocapitalize:"characters",maxlength:30,required:""});
 const [w3,pass]=field("New password","",{type:"password",autocomplete:"new-password",minlength:8,required:""});
 const go_=el("button","cta","Reset password");go_.style.marginTop="16px";form.append(w1,w2,w3,go_,out);
 form.onsubmit=e=>{e.preventDefault();busy(go_,out,async()=>enter(await accountApi("POST","account/recover",{username:name.value,code:code.value,password:pass.value}),"Password reset"))()};
 b.append(form);
}
function signIn(isNew){
 const b=page(isNew?"Create account":"Sign in"),form=el("form"),out=el("p","note");out.setAttribute("aria-live","polite");
 const [w1,name]=field("Username","",{autocomplete:"username",autocapitalize:"off",maxlength:20,required:""});
 const [w2,pass]=field("Password","",{type:"password",autocomplete:isNew?"new-password":"current-password",minlength:isNew?8:1,required:""});
 form.append(w1,w2);
 const age=el("input");age.type="checkbox";
 if(isNew){const l=el("label","label");l.append(age," I'm 13 or older");const more=el("p","note"),link=el("a",null,"Privacy and terms");link.href="privacy.html";link.target="_blank";link.style.color="var(--pop)";
  more.append("We store your username, a scrambled copy of your password, and your shelf. There's no email, so you'll get a recovery code for a forgotten password. ",link);form.append(l,more)}
 const go_=el("button","cta",isNew?"Create account":"Sign in");go_.style.marginTop="16px";form.append(go_,out);
 form.onsubmit=e=>{e.preventDefault();busy(go_,out,async()=>{
  const r=await accountApi("POST","account/"+(isNew?"signup":"login"),{username:name.value,password:pass.value,age:age.checked});
  enter(r,isNew?"Account created":"Signed in");
 })()};
 const other=btn("remove",isNew?"I already have an account":"Create an account",()=>signIn(!isNew));other.style.color="var(--pop)";
 b.append(form,other);
 if(!isNew){const lost=btn("remove","Forgot password?",forgot);lost.style.color="var(--mute)";b.append(lost)}
}
function accountSheet(){
 if(!acc.token)return signIn(false);
 const b=page("Account"),out=el("p","note");out.setAttribute("aria-live","polite");
 b.append(el("p",null,"Signed in as "+acc.user.name+(isPro()?", Pro":"")),el("p","note",syncState||"Your shelf syncs after every change."));
 const act=(label,fn)=>{const x=btn("soft",label);x.style.marginTop="10px";x.onclick=busy(x,out,fn);b.append(x);return x};
 act("Sync now",async()=>{await sync(true);toast("Synced");close()});
 if(acc.user.billing)act("Manage billing",async()=>{location.href=(await accountApi("POST","billing/portal",{})).url});
 const [w1,cur]=field("Current password","",{type:"password",autocomplete:"current-password"}),[w2,next]=field("New password","",{type:"password",autocomplete:"new-password"});
 b.append(w1,w2);
 act("Change password",async()=>{acc.token=(await accountApi("PUT","account/password",{password:cur.value,next:next.value})).token;keepAcc();cur.value=next.value="";out.textContent="Password changed. Other devices were signed out."});
 act("New recovery code",async()=>{if(!cur.value){out.textContent="Type your current password above, then tap New recovery code again.";return}showCode((await accountApi("POST","account/recovery",{password:cur.value})).recovery)});
 const leave=async clear=>{
  clearTimeout(syncTimer);
  if(!clear)await sync(true).catch(()=>{});
  await accountApi("POST","account/logout",{}).catch(()=>{});
  clearTimeout(syncTimer);
  acc.token=acc.user=null;
  if(clear){list=[];me={name:"",when:[],mic:[],vibe:[]};goal=0;chosen=null;acc.owner=null;acc.snap={};acc.gone={};bare();try{localStorage.removeItem("spinestack-me");localStorage.removeItem("spinestack-goal");localStorage.removeItem("spinestack-four")}catch(e){}}
  keepAcc();toast("Logged out");close();
 };
 act("Log out",()=>leave(false));
 act("Log out and clear this device",async()=>{await sync(true);await leave(true)});
 let armed=false;act("Delete account",async()=>{if(!armed){armed=true;out.textContent="Type your current password above, then tap Delete account again. This can't be undone.";return}await accountApi("DELETE","account/me",{password:cur.value});clearTimeout(syncTimer);acc.token=acc.user=acc.owner=null;keepAcc();toast("Account deleted");close()});
 b.append(out);
}

/* ---------- Pro ---------- */
function proSheet(){
 const b=page("Spinestack Pro");
 b.append(el("p",null,"Tracking, sync, reviews and your profile stay free. Pro adds:"));
 for(const [t,d] of [["Backlog forecast","When you'll clear your pile at your current pace."],["Cost per hour","See which purchases paid off."],["Your year by month","Hours for the last twelve months."],["Shelf themes","Walnut, Neon and Glass shelves."],["Your own covers","Use any picture as a game's box."],["Extra share styles","More looks for your top four."]]){const r=el("div","panel"),x=el("div");x.append(el("strong",null,t),el("small",null,d));r.append(x);b.append(r)}
 if(isPro()){b.append(el("p","status","You have Pro. Thank you."));return}
 const out=el("p","note");out.setAttribute("aria-live","polite");
 for(const plan of ["yearly","lifetime"]){
  const x=btn("cta",PRICES[plan]);x.style.marginTop="12px";
  x.onclick=busy(x,out,async()=>{if(!acc.token)return signIn(true);location.href=(await accountApi("POST","billing/checkout",{plan})).url});b.append(x);
 }
 b.append(out);
}
function proStats(){
 const card=el("div","recap");
 if(!isPro()){card.append(el("strong",null,"Backlog forecast, cost per hour and your year by month"),el("br"),btn("soft","See Pro",proSheet));return card}
 const recent=entries().filter(e=>e.t>Date.now()-28*DAY).reduce((s,e)=>s+e.h,0)/4;
 const done=list.filter(g=>g.status==="Finished"&&g.hours),avg=done.length?done.reduce((s,g)=>s+g.hours,0)/done.length:0;
 const left=list.filter(g=>g.status==="Backlog"||g.status==="Playing").reduce((s,g)=>s+Math.max(0,avg-(g.hours||0)),0);
 let text="Finish a game with hours logged, and log some play this month, to get a forecast.";
 if(avg&&recent){const end=new Date(Date.now()+left/recent*7*DAY);text=left?"At "+round(recent)+" h a week, your pile clears around "+end.toLocaleDateString("en",{month:"long",year:"numeric"})+".":"Your pile is clear."}
 card.append(el("strong",null,"Backlog forecast"),el("p",null,text));
 const months=[...Array(12)].map((_,i)=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth()-11+i,1)}),sum=months.map(m=>entries().filter(e=>{const d=new Date(e.t);return d.getMonth()===m.getMonth()&&d.getFullYear()===m.getFullYear()}).reduce((s,e)=>s+e.h,0));
 const cols=el("div","cols");cols.style.gridTemplateColumns="repeat(12,1fr)";
 months.forEach((m,i)=>{const c=el("div"),bar=el("i",sum[i]?"has":"");bar.style.height=sum[i]/Math.max(1,...sum)*70+"%";c.title=round(sum[i])+" h";c.append(bar,el("span",null,m.toLocaleDateString("en",{month:"narrow"})));cols.append(c)});
 card.append(cols);
 const paid=list.filter(g=>g.price>0&&g.hours>0).sort((a,b)=>a.price/a.hours-b.price/b.hours);
 card.append(el("p",null,paid.length?"Best value: "+paid.slice(0,3).map(g=>g.name+" ("+(g.price/g.hours).toFixed(2)+" per hour)").join(", "):"Add what you paid on a game's page to see cost per hour."));
 return card;
}
const bareStats=stats;
views.stats=function(){bareStats();$("stats").prepend(proStats())};

/* ---------- profile ---------- */
function pinChoices(){
 const out=earned().map(n=>({name:n,from:"Spinestack badge",icon:null,pct:""}));
 for(const g of list){
  if(!g.got?.length)continue;let a=[];try{a=JSON.parse(localStorage.getItem("shelf-life-ach-"+g.steam))||[]}catch(e){}
  const hits=a.filter(x=>g.got.includes(x.name));
  for(const x of hits.length?hits:g.rare?[g.rare]:[])out.push({name:x.name,from:g.name,icon:x.icon||null,pct:x.pct||""});
 }
 return out.slice(0,60);
}
function editProfile(){
 const b=page("Edit profile"),d=JSON.parse(JSON.stringify(me));d.handles||={};
 const [w1,name]=field("Display name",d.name,{maxlength:30}),[w2,bio]=field("About you",d.bio,{maxlength:160,area:true});
 b.append(w1,w2);
 const choices=(title,options,isOn,pick)=>{
  const wrap=el("div","pickrow");
  const paint=()=>[...wrap.children].forEach((n,i)=>n.setAttribute("aria-pressed",isOn(options[i])));
  for(const o of options){const x=btn(o.cls,o.text,()=>{pick(o);paint()});if(o.bg)x.style.background=o.bg;x.setAttribute("aria-label",o.label);x.title=o.label;wrap.append(x)}
  paint();b.append(el("span","label",title),wrap);
 };
 const covers=list.filter(g=>g.cover).slice(0,60);
 choices("Avatar",[{cls:"chip",text:"Initial",label:"Your initial",url:null},...covers.map(g=>({cls:"face_",bg:art(g.cover)+" center 25%/180%",label:g.name,url:g.cover}))],o=>(d.avatar||null)===o.url,o=>d.avatar=o.url);
 choices("Colour",COLORS.map(c=>({cls:"dot",bg:c,label:"Colour "+c,c})),o=>(d.color||COLORS[0])===o.c,o=>d.color=o.c);
 choices("Backdrop",[...BACKS.map((x,i)=>({cls:"wide",bg:x[1],label:x[0],i})),...covers.map(g=>({cls:"wide",bg:art(g.cover)+" center/cover",label:g.name,url:g.cover}))],o=>o.url?d.back===o.url:!d.back&&(d.grad||0)===o.i,o=>{d.back=o.url||null;if(!o.url)d.grad=o.i});
 const pins=[{cls:"chip",text:"Nothing",label:"No pinned achievement",pin:null},...pinChoices().map(p=>({cls:"chip",text:p.name,label:p.name+", "+p.from,pin:p}))];
 choices("Pinned achievement",pins,o=>(d.pin?.name||null)===(o.pin?.name||null)&&(d.pin?.from||null)===(o.pin?.from||null),o=>d.pin=o.pin);
 const inputs=HANDLES.map(([k,l])=>{const [w,i]=field(l,d.handles[k],{maxlength:30,autocapitalize:"off"});b.append(w);return [k,i]});
 const pub=el("input");pub.type="checkbox";pub.checked=!!d.public;const l=el("label","label");l.append(pub," Public profile: anyone with the link sees your name, bio, handles, top four, totals and pin");b.append(l);
 const done=btn("cta","Save profile",()=>{
  d.name=name.value.trim();d.bio=bio.value.trim();d.public=pub.checked;for(const [k,i] of inputs)d.handles[k]=i.value.trim();
  d.four=favourites().map(g=>g.name);me={...me,...d};keepMe();toast("Profile saved");close();
 });done.style.marginTop="18px";b.append(done);
}
function decorate(){
 const v=$("view-profile"),banner=v.querySelector(".banner");if(!banner)return;
 banner.style.setProperty("--back",me.back?art(me.back):BACKS[me.grad||0][1]);banner.classList.toggle("photo",!!me.back);
 const av=banner.querySelector(".avatar");av.style.background=me.avatar?art(me.avatar)+" center 25%/180%":me.color||COLORS[0];av.style.boxShadow="0 0 0 4px "+(me.color||COLORS[0]);if(me.avatar)av.textContent="";
 const who=banner.querySelector(".me>div"),input=who.querySelector("input");
 const title=el("h2",null,me.name||acc.user?.name||"Your name");input.replaceWith(title);
 if(me.bio)who.append(el("p",null,me.bio));
 const chips=el("div","tags");
 if(me.pin){const p=el("span","tag");if(String(me.pin.icon).startsWith("https://")){const i=el("img");i.src=me.pin.icon;i.alt="";p.append(i)}else p.append("★ ");p.append(me.pin.name);p.title=me.pin.from;chips.append(p)}
 for(const [k,l] of HANDLES)if(me.handles?.[k])chips.append(el("span","tag",l+": "+me.handles[k]));
 who.append(chips);
 const bar=el("div","actions_");
 bar.append(btn("soft","Edit profile",editProfile),btn("soft",acc.token?"Account":"Sign in",accountSheet),btn("soft",isPro()?"Pro":"Get Pro",proSheet));
 if(acc.token&&me.public)bar.append(btn("soft","Copy profile link",async()=>{const u=location.origin+location.pathname+"#u="+acc.user.name;try{await navigator.clipboard.writeText(u);toast("Link copied")}catch(e){toast(u)}}));
 banner.after(bar);
 const shelf=v.querySelector(".shelf3d");
 if(shelf){
  const pick=el("div","chips");
  for(const [k,n,paid] of THEMES){const x=btn(null,n+(paid&&!isPro()?" (Pro)":""),()=>{if(paid&&!isPro()){previewTheme=k;toast("Preview only. Pro keeps it.")}else{previewTheme=null;me.theme=k;keepMe()}const y=scrollY;views.profile();scrollTo(0,y)});x.setAttribute("aria-pressed",(previewTheme||(isPro()?me.theme:null)||"indigo")===k);pick.append(x)}
  shelf.before(pick);
  v.dataset.theme=previewTheme||(isPro()&&me.theme)||"indigo";
 }
}
const bareProfile=views.profile;
views.profile=function(){bareProfile();decorate()};

async function publicProfile(name){
 const b=page("@"+name),body_=el("div");body_.append(el("p","status","Loading…"));b.append(body_);
 try{
  const p=await accountApi("GET","u/"+encodeURIComponent(name));body_.textContent="";
  const head_=el("div","banner"+(p.back?" photo":""));head_.style.setProperty("--back",p.back?art(p.back):BACKS[p.grad]?.[1]||BACKS[0][1]);
  const av=el("span","avatar",p.avatar?"":p.display[0].toUpperCase());av.style.background=p.avatar?art(p.avatar)+" center 25%/180%":p.color||COLORS[0];
  const who=el("div");who.append(el("h2",null,p.display),el("p",null,p.bio),el("small",null,p.games+" games, "+p.hours+" hours"));
  const row=el("div","me");row.append(av,who);head_.append(row);body_.append(head_);
  if(p.pin)body_.append(el("p",null,"★ "+p.pin.name+" ("+p.pin.from+")"));
  for(const [k,l] of HANDLES)if(p.handles?.[k])body_.append(el("p","note",l+": "+p.handles[k]));
  const four=el("div","four");p.four.forEach(g=>four.append(cover(g)));four.style.gap="8px";body_.append(head("Top four"),four);
 }catch(e){body_.textContent=e.message}
}
function route(){
 const m=location.hash.match(/^#u=([a-z0-9_]{3,20})$/i);
 if(m){history.replaceState(null,"",location.pathname);publicProfile(m[1].toLowerCase())}
}
addEventListener("hashchange",route);route();

/* coming back from checkout: ask the server, which hears it from Stripe */
if(acc.token){
 const check=()=>accountApi("GET","account/me").then(u=>{acc.user=u;keepAcc();refresh()}).catch(()=>{});
 check();sync().catch(()=>{});
 if(location.search.includes("paid=1")){history.replaceState(null,"",location.pathname);toast("Thanks. Pro switches on in a moment.");setTimeout(check,5000)}
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)sync().catch(()=>{})});
}
refresh();
