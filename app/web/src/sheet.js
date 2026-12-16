// One renderer for both the on-screen preview and the printed 4x6 sheet (300 dpi).
import logo from './logo.png';

export const LAYOUTS = {
  1: { w: 1800, h: 1200, slots: [[210, 48, 1380, 920]], brand: [210, 980, 1380, 130] },
  2: { w: 1200, h: 1800, slots: [[60, 48, 1080, 720], [60, 792, 1080, 720]], brand: [90, 1536, 1020, 174] },
  3: { w: 1800, h: 1200, slots: [[80, 48, 804, 536], [916, 48, 804, 536], [80, 616, 804, 536]], tile: [916, 616, 804, 536] },
  4: { w: 1800, h: 1200, slots: [[48, 100, 732, 488], [804, 100, 732, 488], [48, 612, 732, 488], [804, 612, 732, 488]], brand: [1560, 100, 150, 1000] },
};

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

// photos[i] is the picture shown in print position i, or null for an empty slot.
export async function drawSheet(canvas, layout, photos, footer) {
  const L = LAYOUTS[layout];
  const images = await Promise.all(photos.map((p) => (p ? loadImage(p) : null)));
  const dark = L.tile ? await tintedLogo('#F6EDE3') : null;
  const burg = await tintedLogo('#4F010E');
  canvas.width = L.w; canvas.height = L.h;
  const x = canvas.getContext('2d');
  x.fillStyle = '#F6EDE3'; x.fillRect(0, 0, L.w, L.h);
  L.slots.forEach(([sx, sy, sw, sh], i) => {
    const img = images[i];
    if (!img) {
      x.fillStyle = '#E9D5BD'; x.fillRect(sx, sy, sw, sh);
      x.fillStyle = '#7A1226'; x.font = `800 ${sh / 3}px Figtree`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(i + 1), sx + sw / 2, sy + sh / 2);
      return;
    }
    const k = Math.max(sw / img.width, sh / img.height);
    x.drawImage(img, (img.width - sw / k) / 2, (img.height - sh / k) / 2, sw / k, sh / k, sx, sy, sw, sh);
  });
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  x.fillStyle = '#4F010E'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (L.tile) {
    const [tx, ty, tw, th] = L.tile;
    x.fillStyle = '#4F010E'; x.fillRect(tx, ty, tw, th);
    contain(x, dark, tx + 120, ty + 70, tw - 240, th - 190);
    x.fillStyle = '#F6EDE3'; x.font = '600 36px Figtree'; x.fillText(`${footer} · ${date}`, tx + tw / 2, ty + th - 60);
  } else {
    const [bx, by, bw, bh] = L.brand;
    if (layout === 4) {
      contain(x, burg, bx, by, bw, 260);
      x.save(); x.translate(bx + bw / 2, by + 660); x.rotate(-Math.PI / 2); x.font = '600 44px Figtree'; x.fillText(`${footer} · ${date}`, 0, 0); x.restore();
    } else {
      // Logo and text side by side, so the logo gets the full height of the footer.
      const text = `${footer} · ${date}`;
      x.font = '600 40px Figtree';
      const logoW = bh * (burg.box[2] / burg.box[3]), left = bx + (bw - logoW - 32 - x.measureText(text).width) / 2;
      contain(x, burg, left, by, logoW, bh);
      x.textAlign = 'left'; x.fillText(text, left + logoW + 32, by + bh / 2);
    }
  }
}

export const clearImages = () => images.clear();

// Ruler sheet for the first print: shows how much the printer trims off each edge.
export function drawTestSheet() {
  const c = document.createElement('canvas'); c.width = 1800; c.height = 1200;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 1800, 1200);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '32px Figtree';
  [0, 30, 60, 90, 120].forEach((m, i) => {
    x.strokeStyle = ['#000', '#b3261e', '#8a4b00', '#1f5c38', '#4F010E'][i]; x.fillStyle = x.strokeStyle; x.lineWidth = 4;
    x.strokeRect(m + 2, m + 2, 1796 - 2 * m, 1196 - 2 * m);
    x.fillText(`${m} px`, 300 + i * 300, m + 20);
  });
  x.fillStyle = '#4F010E'; x.font = '800 90px Figtree'; x.fillText('Replay test print', 900, 600);
  return c;
}

export const toJpeg = (canvas) => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
