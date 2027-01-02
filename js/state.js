// Shared application state, constants, derived stats, and localStorage helpers.
export const KEY = "shelf-life-v1";
export const SKEY = "shelf-life-session";
export const AKEY = "spinestack-account";
export const QKEY = "spinestack-daily";
export const PLAYER_KEY = "spinestack-player-id";
export const DAY = 864e5;
export const YEAR = new Date().getFullYear();

export const STATUS = ["Playing", "Backlog", "Finished", "Dropped", "Wishlist"];
export const PLATFORMS = ["PC", "PS5", "PS4", "Xbox Series", "Xbox One", "Switch", "Switch 2", "Steam Deck", "Mobile", "Retro"];
export const STYLES = [
  { n: "Night", bg: "#17132a", ink: "#f6f3ff", accent: "#ffb627" },
  { n: "Sunset", bg: "#ff7a59", ink: "#2a0d1e", accent: "#2a0d1e" },
  { n: "Paper", bg: "#f4f1ea", ink: "#1c1930", accent: "#4b3fd1" },
  { n: "Forest", bg: "#0f3b2e", ink: "#f1f7e8", accent: "#d9f06b", pro: true },
  { n: "Arcade", bg: "#12002b", ink: "#7ff7ff", accent: "#ff4fd8", pro: true }
];
export const PRICES = { yearly: "$14.99 a year", lifetime: "$34.99 once" };
export const BACKS = [
  ["Indigo", "linear-gradient(135deg,#3a2f73,#1c1833)"],
  ["Ember", "linear-gradient(135deg,#8a2f3d,#2a1633)"],
  ["Lagoon", "linear-gradient(135deg,#14665f,#17213f)"],
  ["Dusk", "linear-gradient(135deg,#7a4a12,#3a1f4f)"]
];
export const COLORS = ["#ffb627", "#ff7a8a", "#4fd1a5", "#7ea8ff", "#c79bff"];
export const THEMES = [["indigo", "Indigo"], ["walnut", "Walnut", true], ["neon", "Neon", true], ["glass", "Glass", true]];
export const HANDLES = [["psn", "PlayStation"], ["xbox", "Xbox"], ["steam", "Steam"], ["switch", "Switch code"]];
export const CONSOLES = [
  [7, "NES"], [3, "SNES"], [2, "Nintendo 64"], [4, "Game Boy"], [6, "Game Boy Color"],
  [5, "Game Boy Advance"], [18, "Nintendo DS"], [16, "GameCube"], [1, "Mega Drive / Genesis"],
  [11, "Master System"], [15, "Game Gear"], [39, "Saturn"], [12, "PlayStation"],
  [21, "PlayStation 2"], [41, "PSP"], [27, "Arcade"], [25, "Atari 2600"]
];
export const SOURCES = [["steam", "Steam"], ["xbox", "Xbox"], ["ra", "RetroAchievements"]];
export const ASK = {
  when: ["Mornings", "Afternoons", "Evenings", "Late nights", "Weekends"],
  mic: ["Mic on", "Mic sometimes", "No mic"],
  vibe: ["Chill", "Competitive", "Story co-op"]
};

export const state = {
  list: [],
  view: "home",
  only: "All",
  onlyPlat: "",
  onlyList: "",
  layout: "grid",
  style: 0,
  chosen: null,
  blob: null,
  draws: 0,
  session: null,
  goal: 0,
  me: { name: "", when: [], mic: [], vibe: [] },
  friend: null,
  shelfSort: "new",
  acct: { user: "", code: "" },
  acc: { token: null, user: null, owner: null, snap: {}, gone: {} },
  previewTheme: null,
  syncState: "",
  hadBadges: null,
  dailyCache: null,
  discover: {
    feed: null,
    browsing: false,
    tag: "",
    sort: "popular",
    query: "",
    browse: null,
    similarSeed: null,
    similar: null
  }
};

// Load saved browser data on startup.
try { state.list = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
try { state.session = JSON.parse(localStorage.getItem(SKEY)); } catch {}
try { state.layout = localStorage.getItem("shelf-life-layout") || "grid"; } catch {}
try { state.goal = +localStorage.getItem("spinestack-goal") || 0; } catch {}
try { state.me = { ...state.me, ...JSON.parse(localStorage.getItem("spinestack-me")) }; } catch {}
try { state.acct = { ...state.acct, ...JSON.parse(localStorage.getItem("shelf-life-accounts")) }; } catch {}
try { state.acc = { ...state.acc, ...JSON.parse(localStorage.getItem(AKEY)) }; } catch {}
try {
  const names = JSON.parse(localStorage.getItem("spinestack-four"));
  if (names) state.chosen = names.map(x => state.list.find(g => g.name === x)).filter(Boolean);
} catch {}

export const round = n => Math.round(n * 100) / 100;
export const dayStart = t => new Date(t).setHours(0, 0, 0, 0);
export const colorFor = s => "var(--" + s.toLowerCase() + ")";
export const owned = () => state.list.filter(g => g.status !== "Wishlist");
export const allLists = () => [...new Set(state.list.flatMap(g => g.lists || []))].sort((a, b) => a.localeCompare(b));
export const isPro = () => !!(state.acc.token && state.acc.user?.pro);
export const total = k => state.list.reduce((a, g) => a + (g[k] || 0), 0);
export const entries = () => state.list.flatMap(g => (g.log || []).map(e => ({ g, t: e.t, h: e.h }))).sort((a, b) => b.t - a.t);

export function streak() {
  const days = new Set(entries().map(e => dayStart(e.t)));
  let best = 0;
  for (const d of days) {
    let n = 1, t = d;
    while (days.has(t = dayStart(t - DAY / 2))) n++;
    best = Math.max(best, n);
  }
  return best;
}

export const BADGES = [
  ["First spine", "Add a game", "1", 1, () => owned().length],
  ["Collector", "Add 25 games", "25", 25, () => owned().length],
  ["Credits roll", "Finish a game", "✓", 1, () => state.list.filter(g => g.status === "Finished").length],
  ["Closer", "Finish 10 games", "10", 10, () => state.list.filter(g => g.status === "Finished").length],
  ["Century", "Log 100 hours", "100", 100, () => total("hours")],
  ["Critic", "Rate 10 games", "★", 10, () => state.list.filter(g => g.rating).length],
  ["On a roll", "Log 3 days in a row", "3d", 3, streak],
  ["Everywhere", "Play on 3 platforms", "3×", 3, () => new Set(state.list.map(g => g.platform).filter(Boolean)).size],
  ["Completionist", "Unlock every achievement in a game", "100%", 1, () => state.list.filter(g => g.achTotal && g.achDone >= g.achTotal).length]
];

export const earned = () => BADGES.filter(b => b[4]() >= b[3]).map(b => b[0]);

export const favourites = () => state.chosen?.some(g => owned().includes(g))
  ? state.chosen.filter(g => owned().includes(g))
  : owned().sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.hours || 0) - (a.hours || 0)).slice(0, 4);

export function recap() {
  const y = new Date().getFullYear();
  const mine = entries().filter(e => new Date(e.t).getFullYear() === y);
  const hours = round(mine.reduce((a, e) => a + e.h, 0));
  const by = new Map();
  mine.forEach(e => by.set(e.g, (by.get(e.g) || 0) + e.h));
  const top = [...by].sort((a, b) => b[1] - a[1])[0]?.[0];
  const done = state.list.filter(g => g.finished && new Date(g.finished).getFullYear() === y).length;
  return { y, hours, done, top, games: by.size, days: new Set(mine.map(e => dayStart(e.t))).size };
}

export function logHours(g, h) {
  const e = { t: Date.now(), h: round(h) };
  g.hours = round((g.hours || 0) + h);
  (g.log = g.log || []).push(e);
  return () => {
    g.hours = round(g.hours - e.h);
    g.log = g.log.filter(x => x !== e);
  };
}

export function findOnShelf(name, steam) {
  const lower = String(name || "").toLowerCase();
  return state.list.find(g => (steam && g.steam === String(steam)) || g.name.toLowerCase() === lower) || null;
}

export const keepAcc = () => { try { localStorage.setItem(AKEY, JSON.stringify(state.acc)); } catch {} };
export const saveMeLocal = () => { try { localStorage.setItem("spinestack-me", JSON.stringify(state.me)); } catch {} };
export const saveGoalLocal = () => { try { localStorage.setItem("spinestack-goal", String(state.goal)); } catch {} };
export const keepFourLocal = () => { try { localStorage.setItem("spinestack-four", JSON.stringify((state.chosen || []).map(g => g.name))); } catch {} };
export const saveAccountsLocal = () => { try { localStorage.setItem("shelf-life-accounts", JSON.stringify(state.acct)); } catch {} };

export function getGuestPlayerId() {
  try {
    let id = localStorage.getItem(PLAYER_KEY);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem(PLAYER_KEY, id);
    }
    return id;
  } catch {
    return "guest-fallback-01";
  }
}

state.hadBadges = earned();
