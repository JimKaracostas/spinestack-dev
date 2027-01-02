// Accounts, library sync, public profiles, and Stripe billing (backed by D1).
import { DAYMS, LIFETIME, clip, err, readBody, safeArt } from "./http.js";
import { ensureTables, noteAttempt, throttle } from "./db.js";
import { createSession, hashPassword, hashRecoveryCode, hex, newRecoveryCode, publicUser, randomHex, same, sha, signedIn } from "./auth.js";

const enc = new TextEncoder();

async function stripe(env, path, fields) {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + env.STRIPE_SECRET, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields)
  });
  const j = await r.json();
  if (!r.ok) throw err("Payment service: " + (j.error?.message || r.status), 502);
  return j;
}

async function webhook(request, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw err("Payments aren't set up.", 501);
  const raw = await request.text();
  const head = request.headers.get("Stripe-Signature") || "";
  const t = head.match(/t=(\d+)/)?.[1];
  const sigs = [...head.matchAll(/v1=([0-9a-f]+)/g)].map(m => m[1]);
  const key = await crypto.subtle.importKey("raw", enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + raw)));
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !sigs.some(s => same(s, want))) throw err("Bad signature", 400);

  const { type, data } = JSON.parse(raw);
  const o = data.object;
  const db = env.DB;
  await ensureTables(db);
  const year = Date.now() + 368 * DAYMS;

  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && o.payment_status === "paid") {
    await db.prepare("UPDATE users SET pro_until=MAX(pro_until,?),customer=? WHERE id=?").bind(o.mode === "payment" ? LIFETIME : year, o.customer || null, +o.client_reference_id).run();
  } else if (type === "invoice.paid") {
    await db.prepare("UPDATE users SET pro_until=MAX(pro_until,?) WHERE customer=?").bind(year, o.customer).run();
  } else if (type === "customer.subscription.deleted") {
    await db.prepare("UPDATE users SET pro_until=? WHERE customer=? AND pro_until<?").bind(Date.now(), o.customer, LIFETIME).run();
  } else if (type === "charge.refunded" && o.refunded) {
    await db.prepare("UPDATE users SET pro_until=0 WHERE customer=?").bind(o.customer).run();
  }
  return Response.json({ ok: true });
}

export async function handleAccount(url, request, env) {
  const route = request.method + " " + url.pathname.slice(5);
  if (!env.DB) throw err("Accounts need a D1 database bound as DB in Cloudflare.", 501);
  if (route === "POST billing/webhook") return webhook(request, env);

  const db = env.DB;
  await ensureTables(db);
  const ip = request.headers.get("CF-Connecting-IP") || "local";

  if (route === "POST account/signup") {
    const b = await readBody(request);
    const name = String(b.username || "").trim().toLowerCase();
    const password = String(b.password || "");
    if (!/^[a-z0-9_]{3,20}$/.test(name)) throw err("Usernames are 3 to 20 letters, numbers or _.", 400);
    if (password.length < 8 || password.length > 200) throw err("Use a password of at least 8 characters.", 400);
    if (b.age !== true) throw err("You need to be 13 or older.", 400);
    await throttle(db, "signup:" + ip, 5, 60);
    await noteAttempt(db, "signup:" + ip);

    const salt = randomHex(16);
    const recovery = newRecoveryCode();
    let id;
    try {
      id = (await db.prepare("INSERT INTO users(name,hash,salt,recovery) VALUES(?,?,?,?)").bind(name, await hashPassword(password, salt), salt, await hashRecoveryCode(recovery)).run()).meta.last_row_id;
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw err("That username is taken.", 409);
      throw e;
    }
    return Response.json({ token: await createSession(db, id), user: { name, pro: false, billing: false }, recovery });
  }

  if (route === "POST account/login") {
    const b = await readBody(request);
    const name = String(b.username || "").trim().toLowerCase();
    const k = "login:" + ip + ":" + name;
    await throttle(db, k, 8, 15);
    const u = await db.prepare("SELECT * FROM users WHERE name=?").bind(name).first();
    const h = await hashPassword(String(b.password || ""), u?.salt || "none");
    if (!u || !same(h, u.hash)) {
      await noteAttempt(db, k);
      throw err("Wrong username or password.", 401);
    }
    return Response.json({ token: await createSession(db, u.id), user: publicUser(u) });
  }

  if (route === "POST account/recover") {
    const b = await readBody(request);
    const name = String(b.username || "").trim().toLowerCase();
    const next = String(b.password || "");
    const k = "recover:" + name;
    const mine = "recover-ip:" + ip;
    if (next.length < 8 || next.length > 200) throw err("Use a password of at least 8 characters.", 400);
    await throttle(db, k, 8, 60);
    await throttle(db, mine, 20, 60);
    const u = await db.prepare("SELECT * FROM users WHERE name=?").bind(name).first();
    if (!u?.recovery || !same(await hashRecoveryCode(b.code), u.recovery)) {
      await noteAttempt(db, k);
      await noteAttempt(db, mine);
      throw err("That username and recovery code don't match.", 401);
    }
    const salt = randomHex(16);
    const recovery = newRecoveryCode();
    // Checking the old recovery hash in WHERE means one code can't be spent twice.
    const r = await db.prepare("UPDATE users SET hash=?,salt=?,recovery=? WHERE id=? AND recovery=?").bind(await hashPassword(next, salt), salt, await hashRecoveryCode(recovery), u.id, u.recovery).run();
    if (!r.meta.changes) throw err("That username and recovery code don't match.", 401);
    await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
    return Response.json({ token: await createSession(db, u.id), user: publicUser(u), recovery });
  }

  if (route.startsWith("GET u/")) {
    const u = await db.prepare("SELECT * FROM users WHERE name=?").bind(decodeURIComponent(route.slice(6)).toLowerCase()).first();
    const p = u && JSON.parse(u.profile);
    if (!p?.public) throw err("That profile doesn't exist or is private.", 404);
    const games = (JSON.parse(u.library || "{}").games || []).filter(g => g.status !== "Wishlist");
    return Response.json({
      avatar: safeArt(p.avatar),
      back: safeArt(p.back),
      grad: p.grad == null ? null : +p.grad || 0,
      handles: Object.fromEntries(["psn", "xbox", "steam", "switch"].map(k => [k, clip(p.handles?.[k], 30)])),
      pin: p.pin ? { name: clip(p.pin.name, 80), from: clip(p.pin.from, 80), icon: safeArt(p.pin.icon) } : null,
      name: u.name,
      pro: u.pro_until > Date.now(),
      display: p.name || u.name,
      bio: p.bio || "",
      color: p.color || "",
      games: games.length,
      hours: Math.round(games.reduce((s, g) => s + (+g.hours || 0), 0)),
      four: (p.four || []).map(n => games.find(g => g.name === n)).filter(Boolean).slice(0, 4).map(g => ({ name: g.name, cover: safeArt(g.cover) }))
    });
  }

  const u = await signedIn(db, request);
  if (route === "GET account/me") return Response.json(publicUser(u));
  if (route === "POST account/logout") {
    await db.prepare("DELETE FROM sessions WHERE token=?").bind(await sha((request.headers.get("Authorization") || "").slice(7))).run();
    return Response.json({ ok: true });
  }
  if (route === "GET account/library") return Response.json({ version: u.version, data: u.library ? JSON.parse(u.library) : null });
  if (route === "PUT account/library") {
    const b = await readBody(request);
    const d = b.data;
    if (!d || !Array.isArray(d.games)) throw err("Bad library", 400);
    const r = await db.prepare("UPDATE users SET library=?,profile=?,version=version+1 WHERE id=? AND version=?").bind(JSON.stringify(d), JSON.stringify(d.me || {}), u.id, +b.base).run();
    if (!r.meta.changes) {
      const now = await db.prepare("SELECT library,version FROM users WHERE id=?").bind(u.id).first();
      return Response.json({ error: "conflict", version: now.version, data: JSON.parse(now.library) }, { status: 409 });
    }
    return Response.json({ version: +b.base + 1 });
  }

  if (route === "PUT account/password" || route === "DELETE account/me" || route === "POST account/recovery") {
    const b = await readBody(request);
    const k = "login:" + ip + ":" + u.name;
    await throttle(db, k, 8, 15);
    if (!same(await hashPassword(String(b.password || ""), u.salt), u.hash)) {
      await noteAttempt(db, k);
      throw err("Your current password is wrong.", 403);
    }
    if (route === "POST account/recovery") {
      const recovery = newRecoveryCode();
      await db.prepare("UPDATE users SET recovery=? WHERE id=?").bind(await hashRecoveryCode(recovery), u.id).run();
      return Response.json({ recovery });
    }
    if (route === "PUT account/password") {
      if (String(b.next || "").length < 8) throw err("Use a password of at least 8 characters.", 400);
      const salt = randomHex(16);
      await db.prepare("UPDATE users SET hash=?,salt=? WHERE id=?").bind(await hashPassword(String(b.next), salt), salt, u.id).run();
      await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
      return Response.json({ token: await createSession(db, u.id) });
    }
    if (u.customer && u.pro_until > Date.now() && u.pro_until < LIFETIME) {
      throw err("Cancel your subscription first, under Manage billing.", 409);
    }
    await db.prepare("DELETE FROM sessions WHERE user=?").bind(u.id).run();
    await db.prepare("DELETE FROM users WHERE id=?").bind(u.id).run();
    return Response.json({ ok: true });
  }

  if (route === "POST billing/checkout") {
    const plan = (await readBody(request)).plan === "lifetime" ? "lifetime" : "yearly";
    const price = env["STRIPE_PRICE_" + plan.toUpperCase()];
    if (!env.STRIPE_SECRET || !price) throw err("Payments aren't set up yet.", 501);
    if (u.pro_until > Date.now()) throw err("You already have Pro.", 409);
    const s = await stripe(env, "checkout/sessions", {
      mode: plan === "lifetime" ? "payment" : "subscription",
      "line_items[0][price]": price,
      "line_items[0][quantity]": "1",
      client_reference_id: String(u.id),
      ...(u.customer ? { customer: u.customer } : plan === "lifetime" ? { customer_creation: "always" } : {}),
      success_url: url.origin + "/?paid=1",
      cancel_url: url.origin + "/"
    });
    return Response.json({ url: s.url });
  }

  if (route === "POST billing/portal") {
    if (!u.customer) throw err("There's no subscription on this account.", 404);
    const s = await stripe(env, "billing_portal/sessions", { customer: u.customer, return_url: url.origin + "/" });
    return Response.json({ url: s.url });
  }

  throw err("not found", 404);
}
