// Records the printing screen as a GIF: node test/print-gif.mjs  (TALL=1 for the upright tablet)
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const tall = process.env.TALL === '1';
const out = fileURLToPath(new URL('../screenshots', import.meta.url));
const frames = mkdtempSync(join(tmpdir(), 'print-gif-'));
mkdirSync(out, { recursive: true });
const server = spawn('node', [fileURLToPath(new URL('../server/index.mjs', import.meta.url))], {
  env: { ...process.env, PORT: process.env.GIF_PORT ?? '4698', BOOTH_DATA: mkdtempSync(join(tmpdir(), 'booth-gif-')) },
});
const pin = await new Promise((ok) => server.stdout.on('data', (d) => { const m = /PIN.*?(\d{6})/.exec(d); if (m) ok(m[1]); }));
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
try {
  const phone = await browser.newPage();
  const kiosk = await browser.newPage({ viewport: tall ? { width: 800, height: 1280 } : { width: 1440, height: 960 } });
  const click = (p, name) => p.getByRole('button', { name }).first().click();
  // EXAMPLES=a.jpg,b.jpg,c.jpg puts those pictures on the print instead of the test webcam.
  const examples = (process.env.EXAMPLES ?? '').split(',').filter(Boolean).map((f) => readFileSync(f));
  let taken = 0;
  if (examples.length) await kiosk.route('**/capture?slot=*', (r) => r.continue({ postData: examples[taken++ % examples.length] }));
  await phone.goto(`http://localhost:${process.env.GIF_PORT ?? '4698'}/admin`);
  await phone.locator('#pin').fill(pin);
  await click(phone, 'Log in');
  await click(phone, 'New code');
  await click(phone, 'Create');
  const code = await phone.locator('.made strong').innerText();

  await kiosk.goto(`http://localhost:${process.env.GIF_PORT ?? '4698'}/`);
  await kiosk.locator('.welcome').click();
  for (const d of code) await kiosk.locator('.keys button', { hasText: d }).click();
  await kiosk.locator('.card').nth(1).click(); // 3 photos
  await click(kiosk, 'Next');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await click(kiosk, 'Start');
  await kiosk.getByText('Tap a photo to retake or move it').waitFor({ timeout: 90_000 });
  await click(kiosk, /^Print$/);
  await kiosk.locator('.overlay').getByRole('button', { name: /^Print$/ }).click();
  await kiosk.locator('.printout').waitFor();
  // 2 pictures a second for the 45 seconds, then a moment of the finished screen.
  let n = 0;
  const shot = () => kiosk.screenshot({ path: join(frames, `f${String(n++).padStart(4, '0')}.png`) });
  const start = Date.now();
  while (Date.now() - start < 47_000) { await shot(); await kiosk.waitForTimeout(400); }
  for (let i = 0; i < 6; i++) await shot();
  const name = `printing${examples.length ? '-example' : ''}${tall ? '-tall' : ''}.gif`;
  // Played 8 times faster than real life so it is short to watch.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '16', '-i', join(frames, 'f%04d.png'),
    '-vf', `scale=${tall ? 480 : 900}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer`, join(out, name)]);
  console.log('GIF', join(out, name), n, 'frames');
} finally {
  await browser.close();
  server.kill();
}
