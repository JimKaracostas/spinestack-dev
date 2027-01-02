// Top Four share image generator and yearly recap share card.
import { STYLES, favourites, isPro, owned, recap, state } from "../state.js";
import { $, btn, downloadFile, el, tile, toast } from "../dom.js";
import { loadImage } from "../image.js";
import { keepFour } from "../sync.js";
import { close, sheet } from "../sheet.js";

export async function drawTopFour() {
  const mine = ++state.draws;
  const four = favourites();
  const t = STYLES[state.style];
  const locked = t.pro && !isPro();
  state.blob = null;
  $("share").disabled = true;
  $("share").textContent = locked ? "Preview only: this style needs Pro" : "Share image";
  const imgs = await Promise.all(four.map(g => loadImage(g.cover)));
  if (mine !== state.draws) return;

  const c = $("preview"), x = c.getContext("2d");
  const font = (w, n) => { x.font = w + " " + n + "px 'Bricolage Grotesque',system-ui,sans-serif"; };
  x.fillStyle = t.bg;
  x.fillRect(0, 0, 1080, 1920);
  x.fillStyle = t.ink;
  x.textAlign = "left";
  font(800, 128);
  x.fillText("My top four", 70, 230);
  four.forEach((g, n) => {
    const px = 70 + (n % 2) * 482, py = 330 + Math.floor(n / 2) * 726, w = 458, h = 620, i = imgs[n];
    x.save();
    x.beginPath();
    x.roundRect(px, py, w, h, 28);
    x.clip();
    x.fillStyle = "#2e2850";
    x.fillRect(px, py, w, h);
    if (i) {
      const k = Math.max(w / i.width, h / i.height);
      x.drawImage(i, px + (w - i.width * k) / 2, py + (h - i.height * k) / 2, i.width * k, i.height * k);
    }
    x.restore();
    x.fillStyle = t.ink;
    font(600, 38);
    x.fillText(g.name, px, py + h + 50, w);
    if (g.rating) {
      x.fillStyle = t.accent;
      font(600, 34);
      x.fillText("★".repeat(Math.floor(g.rating / 2)) + (g.rating % 2 ? "½" : ""), px, py + h + 92);
    }
  });
  x.fillStyle = t.accent;
  font(800, 44);
  x.fillText("Spinestack", 70, 1860);
  c.toBlob(b => {
    if (mine === state.draws) {
      state.blob = b;
      $("share").disabled = locked || !four.length;
    }
  });
}

function renderPicker() {
  const box = $("picker");
  box.textContent = "";
  const four = favourites();
  $("styles").textContent = "";
  STYLES.forEach((t, n) => {
    const b = btn(null, t.n, () => { state.style = n; renderPicker(); });
    b.setAttribute("aria-pressed", n === state.style);
    $("styles").append(b);
  });
  for (const g of owned()) {
    const t = tile(g, () => {
      const now = favourites();
      if (now.includes(g)) state.chosen = now.filter(a => a !== g);
      else if (now.length < 4) state.chosen = [...now, g];
      else return toast("Remove one first");
      keepFour();
      const y = $("sheet").scrollTop, box_ = $("sheetbody").scrollTop;
      renderPicker();
      $("sheet").scrollTop = y;
      $("sheetbody").scrollTop = box_;
    }, g.name);
    t.setAttribute("aria-pressed", four.includes(g));
    box.append(t);
  }
  drawTopFour();
}

export function openTopFour() {
  const b = sheet(), top = el("div", "top");
  top.append(el("h1", null, "Share"), btn("close", "×", close));
  b.append(top, $("topfour"));
  renderPicker();
}

export async function shareRecap() {
  const r = recap(), img = await loadImage(r.top?.cover), c = el("canvas");
  c.width = 1080; c.height = 1920;
  const x = c.getContext("2d");
  const text = (t, size, py, color) => {
    x.fillStyle = color || "#f6f3ff";
    x.font = "800 " + size + "px 'Bricolage Grotesque',system-ui,sans-serif";
    x.fillText(t, 80, py, 920);
  };
  x.fillStyle = "#17132a";
  x.fillRect(0, 0, 1080, 1920);
  text("My " + r.y, 130, 240);
  text(r.hours + " hours", 150, 450, "#ffb627");
  text(r.games + (r.games === 1 ? " game" : " games") + " on " + r.days + (r.days === 1 ? " day" : " days"), 56, 550);
  text(r.done + " finished", 56, 630);
  if (r.top) {
    text("Played most", 48, 800, "#a69fc4");
    text(r.top.name, 64, 880);
    if (img) {
      const k = Math.min(700 / img.width, 860 / img.height);
      x.drawImage(img, 80, 930, img.width * k, img.height * k);
    }
  }
  text("Spinestack", 44, 1860, "#ffb627");
  c.toBlob(async b => {
    const f = new File([b], "spinestack-" + r.y + ".png", { type: "image/png" });
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    downloadFile(f);
  });
}

export function wireShareButton() {
  $("share").onclick = async () => {
    if (!state.blob) return;
    const file = new File([state.blob], "spinestack.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch {}
    } else {
      downloadFile(file);
    }
  };
}
