// One renderer for both the on-screen preview and the printed 4x6 sheet (300 dpi).
import logo from './logo.png';

// Paper sizes in pixels at 300 dpi: [short side, long side].
export const SIZES = { '5.5x8': [1650, 2400], '5x7': [1500, 2100], '4x6': [1200, 1800] };

// 1 = one picture. 3 = three stacked. 6 = the same three twice, to cut down the middle.
// Each slot is [x, y, width, height, photo number]; margins survive borderless trimming.
export function layoutFor(layout, size = '5.5x8') {
  const [short, long] = SIZES[size] ?? SIZES['5.5x8'];
  if (layout === 1) { // upright: the picture above, the logo underneath
    const w = short, h = long, m = 56, brand = 170;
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

const MM = 300 / 25.4;

// Test sheet, upright like the paper in the tray: a ruler runs in from each edge,
// so whatever the printer cuts off can be read in millimetres.
export function drawTestSheet(size) {
  const [W, H] = SIZES[size] ?? SIZES['5.5x8'];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.strokeStyle = x.fillStyle = '#000'; x.lineWidth = 4; x.textAlign = 'center'; x.textBaseline = 'middle';
  [['TOP', W / 2, 0, 0, 1], ['BOTTOM', W / 2, H, 0, -1], ['LEFT', 0, H / 2, 1, 0], ['RIGHT', W, H / 2, -1, 0]].forEach(([name, ex, ey, ix, iy]) => {
    x.font = '32px Figtree';
    for (let mm = 0; mm <= 30; mm += 5) {
      const px = ex + ix * (mm * MM + 2), py = ey + iy * (mm * MM + 2);
      // a staircase of ticks, so their numbers do not sit on top of each other
      const off = (mm / 5 - 3) * 75;
      const tx = px + (iy ? off : 0), ty = py + (ix ? off : 0);
      x.beginPath(); x.moveTo(tx - (iy ? 30 : 0), ty - (ix ? 30 : 0)); x.lineTo(tx + (iy ? 30 : 0), ty + (ix ? 30 : 0)); x.stroke();
      x.fillText(String(mm), tx + ix * 26, ty + iy * 22);
    }
    x.font = '800 60px Figtree'; x.fillText(name, ex + ix * 50 * MM, ey + iy * 45 * MM);
  });
  x.font = '800 60px Figtree'; x.fillText(`Replay test ${size ?? '5.5x8'}`, W / 2, H / 2);
  return c;
}

// Staff alignment: shrink and nudge the finished sheet to suit how this printer takes the paper.
// x and y are millimetres on the paper as it sits in the tray (right and down are positive).
export function adjusted(canvas, { scale = 100, x = 0, y = 0 } = {}) {
  if (scale === 100 && !x && !y) return canvas;
  const W = canvas.width, H = canvas.height, k = scale / 100;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  // The printer turns a wide sheet a quarter turn clockwise, so turn the nudge with it.
  const [dx, dy] = W > H ? [y, -x] : [x, y];
  ctx.drawImage(canvas, (W - W * k) / 2 + dx * MM, (H - H * k) / 2 + dy * MM, W * k, H * k);
  return out;
}

export const toJpeg = (canvas) => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
