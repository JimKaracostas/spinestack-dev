// Local save + cloud account change tracking, merge, and sync.
import { KEY, earned, keepAcc, keepFourLocal, saveGoalLocal, saveMeLocal, state } from "./state.js";
import { $, toast } from "./dom.js";
import { accountApi } from "./api.js";
import { refresh } from "./sheet.js";

let syncTimer = 0;
let syncRun = null;

export function sig(g) {
  const t = JSON.stringify({ ...g, updated: 0 });
  let h = 0;
  for (let i = 0; i < t.length; i++) h = h * 31 + t.charCodeAt(i) | 0;
  return h;
}

export function stamp() {
  const names = new Set(state.list.map(g => g.name));
  for (const g of state.list) {
    const s = sig(g);
    if (state.acc.snap[g.name] !== s) {
      if (g.name in state.acc.snap || state.acc.tracking) g.updated = Date.now();
      state.acc.snap[g.name] = s;
    }
    delete state.acc.gone[g.name];
  }
  for (const n in state.acc.snap) {
    if (!names.has(n)) {
      state.acc.gone[n] = Date.now();
      delete state.acc.snap[n];
    }
  }
  state.acc.tracking = true;
  keepAcc();
}

export function mergeLibraries(a, b) {
  const gone = { ...b.gone };
  for (const [n, t] of Object.entries(a.gone || {})) gone[n] = Math.max(t, gone[n] || 0);
  const by = new Map();
  for (const g of [...a.games, ...b.games]) {
    const had = by.get(g.name);
    if (!had || (g.updated || 0) > (had.updated || 0)) by.set(g.name, g);
  }
  const newer = (b.me?.updated || 0) > (a.me?.updated || 0) ? b : a;
  return {
    games: [...by.values()].filter(g => !(gone[g.name] >= (g.updated || 0))),
    gone,
    me: newer.me,
    goal: newer.goal || a.goal || b.goal || 0
  };
}

export function bareSave() {
  try { localStorage.setItem(KEY, JSON.stringify(state.list)); }
  catch { toast("Couldn't save on this device"); }
  const now = earned();
  const fresh = state.hadBadges ? now.filter(n => !state.hadBadges.includes(n)) : [];
  state.hadBadges = now;
  if (fresh.length) setTimeout(() => toast("Badge earned: " + fresh[0]), 2000);
}

export function cancelQueuedSync() { clearTimeout(syncTimer); }

export function queueSync() {
  if (!state.acc.token) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync().catch(() => {}), 2500);
}

export function save() {
  stamp();
  bareSave();
  stamp();
  queueSync();
}

export function saveMe() {
  state.me.updated = Date.now();
  saveMeLocal();
  queueSync();
}

export function saveGoal() {
  saveGoalLocal();
  saveMe();
}

export function keepFour() {
  keepFourLocal();
  state.me.four = (state.chosen || []).map(g => g.name);
  saveMe();
}

export async function sync(force = false) {
  if (!state.acc.token) return;
  if (!force && (syncRun || !$("sheet").hidden)) return queueSync(); // never swap games out from under an open page
  while (syncRun) await syncRun.catch(() => {});
  if (!state.acc.token) return;
  clearTimeout(syncTimer);

  syncRun = (async () => {
    try {
      for (let tries = 0; tries < 3; tries++) {
        const remote = await accountApi("GET", "account/library");
        if (!force && !$("sheet").hidden) return queueSync();
        const local = { games: state.list, gone: state.acc.gone, me: state.me, goal: state.goal };
        const merged = remote.data ? mergeLibraries(local, remote.data) : local;
        state.list = merged.games;
        state.me = { ...state.me, ...merged.me };
        state.goal = merged.goal;
        state.acc.gone = merged.gone;
        state.acc.snap = Object.fromEntries(state.list.map(g => [g.name, sig(g)]));
        bareSave();
        saveMeLocal();
        saveGoalLocal();
        keepAcc();
        try {
          await accountApi("PUT", "account/library", { base: remote.version, data: merged });
          break;
        } catch (e) {
          if (e.status !== 409 || tries === 2) throw e;
        }
      }
      state.syncState = "Synced just now";
      state.chosen = state.me.four ? state.me.four.map(n => state.list.find(g => g.name === n)).filter(Boolean) : state.chosen;
      refresh();
    } catch (e) {
      state.syncState = e.message;
      throw e;
    } finally {
      syncRun = null;
    }
  })();

  return syncRun;
}

stamp();
