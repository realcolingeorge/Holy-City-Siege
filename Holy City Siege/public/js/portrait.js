// Commander portraits: turns a friend's photo into a holographic badge (in-world) and a dossier card (HUD).
const cache = new Map();
export function loadImage(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  cache.set(src, p); return p;
}
const hex = (c) => { const n = parseInt(c.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// fit the photo so the head sits in the upper-middle of the frame
function drawFit(g, img, x, y, w, h, zoom = 1) {
  if (!img) return;
  const s = Math.max(w / img.width, h / img.height) * zoom;
  const dw = img.width * s, dh = img.height * s;
  g.drawImage(img, x + (w - dw) / 2, y + (h - dh) * 0.35, dw, dh);
}

export function hologram(img, color, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const [r, gg, b] = hex(color); const R = size / 2;
  // badge background
  const bg = g.createRadialGradient(R, R * 0.8, 0, R, R, R);
  bg.addColorStop(0, `rgba(${r},${gg},${b},0.55)`); bg.addColorStop(0.7, `rgba(${r * 0.2},${gg * 0.2},${b * 0.2},0.85)`); bg.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.beginPath(); g.arc(R, R, R * 0.86, 0, Math.PI * 2); g.clip();
  g.fillStyle = bg; g.fillRect(0, 0, size, size);
  // tinted photo
  const t = document.createElement('canvas'); t.width = t.height = size; const tg = t.getContext('2d');
  drawFit(tg, img, size * 0.08, size * 0.1, size * 0.84, size * 0.9, 1.0);
  const id = tg.getImageData(0, 0, size, size); const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const L = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const row = ((i / 4) / size) | 0; const scan = row % 3 === 0 ? 0.72 : 1;
    const k = Math.pow(L, 0.85) * scan;
    d[i] = Math.min(255, (r * 0.35 + 255 * 0.65 * L) * k + 18);
    d[i + 1] = Math.min(255, (gg * 0.35 + 255 * 0.65 * L) * k + 18);
    d[i + 2] = Math.min(255, (b * 0.35 + 255 * 0.65 * L) * k + 28);
  }
  tg.putImageData(id, 0, 0); g.drawImage(t, 0, 0); g.restore();
  // rings
  g.lineWidth = size * 0.035; g.strokeStyle = color; g.shadowColor = color; g.shadowBlur = size * 0.08;
  g.beginPath(); g.arc(R, R, R * 0.87, 0, Math.PI * 2); g.stroke();
  g.shadowBlur = 0; g.lineWidth = size * 0.012; g.strokeStyle = 'rgba(255,255,255,0.8)';
  for (let a = 0; a < 12; a++) { const an = (a / 12) * Math.PI * 2; g.beginPath(); g.arc(R, R, R * 0.95, an, an + 0.18); g.stroke(); }
  return c;
}

// HUD dossier: full color photo, faction-tinted grade, scanlines, corner brackets
export function dossier(img, color, w = 240, h = 300) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const [r, gg, b] = hex(color);
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, `rgba(${r},${gg},${b},0.45)`); bg.addColorStop(1, 'rgba(4,10,20,0.95)');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = `rgba(${r},${gg},${b},0.25)`; g.lineWidth = 1;
  for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  drawFit(g, img, 0, h * 0.04, w, h * 0.96, 1.05);
  g.globalCompositeOperation = 'overlay'; g.fillStyle = `rgba(${r},${gg},${b},0.35)`; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  for (let y = 0; y < h; y += 3) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y, w, 1); }
  const vg = g.createLinearGradient(0, h * 0.6, 0, h); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.75)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 3; const L = 22;
  for (const [x, y, sx, sy] of [[2, 2, 1, 1], [w - 2, 2, -1, 1], [2, h - 2, 1, -1], [w - 2, h - 2, -1, -1]]) { g.beginPath(); g.moveTo(x + sx * L, y); g.lineTo(x, y); g.lineTo(x, y + sy * L); g.stroke(); }
  return c;
}

// Hologram bust: the cut-out photo rendered as a glowing, scan-lined projection in the player's color.
// Used for every commander in the HUD, the dice duel and on the map.
export function holoBust(img, color, w = 220, h = 260, { zoom = 1.0, flat = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  if (!img) return c;
  const [r, gg, b] = hex(color);
  const t = document.createElement('canvas'); t.width = w; t.height = h; const tg = t.getContext('2d');
  drawFit(tg, img, 0, h * 0.02, w, h * 0.98, zoom);
  const id = tg.getImageData(0, 0, w, h); const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const L = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const row = ((i / 4) / w) | 0; const scan = row % 3 === 0 ? 0.55 : 1;
    const k = (0.25 + 0.95 * Math.pow(L, 0.9)) * scan;
    d[i] = Math.min(255, (r * 0.55 + 200 * L) * k + 10);
    d[i + 1] = Math.min(255, (gg * 0.55 + 200 * L) * k + 10);
    d[i + 2] = Math.min(255, (b * 0.55 + 200 * L) * k + 20);
    d[i + 3] = Math.min(255, d[i + 3] * (0.62 + 0.38 * L) * (row % 3 === 0 ? 0.7 : 1));
  }
  tg.putImageData(id, 0, 0);
  if (!flat) { g.shadowColor = color; g.shadowBlur = Math.max(8, w * 0.07); }
  g.drawImage(t, 0, 0); g.shadowBlur = 0;
  g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.25; g.drawImage(t, 2, 0); g.globalAlpha = 1;
  // fade the bottom edge like a projection
  g.globalCompositeOperation = 'destination-out';
  const fade = g.createLinearGradient(0, h * 0.72, 0, h); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return c;
}
