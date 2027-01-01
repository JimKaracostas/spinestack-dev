// Sign up, sign in, recovery codes, account management, Pro sheet, and public/editable profiles.
import { BACKS, COLORS, HANDLES, PRICES, favourites, isPro, keepAcc, state } from "../state.js";
import { $, artUrl, btn, busy, cover, el, field, head, toast } from "../dom.js";
import { accountApi } from "../api.js";
import { bareSave, cancelQueuedSync, saveMe, sync } from "../sync.js";
import { close, page } from "../sheet.js";

export function showCode(code) {
  const b = page("Your recovery code");
  const c = el("input", "field");
  c.readOnly = true;
  c.value = code;
  c.setAttribute("aria-label", "Recovery code");
  const copy = btn("cta", "Copy code", async () => {
    try { await navigator.clipboard.writeText(code); toast("Code copied"); }
    catch { c.select(); toast("Select and copy the code"); }
  });
  copy.style.marginTop = "12px";
  const ok = btn("soft", "I've saved it", close);
  ok.style.marginTop = "10px";
  b.append(el("p", null, "Save this somewhere safe. It's the only way back in if you forget your password, and it isn't shown again."), c, copy, ok);
}

// Keep someone else's local games out of this account.
function enter(r, message) {
  if (state.acc.owner && state.acc.owner !== r.user.name) {
    state.list = [];
    state.me = { name: "", when: [], mic: [], vibe: [] };
    state.goal = 0;
    state.chosen = null;
    state.acc.snap = {};
    state.acc.gone = {};
    bareSave();
  }
  state.acc.token = r.token;
  state.acc.user = r.user;
  state.acc.owner = r.user.name;
  keepAcc();
  toast(message);
  if (r.recovery) showCode(r.recovery);
  else close();
  setTimeout(() => sync().catch(() => {}), 400);
}

export function forgot() {
  const b = page("Reset password"), form = el("form"), out = el("p", "note");
  out.setAttribute("aria-live", "polite");
  const [w1, name] = field("Username", "", { autocomplete: "username", autocapitalize: "off", maxlength: 20, required: "" });
  const [w2, code] = field("Recovery code", "", { autocomplete: "off", autocapitalize: "characters", maxlength: 30, required: "" });
  const [w3, pass] = field("New password", "", { type: "password", autocomplete: "new-password", minlength: 8, required: "" });
  const go_ = el("button", "cta", "Reset password");
  go_.style.marginTop = "16px";
  form.append(w1, w2, w3, go_, out);
  form.onsubmit = e => {
    e.preventDefault();
    busy(go_, out, async () => enter(await accountApi("POST", "account/recover", { username: name.value, code: code.value, password: pass.value }), "Password reset"))();
  };
  b.append(form);
}

export function signIn(isNew = false) {
  const b = page(isNew ? "Create account" : "Sign in"), form = el("form"), out = el("p", "note");
  out.setAttribute("aria-live", "polite");
  const [w1, name] = field("Username", "", { autocomplete: "username", autocapitalize: "off", maxlength: 20, required: "" });
  const [w2, pass] = field("Password", "", { type: "password", autocomplete: isNew ? "new-password" : "current-password", minlength: isNew ? 8 : 1, required: "" });
  form.append(w1, w2);
  const age = el("input");
  age.type = "checkbox";
  if (isNew) {
    const l = el("label", "label");
    l.append(age, " I'm 13 or older");
    const more = el("p", "note"), link = el("a", null, "Privacy and terms");
    link.href = "privacy.html";
    link.target = "_blank";
    link.style.color = "var(--pop)";
    more.append("We store your username, a scrambled copy of your password, and your shelf. There's no email, so you'll get a recovery code for a forgotten password. ", link);
    form.append(l, more);
  }
  const go_ = el("button", "cta", isNew ? "Create account" : "Sign in");
  go_.style.marginTop = "16px";
  form.append(go_, out);
  form.onsubmit = e => {
    e.preventDefault();
    busy(go_, out, async () => {
      const r = await accountApi("POST", "account/" + (isNew ? "signup" : "login"), { username: name.value, password: pass.value, age: age.checked });
      enter(r, isNew ? "Account created" : "Signed in");
    })();
  };
  const other = btn("remove", isNew ? "I already have an account" : "Create an account", () => signIn(!isNew));
  other.style.color = "var(--pop)";
  b.append(form, other);
  if (!isNew) {
    const lost = btn("remove", "Forgot password?", forgot);
    lost.style.color = "var(--mute)";
    b.append(lost);
  }
}

export function accountSheet() {
  if (!state.acc.token) return signIn(false);
  const b = page("Account"), out = el("p", "note");
  out.setAttribute("aria-live", "polite");
  b.append(el("p", null, "Signed in as " + state.acc.user.name + (isPro() ? ", Pro" : "")), el("p", "note", state.syncState || "Your shelf syncs after every change."));
  const act = (label, fn) => {
    const x = btn("soft", label);
    x.style.marginTop = "10px";
    x.onclick = busy(x, out, fn);
    b.append(x);
    return x;
  };
  act("Sync now", async () => { await sync(true); toast("Synced"); close(); });
  if (state.acc.user.billing) act("Manage billing", async () => { location.href = (await accountApi("POST", "billing/portal", {})).url; });
  const [w1, cur] = field("Current password", "", { type: "password", autocomplete: "current-password" });
  const [w2, next] = field("New password", "", { type: "password", autocomplete: "new-password" });
  b.append(w1, w2);
  act("Change password", async () => {
    state.acc.token = (await accountApi("PUT", "account/password", { password: cur.value, next: next.value })).token;
    keepAcc();
    cur.value = next.value = "";
    out.textContent = "Password changed. Other devices were signed out.";
  });
  act("New recovery code", async () => {
    if (!cur.value) { out.textContent = "Type your current password above, then tap New recovery code again."; return; }
    showCode((await accountApi("POST", "account/recovery", { password: cur.value })).recovery);
  });
  const leave = async clear => {
    cancelQueuedSync();
    if (!clear) await sync(true).catch(() => {});
    await accountApi("POST", "account/logout", {}).catch(() => {});
    cancelQueuedSync();
    state.acc.token = state.acc.user = null;
    if (clear) {
      state.list = [];
      state.me = { name: "", when: [], mic: [], vibe: [] };
      state.goal = 0;
      state.chosen = null;
      state.acc.owner = null;
      state.acc.snap = {};
      state.acc.gone = {};
      bareSave();
      try {
        localStorage.removeItem("spinestack-me");
        localStorage.removeItem("spinestack-goal");
        localStorage.removeItem("spinestack-four");
      } catch {}
    }
    keepAcc();
    toast("Logged out");
    close();
  };
  act("Log out", () => leave(false));
  act("Log out and clear this device", async () => { await sync(true); await leave(true); });
  let armed = false;
  act("Delete account", async () => {
    if (!armed) { armed = true; out.textContent = "Type your current password above, then tap Delete account again. This can't be undone."; return; }
    await accountApi("DELETE", "account/me", { password: cur.value });
    cancelQueuedSync();
    state.acc.token = state.acc.user = state.acc.owner = null;
    keepAcc();
    toast("Account deleted");
    close();
  });
  b.append(out);
}

export function proSheet() {
  const b = page("Spinestack Pro");
  b.append(el("p", null, "Tracking, sync, reviews and your profile stay free. Pro adds:"));
  for (const [t, d] of [
    ["Backlog forecast", "When you'll clear your pile at your current pace."],
    ["Cost per hour", "See which purchases paid off."],
    ["Your year by month", "Hours for the last twelve months."],
    ["Shelf themes", "Walnut, Neon and Glass shelves."],
    ["Your own covers", "Use any picture as a game's box."],
    ["Extra share styles", "More looks for your top four."]
  ]) {
    const r = el("div", "panel"), x = el("div");
    x.append(el("strong", null, t), el("small", null, d));
    r.append(x);
    b.append(r);
  }
  if (isPro()) { b.append(el("p", "status", "You have Pro. Thank you.")); return; }
  const out = el("p", "note");
  out.setAttribute("aria-live", "polite");
  for (const plan of ["yearly", "lifetime"]) {
    const x = btn("cta", PRICES[plan]);
    x.style.marginTop = "12px";
    x.onclick = busy(x, out, async () => {
      if (!state.acc.token) return signIn(true);
      location.href = (await accountApi("POST", "billing/checkout", { plan })).url;
    });
    b.append(x);
  }
  b.append(out);
}

export function pinChoices(earnedFn) {
  const out = earnedFn().map(n => ({ name: n, from: "Spinestack badge", icon: null, pct: "" }));
  for (const g of state.list) {
    if (!g.got?.length) continue;
    let a = [];
    try { a = JSON.parse(localStorage.getItem("shelf-life-ach-" + g.steam)) || []; } catch {}
    const hits = a.filter(x => g.got.includes(x.name));
    for (const x of hits.length ? hits : g.rare ? [g.rare] : []) out.push({ name: x.name, from: g.name, icon: x.icon || null, pct: x.pct || "" });
  }
  return out.slice(0, 60);
}

export function editProfile(earnedFn) {
  const b = page("Edit profile"), d = JSON.parse(JSON.stringify(state.me));
  d.handles ||= {};
  const [w1, name] = field("Display name", d.name, { maxlength: 30 });
  const [w2, bio] = field("About you", d.bio, { maxlength: 160, area: true });
  b.append(w1, w2);
  const choices = (title, options, isOn, pick) => {
    const wrap = el("div", "pickrow");
    const paint = () => [...wrap.children].forEach((n, i) => n.setAttribute("aria-pressed", isOn(options[i])));
    for (const o of options) {
      const x = btn(o.cls, o.text, () => { pick(o); paint(); });
      if (o.bg) x.style.background = o.bg;
      x.setAttribute("aria-label", o.label);
      x.title = o.label;
      wrap.append(x);
    }
    paint();
    b.append(el("span", "label", title), wrap);
  };
  const covers = state.list.filter(g => g.cover).slice(0, 60);
  choices("Avatar", [{ cls: "chip", text: "Initial", label: "Your initial", url: null }, ...covers.map(g => ({ cls: "face_", bg: artUrl(g.cover) + " center 25%/180%", label: g.name, url: g.cover }))], o => (d.avatar || null) === o.url, o => { d.avatar = o.url; });
  choices("Colour", COLORS.map(c => ({ cls: "dot", bg: c, label: "Colour " + c, c })), o => (d.color || COLORS[0]) === o.c, o => { d.color = o.c; });
  choices("Backdrop", [...BACKS.map((x, i) => ({ cls: "wide", bg: x[1], label: x[0], i })), ...covers.map(g => ({ cls: "wide", bg: artUrl(g.cover) + " center/cover", label: g.name, url: g.cover }))], o => o.url ? d.back === o.url : !d.back && (d.grad || 0) === o.i, o => { d.back = o.url || null; if (!o.url) d.grad = o.i; });
  const pins = [{ cls: "chip", text: "Nothing", label: "No pinned achievement", pin: null }, ...pinChoices(earnedFn).map(p => ({ cls: "chip", text: p.name, label: p.name + ", " + p.from, pin: p }))];
  choices("Pinned achievement", pins, o => (d.pin?.name || null) === (o.pin?.name || null) && (d.pin?.from || null) === (o.pin?.from || null), o => { d.pin = o.pin; });
  const inputs = HANDLES.map(([k, l]) => { const [w, i] = field(l, d.handles[k], { maxlength: 30, autocapitalize: "off" }); b.append(w); return [k, i]; });
  const pub = el("input");
  pub.type = "checkbox";
  pub.checked = !!d.public;
  const l = el("label", "label");
  l.append(pub, " Public profile: anyone with the link sees your name, bio, handles, top four, totals and pin");
  b.append(l);
  const done = btn("cta", "Save profile", () => {
    d.name = name.value.trim();
    d.bio = bio.value.trim();
    d.public = pub.checked;
    for (const [k, i] of inputs) d.handles[k] = i.value.trim();
    d.four = favourites().map(g => g.name);
    state.me = { ...state.me, ...d };
    saveMe();
    toast("Profile saved");
    close();
  });
  done.style.marginTop = "18px";
  b.append(done);
}

export async function publicProfile(name) {
  const b = page("@" + name), body_ = el("div");
  body_.append(el("p", "status", "Loading…"));
  b.append(body_);
  try {
    const p = await accountApi("GET", "u/" + encodeURIComponent(name));
    body_.textContent = "";
    const head_ = el("div", "banner" + (p.back ? " photo" : ""));
    head_.style.setProperty("--back", p.back ? artUrl(p.back) : BACKS[p.grad]?.[1] || BACKS[0][1]);
    const av = el("span", "avatar", p.avatar ? "" : p.display[0].toUpperCase());
    av.style.background = p.avatar ? artUrl(p.avatar) + " center 25%/180%" : p.color || COLORS[0];
    const who = el("div");
    who.append(el("h2", null, p.display), el("p", null, p.bio), el("small", null, p.games + " games, " + p.hours + " hours"));
    const row = el("div", "me");
    row.append(av, who);
    head_.append(row);
    body_.append(head_);
    if (p.pin) body_.append(el("p", null, "★ " + p.pin.name + " (" + p.pin.from + ")"));
    for (const [k, l] of HANDLES) if (p.handles?.[k]) body_.append(el("p", "note", l + ": " + p.handles[k]));
    const four = el("div", "four");
    p.four.forEach(g => four.append(cover(g)));
    four.style.gap = "8px";
    body_.append(head("Top four"), four);
  } catch (e) {
    body_.textContent = e.message;
  }
}
