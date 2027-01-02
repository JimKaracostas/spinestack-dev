// Library view: filter by search, status, and platform, sort, and toggle grid/list layout.
import { PLATFORMS, STATUS, allLists, state } from "../state.js";
import { $, btn, tile } from "../dom.js";
import { detail } from "../features/detail.js";

export function libraryView() {
  const chips = $("chips");
  chips.textContent = "";
  for (const s of ["All", ...STATUS]) {
    const b = btn(null, s, () => { state.only = s; libraryView(); });
    b.setAttribute("aria-pressed", String(s === state.only));
    chips.append(b);
  }

  const q = $("filter").value.trim().toLowerCase();
  const by = $("sort").value;
  const used = PLATFORMS.filter(p => state.list.some(g => g.platform === p));
  const pc = $("platchips");
  pc.textContent = "";
  pc.hidden = !used.length;
  if (!used.includes(state.onlyPlat)) state.onlyPlat = "";
  for (const p of used) {
    const b = btn(null, p, () => { state.onlyPlat = state.onlyPlat === p ? "" : p; libraryView(); });
    b.setAttribute("aria-pressed", String(p === state.onlyPlat));
    pc.append(b);
  }

  const mine = allLists(), lc = $("listchips");
  lc.textContent = "";
  lc.hidden = !mine.length;
  if (!mine.includes(state.onlyList)) state.onlyList = "";
  for (const name of mine) {
    const b = btn(null, name, () => { state.onlyList = state.onlyList === name ? "" : name; libraryView(); });
    b.setAttribute("aria-pressed", String(name === state.onlyList));
    lc.append(b);
  }

  const shown = state.list.filter(g =>
    (!state.onlyList || g.lists?.includes(state.onlyList)) &&
    (!state.onlyPlat || g.platform === state.onlyPlat) &&
    (state.only === "All" || g.status === state.only) &&
    g.name.toLowerCase().includes(q)
  );
  if (by === "name") shown.sort((a, b) => a.name.localeCompare(b.name));
  else if (by !== "new") shown.sort((a, b) => (b[by] || 0) - (a[by] || 0));

  $("count").textContent = shown.length + (shown.length === 1 ? " game" : " games");
  const grid = $("libgrid");
  grid.textContent = "";
  grid.classList.toggle("rows", state.layout === "rows");
  $("layout").textContent = state.layout === "rows" ? "Grid view" : "List view";
  shown.forEach(g => grid.append(tile(g, () => detail(g))));
}

export function wireLibraryControls() {
  $("layout").onclick = () => {
    state.layout = state.layout === "rows" ? "grid" : "rows";
    try { localStorage.setItem("shelf-life-layout", state.layout); } catch {}
    libraryView();
  };
  $("filter").oninput = $("sort").onchange = libraryView;
}
