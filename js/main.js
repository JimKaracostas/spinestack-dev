// Application bootstrap: wires views, navigation, shortcuts, hash links, service worker, and account sync.
import { KEY, keepAcc, state } from "./state.js";
import { $, setToastUndoHook, toast } from "./dom.js";
import { accountApi } from "./api.js";
import { save, sync } from "./sync.js";
import { close, go, hide, paintSession, refresh, registerViews, setSheetSaveHook } from "./sheet.js";
import { homeView } from "./views/home.js";
import { discoverView } from "./views/discover.js";
import { libraryView, wireLibraryControls } from "./views/library.js";
import { statsView, wireStatsControls } from "./views/stats.js";
import { profileView } from "./views/profile.js";
import { finder } from "./features/finder.js";
import { wireShareButton } from "./features/share.js";
import { decodeCard, openTogether } from "./features/together.js";
import { publicProfile } from "./features/account.js";
import { playDaily } from "./features/daily.js";
import { upgradeCovers } from "./art.js";

registerViews({
  home: homeView,
  discover: discoverView,
  library: libraryView,
  stats: statsView,
  profile: profileView
});

setSheetSaveHook(save);
setToastUndoHook(() => { save(); refresh(); });

// Navigation buttons & floating Add button
for (const b of document.querySelectorAll("nav [data-v]")) {
  b.onclick = () => {
    if (b.dataset.v === "library") state.only = "All";
    go(b.dataset.v);
  };
}
$("add").onclick = () => finder();

// Sheet backdrop click & back-button close
$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) close(); });
addEventListener("popstate", () => hide());

// Keyboard shortcuts
addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("sheet").hidden) return close();
  if (!$("sheet").hidden || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const to = { 1: "home", 2: "discover", 3: "library", 4: "stats", 5: "profile" }[e.key];
  if (to) go(to);
  else if (e.key.toLowerCase() === "n") { e.preventDefault(); finder(); }
  else if (e.key === "/") { e.preventDefault(); state.only = "All"; go("library"); $("filter").focus(); }
});

// Wire view-specific controls
wireLibraryControls();
wireStatsControls();
wireShareButton();

// Hash routing: #p= friend card, #u= public profile, #daily today's cover
function handleHash() {
  const hash = location.hash;
  if (hash.startsWith("#p=")) {
    const f = decodeCard(hash);
    history.replaceState(null, "", location.pathname);
    if (f) { state.friend = f; go("profile"); openTogether(); }
    else toast("That friend link is broken");
    return;
  }
  const u = hash.match(/^#u=([a-z0-9_]{3,20})$/i);
  if (u) {
    history.replaceState(null, "", location.pathname);
    publicProfile(u[1].toLowerCase());
    return;
  }
  if (hash === "#daily") {
    history.replaceState(null, "", location.pathname);
    playDaily();
  }
}
addEventListener("hashchange", handleHash);

// Sync across browser tabs
addEventListener("storage", e => {
  if (e.key !== KEY || !$("sheet").hidden) return;
  try { state.list = JSON.parse(e.newValue) || []; state.chosen = null; refresh(); } catch {}
});

// Play timer tick
setInterval(paintSession, 1000);

// Service worker for offline PWA support
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// Initial render & background account sync
refresh();
paintSession();
handleHash();
upgradeCovers(state.list, () => { save(); if ($("sheet").hidden) refresh(); });

if (state.acc.token) {
  const check = () => accountApi("GET", "account/me").then(u => { state.acc.user = u; keepAcc(); refresh(); }).catch(() => {});
  check();
  sync().catch(() => {});
  if (location.search.includes("paid=1")) {
    history.replaceState(null, "", location.pathname);
    toast("Thanks. Pro switches on in a moment.");
    setTimeout(check, 5000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync().catch(() => {}); });
}
