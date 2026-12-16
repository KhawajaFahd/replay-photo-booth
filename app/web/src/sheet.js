// One renderer for both the on-screen preview and the printed 4x6 sheet (300 dpi).
import logo from './logo.png';

// Paper sizes in pixels at 300 dpi: [short side, long side].
export const SIZES = { '5.5x8': [1650, 2400], '5x7': [1500, 2100], '4x6': [1200, 1800] };

// 1 = one picture (landscape). 3 = three stacked. 6 = the same three twice, to cut down the middle.
// Each slot is [x, y, width, height, photo number]; margins survive borderless trimming.
export function layoutFor(layout, size = '5.5x8') {
  const [short, long] = SIZES[size] ?? SIZES['5.5x8'];
  if (layout === 1) {
    const w = long, h = short, m = 56, brand = 170;
    return { w, h, slots: [[m, m, w - 2 * m, h - 3 * m - brand, 0]], brands: [[m, h - m - brand, w - 2 * m, brand]] };
  }
  const w = short, h = long, cols = layout === 6 ? 2 : 1, col = w / cols, m = layout === 6 ? 44 : 56, gap = 26, brand = 160;
  const sh = Math.floor((h - 2 * m - 3 * gap - brand) / 3);
  const sw = Math.min(Math.floor(col - 2 * m), Math.round(sh * 1.9)); // wider than this cuts off heads
  const slots = [], brands = [];
  for (let c = 0; c < cols; c++) {
    const x = Math.round(c * col + (col - sw) / 2);
    for (let row = 0; row < 3; row++) slots.push([x, m + row * (sh + gap), sw, sh, row]);
    brands.push([x, h - m - brand, sw, brand]);
  }
  return { w, h, slots, brands, cut: cols === 2 ? col : null };
}

const images = new Map();
export function loadImage(src) {
  if (!images.has(src)) images.set(src, new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; }));
  return images.get(src);
}

async function tintedLogo(color) {
  const img = await loadImage(logo);
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  // Trim the transparent border so the logo can be sized by its artwork.
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 20) {
    const px = ((i - 3) / 4) % c.width, py = Math.floor((i - 3) / 4 / c.width);
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  return { c, box: [x0, y0, x1 - x0 + 1, y1 - y0 + 1] };
}

function contain(ctx, { c, box }, x, y, w, h) {
  const k = Math.min(w / box[2], h / box[3]);
  ctx.drawImage(c, ...box, x + (w - box[2] * k) / 2, y + (h - box[3] * k) / 2, box[2] * k, box[3] * k);
}

// photos[i] is the picture with number i, or null for an empty slot.
export async function drawSheet(canvas, layout, photos, footer, { size, mono } = {}) {
  const L = layoutFor(layout, size);
  const images = await Promise.all(photos.map((p) => (p ? loadImage(p) : null)));
  const burg = await tintedLogo('#4F010E');
  canvas.width = L.w; canvas.height = L.h;
  const x = canvas.getContext('2d');
  x.fillStyle = '#F6EDE3'; x.fillRect(0, 0, L.w, L.h);
  for (const [sx, sy, sw, sh, n] of L.slots) {
    const img = images[n];
    if (!img) {
      x.fillStyle = '#E9D5BD'; x.fillRect(sx, sy, sw, sh);
      x.fillStyle = '#7A1226'; x.font = `800 ${sh / 3}px Figtree`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(n + 1), sx + sw / 2, sy + sh / 2);
      continue;
    }
    const k = Math.max(sw / img.width, sh / img.height);
    x.drawImage(img, (img.width - sw / k) / 2, (img.height - sh / k) / 2, sw / k, sh / k, sx, sy, sw, sh);
  }
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const text = `${footer} · ${date}`;
  x.textBaseline = 'middle';
  for (const [bx, by, bw, bh] of L.brands) {
    // Logo and text side by side, shrunk together if the column is narrow.
    x.font = '600 36px Figtree';
    const logoW = bh * (burg.box[2] / burg.box[3]), gap = 24;
    const textW = Math.min(x.measureText(text).width, bw - logoW - gap);
    const left = bx + (bw - logoW - gap - textW) / 2;
    contain(x, burg, left, by, logoW, bh);
    x.fillStyle = '#4F010E'; x.textAlign = 'left'; x.fillText(text, left + logoW + gap, by + bh / 2, textW);
  }
  if (L.cut) {
    x.strokeStyle = '#C9B29A'; x.lineWidth = 2; x.setLineDash([14, 14]);
    x.beginPath(); x.moveTo(L.cut, 0); x.lineTo(L.cut, L.h); x.stroke(); x.setLineDash([]);
  }
  if (mono) { // black and white: drop all colour from the finished sheet
    x.globalCompositeOperation = 'saturation'; x.fillStyle = '#000'; x.fillRect(0, 0, L.w, L.h);
    x.globalCompositeOperation = 'source-over';
  }
}

export const clearImages = () => images.clear();

// Ruler sheet for the first print: shows how much the printer trims off each edge.
export function drawTestSheet(size) {
  const [short, long] = SIZES[size] ?? SIZES['5.5x8'];
  const c = document.createElement('canvas'); c.width = long; c.height = short;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, long, short);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '32px Figtree';
  [0, 30, 60, 90, 120].forEach((m, i) => {
    x.strokeStyle = ['#000', '#b3261e', '#8a4b00', '#1f5c38', '#4F010E'][i]; x.fillStyle = x.strokeStyle; x.lineWidth = 4;
    x.strokeRect(m + 2, m + 2, long - 4 - 2 * m, short - 4 - 2 * m);
    x.fillText(`${m} px`, 250 + i * 280, m + 20);
  });
  x.fillStyle = '#4F010E'; x.font = '800 90px Figtree'; x.fillText(`Replay test print ${size ?? '5.5x8'}`, long / 2, short / 2);
  return c;
}

export const toJpeg = (canvas) => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
