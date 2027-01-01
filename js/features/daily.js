// Truly daily server-locked cover guessing game (one shared UTC puzzle per day, streaks, countdown, share grid).
import { QKEY, findOnShelf, state } from "../state.js";
import { btn, cover, el, toast } from "../dom.js";
import { loadImage, wikiQuery } from "../wiki.js";
import { dailyApi } from "../api.js";
import { save } from "../sync.js";
import { close, currentSeq, sheet } from "../sheet.js";
import { detail } from "./detail.js";

const LEVELS = [9, 14, 22, 36, 60];
let countdownTimer = 0;

function readLocalHint() {
  try { return JSON.parse(localStorage.getItem(QKEY)) || null; } catch { return null; }
}
function saveLocalHint(data) {
  try {
    localStorage.setItem(QKEY, JSON.stringify({
      day: data.day,
      num: data.num,
      done: data.mine?.done || false,
      won: data.mine?.won || false,
      tries: data.mine?.tries || 0,
      streak: data.streak || 0
    }));
  } catch {}
}

function formatCountdown(nextAt) {
  const left = Math.max(0, Math.floor((nextAt - Date.now()) / 1000));
  const h = String(Math.floor(left / 3600)).padStart(2, "0");
  const m = String(Math.floor(left % 3600 / 60)).padStart(2, "0");
  const s = String(left % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function shareText(data) {
  const max = data.maxTries || 5;
  const mine = data.mine;
  const squares = [];
  for (let i = 0; i < max; i++) {
    if (i < mine.tries - 1) squares.push("🟥");
    else if (i === mine.tries - 1) squares.push(mine.won ? "🟩" : "🟥");
    else squares.push("⬜");
  }
  const score = mine.won ? `${mine.tries}/${max}` : `X/${max}`;
  const link = location.origin + location.pathname + "#daily";
  return `Spinestack Daily #${data.num} — ${score}\n${squares.join("")}\nStreak: ${data.streak}\n${link}`;
}

export function dailyPanel() {
  const cached = state.dailyCache || readLocalHint();
  const todayUtc = new Date().toISOString().slice(0, 10);
  const sub = el("small");
  const title = el("strong", null, cached?.day === todayUtc && cached?.num ? `Today's cover #${cached.num}` : "Today's cover");

  const paintSub = d => {
    if (!d || d.day !== todayUtc) {
      sub.textContent = "One shared blurry box art every day";
      return;
    }
    title.textContent = `Today's cover #${d.num}`;
    if (d.done) {
      sub.textContent = d.won
        ? `Solved in ${d.tries}/5 · Streak ${d.streak}`
        : "Missed today · New one at 00:00 UTC";
    } else if (d.tries > 0) {
      sub.textContent = `${5 - d.tries} guesses left today`;
    } else {
      sub.textContent = "Same cover for everyone · Resets at 00:00 UTC";
    }
  };
  paintSub(cached);

  // Quietly refresh from the server so streaks and today's puzzle number stay accurate across devices.
  if (!state.dailyCache || state.dailyCache.day !== todayUtc) {
    dailyApi("GET", "daily").then(data => {
      state.dailyCache = {
        day: data.day,
        num: data.num,
        done: data.mine.done,
        won: data.mine.won,
        tries: data.mine.tries,
        streak: data.streak
      };
      saveLocalHint(data);
      paintSub(state.dailyCache);
    }).catch(() => {});
  }

  const p = btn("panel", null, playDaily), t = el("div");
  t.append(title, sub);
  p.append(el("span", "qmark", "?"), t);
  return p;
}

export async function playDaily() {
  clearInterval(countdownTimer);
  const b = sheet(), mineSeq = currentSeq();
  const top = el("div", "top");
  top.append(el("h1", null, "Today's cover"), btn("close", "×", () => { clearInterval(countdownTimer); close(); }));
  const body = el("div");
  body.append(el("p", "status", "Loading today's puzzle…"));
  b.append(top, body);

  let data, img;
  try {
    data = await dailyApi("GET", "daily");
    img = await loadImage(data.image);
    if (!img) throw new Error("Today's cover image didn't load.");
  } catch (e) {
    if (mineSeq === currentSeq()) {
      body.textContent = "";
      body.append(el("p", "status", e.message || "Today's cover didn't load. Check your connection."), btn("soft", "Try again", playDaily));
    }
    return;
  }
  if (mineSeq !== currentSeq()) return;

  saveLocalHint(data);
  state.dailyCache = {
    day: data.day,
    num: data.num,
    done: data.mine.done,
    won: data.mine.won,
    tries: data.mine.tries,
    streak: data.streak
  };

  body.textContent = "";
  const metaRow = el("div", "daily-meta");
  const canvas = el("canvas");
  canvas.id = "mystery";
  canvas.setAttribute("aria-label", "Daily blurred game cover");
  const pips = el("div", "daily-pips");
  const hintsRow = el("div", "daily-hints");
  const info = el("p", "status");
  const q = el("input", "field");
  q.type = "search"; q.placeholder = "Which game is it?"; q.setAttribute("aria-label", "Your guess");
  const out = el("div");
  const log = el("div");
  const after = el("div");

  let searchTimer = 0, searchId = 0, submitting = false;

  const paint = () => {
    const m = data.mine;
    const max = data.maxTries || 5;

    metaRow.textContent = "";
    metaRow.append(
      el("span", null, `Daily #${data.num} · ${data.day} UTC`),
      el("span", null, data.stats?.played ? `${data.stats.solveRate}% solved (${data.stats.played})` : "Be the first today")
    );

    const w = m.done ? img.width : LEVELS[Math.min(m.tries, LEVELS.length - 1)];
    canvas.width = w;
    canvas.height = Math.round(w * 1.5);
    canvas.classList.toggle("sharp", m.done);
    const x = canvas.getContext("2d");
    const k = Math.max(canvas.width / img.width, canvas.height / img.height);
    x.drawImage(img, (canvas.width - img.width * k) / 2, (canvas.height - img.height * k) / 2, img.width * k, img.height * k);

    pips.textContent = "";
    for (let i = 0; i < max; i++) {
      let cls = "daily-pip";
      if (i < m.tries - 1) cls += " miss";
      else if (i === m.tries - 1) cls += m.won ? " hit" : " miss";
      pips.append(el("span", cls));
    }

    hintsRow.textContent = "";
    if (m.hints?.year) hintsRow.append(el("span", "daily-hint", "Year: " + m.hints.year));
    if (m.hints?.desc) hintsRow.append(el("span", "daily-hint", m.hints.desc));

    log.textContent = "";
    m.guesses.forEach((g, idx) => {
      const isWin = m.won && idx === m.guesses.length - 1;
      log.append(el("p", isWin ? "guess ok" : "guess", (isWin ? "✓ " : "✕ ") + g));
    });

    if (m.done) {
      info.textContent = m.won
        ? `Yes, it's ${m.answer.name}! Solved in ${m.tries}/${max}.`
        : `It was ${m.answer.name}.`;
    } else {
      const left = max - m.tries;
      info.textContent = `${left} ${left === 1 ? "guess" : "guesses"} left. Each miss sharpens the box and unlocks clues.`;
    }

    q.hidden = m.done;
    if (m.done) out.textContent = "";

    after.textContent = "";
    if (m.done) {
      const statsGrid = el("div", "daily-stats");
      for (const [val, lbl] of [[data.streak, "Streak"], [data.bestStreak, "Best"], [data.totalWon, "Solved"]]) {
        const box = el("div", "daily-stat");
        box.append(el("b", null, String(val)), el("span", null, lbl));
        statsGrid.append(box);
      }
      after.append(statsGrid);

      if (data.history?.length) {
        const hist = el("div", "daily-history");
        for (const h of data.history) {
          const d = el("span", "daily-dot " + (h.status !== "none" ? h.status : "") + (h.day === data.day ? " today" : ""), h.day.slice(8));
          d.title = h.day + ": " + (h.status === "won" ? `Solved in ${h.tries}` : h.status === "lost" ? "Missed" : "Not played");
          hist.append(d);
        }
        after.append(hist);
      }

      const cd = el("p", "daily-countdown");
      const updateCd = () => {
        if (mineSeq !== currentSeq()) { clearInterval(countdownTimer); return; }
        cd.textContent = "";
        cd.append("Next daily cover in ", el("b", null, formatCountdown(data.nextAt)));
      };
      updateCd();
      clearInterval(countdownTimer);
      countdownTimer = setInterval(updateCd, 1000);
      after.append(cd);

      const shareBtn = btn("cta", "Share result", async () => {
        const text = shareText(data);
        if (navigator.share) {
          try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; }
        }
        try { await navigator.clipboard.writeText(text); toast("Result copied"); }
        catch { toast("Couldn't copy result"); }
      });
      after.append(shareBtn);

      const ans = m.answer;
      const existing = findOnShelf(ans.name, ans.steam);
      const row = el("div", "duo");
      if (existing) {
        row.append(btn("soft", "Open on my shelf", () => detail(existing)));
      } else {
        row.append(
          btn("soft", "+ Wishlist", () => {
            state.list.unshift({ name: ans.name, wiki: ans.wiki, steam: ans.steam, cover: ans.cover, status: "Wishlist", hours: 0, rating: null, note: "" });
            save();
            toast("Added to Wishlist");
            paint();
          }),
          btn("soft", "Add to shelf", () => detail({ name: ans.name, wiki: ans.wiki, steam: ans.steam, cover: ans.cover }, true))
        );
      }
      after.append(row);
    }

    if (data.yesterday) {
      const y = data.yesterday;
      const card = btn("daily-yesterday", null, () => {
        const have = findOnShelf(y.name, y.steam);
        detail(have || { name: y.name, wiki: y.wiki, steam: y.steam, cover: y.cover }, !have);
      });
      const txt = el("div");
      txt.append(el("small", null, `Yesterday (#${y.num})`), el("strong", null, y.name));
      card.append(cover({ name: y.name, cover: y.cover }), txt);
      after.append(card);
    }
  };

  const submitGuess = async (guess, wiki = null) => {
    if (submitting || data.mine.done) return;
    submitting = true;
    out.textContent = "";
    q.value = "";
    try {
      const res = await dailyApi("POST", "daily/guess", { day: data.day, guess, wiki });
      if (mineSeq !== currentSeq()) return;
      if (res.duplicate) {
        toast("You already guessed " + guess);
      } else {
        data = { ...data, ...res };
        saveLocalHint(data);
        state.dailyCache = {
          day: data.day,
          num: data.num,
          done: data.mine.done,
          won: data.mine.won,
          tries: data.mine.tries,
          streak: data.streak
        };
        paint();
      }
    } catch (e) {
      toast(e.message || "Couldn't check guess");
      if (e.status === 409) playDaily();
    } finally {
      submitting = false;
    }
  };

  q.onkeydown = e => {
    if (e.key === "Enter") {
      e.preventDefault();
      const v = q.value.trim();
      if (v.length >= 2) submitGuess(v, null);
    }
  };

  q.oninput = () => {
    clearTimeout(searchTimer);
    const v = q.value.trim(), id = ++searchId;
    out.textContent = "";
    if (v.length < 2) return;
    searchTimer = setTimeout(async () => {
      try {
        const [pages, more] = await Promise.all([
          wikiQuery({ generator: "search", gsrsearch: v + ' hastemplate:"Infobox video game"', gsrlimit: "8" }),
          wikiQuery({ generator: "prefixsearch", gpssearch: v, gpslimit: "8" })
        ]);
        if (id !== searchId || mineSeq !== currentSeq() || data.mine.done) return;
        const seen = new Set();
        out.textContent = "";
        const combined = [
          ...more.filter(p => /\bgame\b/i.test(p.description || "") && !/series|franchise|developer|publisher|company|character/i.test(p.description)),
          ...pages
        ];
        for (const p of combined) {
          if (seen.has(p.pageid) || seen.size >= 8) continue;
          seen.add(p.pageid);
          const name = p.title.replace(/ \((\d{4} )?(video )?game\)$/i, "");
          const b_ = btn("soft", name, () => submitGuess(name, p.pageid));
          b_.style.marginTop = "8px";
          out.append(b_);
        }
      } catch {
        if (id === searchId) out.textContent = "Search didn't load. Press Enter to guess directly.";
      }
    }, 280);
  };

  body.append(metaRow, canvas, pips, hintsRow, info, q, out, log, after);
  paint();
}
