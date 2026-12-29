// Clicks through admin and customer flows with a fake webcam and saves screenshots.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const shots = fileURLToPath(new URL(process.env.TALL === '1' ? '../screenshots/tall' : '../screenshots', import.meta.url));
mkdirSync(shots, { recursive: true });
const server = spawn('node', [fileURLToPath(new URL('../server/index.mjs', import.meta.url))], {
  env: { ...process.env, PORT: '4699', BOOTH_DATA: mkdtempSync(join(tmpdir(), 'booth-e2e-')) },
});
const pin = await new Promise((ok) => server.stdout.on('data', (d) => { const m = /PIN.*?(\d{6})/.exec(d); if (m) ok(m[1]); }));
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errors = [];
try {
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const tall = process.env.TALL === '1';
  const kiosk = await browser.newPage({ viewport: tall ? { width: 800, height: 1280 } : { width: 1440, height: 960 } });
  for (const p of [phone, kiosk]) p.on('pageerror', (e) => errors.push(e.message));
  const snap = (p, name) => p.screenshot({ path: `${shots}/${name}.png` });
  const click = (p, name) => p.getByRole('button', { name }).first().click();

  await phone.goto('http://localhost:4699/admin');
  await phone.locator('#pin').fill(pin);
  await click(phone, 'Log in');
  const makeCode = async (prints) => {
    await click(phone, 'New code');
    for (let i = 1; i < prints; i++) await click(phone, 'More');
    await click(phone, 'Create');
    const code = await phone.locator('.made strong').innerText();
    await snap(phone, 'admin-code');
    await click(phone, 'Back');
    return code;
  };
  const code = await makeCode(2);
  await snap(phone, 'admin-home');
  await click(phone, 'Code list');
  await click(phone, 'Make 100 codes');
  await phone.locator('.codesheet li').nth(99).waitFor();
  await snap(phone, 'admin-list');
  await click(phone, 'Back');

  await kiosk.goto('http://localhost:4699/');
  await snap(kiosk, '01-welcome');
  await kiosk.locator('.welcome').click();
  // Typed numbers flash, then turn into dots.
  for (const d of code.slice(0, 3)) await kiosk.locator('.keys button', { hasText: d }).click();
  const boxes = () => kiosk.locator('.boxes b').allTextContents();
  let b = await boxes();
  assert.equal(b[2], code[2], 'newest number shows'); assert.equal(b[0], '●'); assert.equal(b[1], '●');
  await snap(kiosk, '02a-code-flash');
  await kiosk.waitForTimeout(700);
  b = await boxes();
  assert.deepEqual(b.slice(0, 3), ['●', '●', '●'], 'numbers hidden after a moment');
  await snap(kiosk, '02b-code-dots');
  for (const d of code.slice(3)) await kiosk.locator('.keys button', { hasText: d }).click();
  await kiosk.getByText('Pick your print').waitFor();
  assert.equal(await kiosk.locator('.card').count(), 3, 'three layouts offered');
  await kiosk.locator('.card').first().click(); // 1 photo
  await kiosk.waitForTimeout(500);
  await snap(kiosk, '02c-layouts');
  await click(kiosk, 'Next');
  await click(kiosk, '8 s');
  await kiosk.waitForTimeout(300);
  await snap(kiosk, '03-timer');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await snap(kiosk, '04-ready');
  await click(kiosk, 'Darker');
  await kiosk.getByText('90%').waitFor();
  await snap(kiosk, '04b-darker');
  await click(kiosk, 'Start');
  await kiosk.waitForTimeout(2500);
  await snap(kiosk, '05-countdown');
  // photo 1 -> review (2 retakes left)
  await kiosk.getByText('Happy with your photo?').waitFor({ timeout: 60_000 });
  await kiosk.getByText('2 retakes left').first().waitFor();
  await snap(kiosk, '06-review-photo1');
  // retake 1 -> timer says 1 retake left
  await click(kiosk, /^Retake/);
  await kiosk.getByText('Retake: Photo 2 of 3').waitFor();
  await kiosk.getByText('1 retake left after this one').waitFor();
  await snap(kiosk, '07-timer-retake1');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await snap(kiosk, '08-ready-retake1');
  await click(kiosk, 'Start');
  await kiosk.getByText('Happy with your photo?').waitFor({ timeout: 60_000 });
  await kiosk.locator('.strip button').nth(1).waitFor();
  await snap(kiosk, '09-review-photo2');
  // retake 2 -> timer says 0 retakes left (last photo)
  await click(kiosk, /^Retake/);
  await kiosk.getByText('last photo, no retakes after this one').waitFor();
  await snap(kiosk, '10-timer-last');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await snap(kiosk, '11-ready-last');
  await click(kiosk, 'Start');
  await kiosk.getByText("That's your last photo").waitFor({ timeout: 60_000 });
  await kiosk.locator('.strip button').nth(2).waitFor();
  if (await kiosk.getByRole('button', { name: /^Retake/ }).count()) throw new Error('retake offered with none left');
  await snap(kiosk, '12-review-last');
  // choose from this session: photo 1
  await kiosk.getByRole('button', { name: 'Use photo 1' }).click();
  await kiosk.waitForTimeout(500);
  await snap(kiosk, '13-choose-photo1');
  await click(kiosk, 'Black & white');
  await kiosk.waitForTimeout(500);
  await snap(kiosk, '14-black-white');
  await click(kiosk, /^Print$/);
  await kiosk.waitForTimeout(300);
  await snap(kiosk, '15-print-confirm');
  await kiosk.locator('.overlay').getByRole('button', { name: /^Print$/ }).click();
  await kiosk.getByText('Your print is coming out').waitFor();
  await snap(kiosk, '16-done');
  // Nobody taps Finish: back to the start page 10 seconds after the print is ready.
  await kiosk.getByText('Back to the start in').waitFor({ timeout: 60_000 });
  await snap(kiosk, '16a-ready');
  const readyAt = Date.now();
  await kiosk.locator('.welcome').waitFor({ timeout: 15_000 });
  const waited = (Date.now() - readyAt) / 1000;
  if (waited < 8 || waited > 13) throw new Error(`went back after ${waited} s, not 10`);

  // 6 photos: the swap and retake screen.
  const six = await makeCode(1);
  await kiosk.locator('.welcome').click();
  for (const d of six) await kiosk.locator('.keys button', { hasText: d }).click();
  await kiosk.locator('.card').nth(2).click();
  await click(kiosk, 'Next');
  await click(kiosk, '8 s');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await snap(kiosk, '16b-six-ready');
  await click(kiosk, 'Start');
  await kiosk.getByText('Tap a photo to retake or move it').waitFor({ timeout: 90_000 });
  await snap(kiosk, '16c-six-arrange');
  await click(kiosk, 'Photo 1');
  await kiosk.getByRole('button', { name: /^Retake \(2 left\)/ }).waitFor();
  await snap(kiosk, '16d-six-picked');
  await click(kiosk, /^Retake \(2 left\)/);
  await kiosk.getByText('Tap a photo to retake or move it').waitFor({ timeout: 60_000 });
  await click(kiosk, 'Photo 1');
  await kiosk.getByRole('button', { name: 'Retaken' }).waitFor();
  await kiosk.getByRole('button', { name: 'Use old one' }).waitFor();
  await snap(kiosk, '16e-six-retaken');
  await click(kiosk, 'Photo 2'); // swap 1 and 2
  await click(kiosk, /^Print$/);
  await kiosk.locator('.overlay').getByRole('button', { name: /^Print$/ }).click();
  await kiosk.getByText('Your print is coming out').waitFor();
  await click(kiosk, 'Finish');

  // Camera hang: retries once, then asks for staff and keeps the code usable.
  await click(phone, 'Settings');
  await click(phone, 'hang');
  await phone.waitForTimeout(500);
  await click(phone, 'Back');
  const second = await makeCode(1);
  await kiosk.locator('.welcome').click();
  for (const d of second) await kiosk.locator('.keys button', { hasText: d }).click();
  await kiosk.locator('.card').first().click();
  await click(kiosk, 'Next');
  await click(kiosk, '8 s');
  await click(kiosk, 'Next');
  await kiosk.waitForTimeout(800);
  await click(kiosk, 'Start');
  await kiosk.getByText('Camera problem').waitFor({ timeout: 45_000 });
  await snap(kiosk, '17-camera-hang');

  // Help menu: 5 taps on the top-left corner, no PIN.
  for (let i = 0; i < 5; i++) await kiosk.getByRole('button', { name: 'Booth help' }).click({ force: true });
  await kiosk.getByText('Booth help').waitFor();
  await snap(kiosk, '17b-help-menu');
  await click(kiosk, 'Print again');
  await kiosk.getByRole('status').waitFor();
  await click(kiosk, 'Cancel stuck print');
  await kiosk.getByRole('status').waitFor();
  await click(kiosk, 'Restart camera');
  await kiosk.getByText(/Camera restarted|not answering/).waitFor();
  await snap(kiosk, '17c-help-done');
  await click(kiosk, 'Close');
  if (await kiosk.getByText('Booth help').count()) throw new Error('help menu did not close');
  await click(kiosk, 'OK').catch(() => {});

  // Staff menu: hold the corner, enter the PIN, test print.
  await kiosk.reload();
  const openStaff = async () => {
    await kiosk.getByRole('button', { name: 'Staff menu' }).hover();
    await kiosk.mouse.down(); await kiosk.waitForTimeout(3300); await kiosk.mouse.up();
    for (const d of pin) await kiosk.locator('.staff .keys button', { hasText: d }).click();
    await kiosk.getByText('Quick code').waitFor();
  };
  // Five quick taps open it too (holding can fail on a touch screen).
  for (let i = 0; i < 5; i++) await kiosk.getByRole('button', { name: 'Staff menu' }).click();
  for (const d of pin) await kiosk.locator('.staff .keys button', { hasText: d }).click();
  await click(kiosk, '2 prints');
  await kiosk.getByText('valid one week').waitFor();
  await click(kiosk, 'Back to booth');
  await openStaff();
  await kiosk.locator('.staff select').nth(1).selectOption('sim');
  await snap(kiosk, '18-staff');
  await click(kiosk, 'Test print');
  await kiosk.getByText('Simulated. Saved to').waitFor();

  // Nikon mode, against a stand-in for digiCamControl that serves a real picture.
  const photo = join(mkdtempSync(join(tmpdir(), 'fake-cam-')), 'f.jpg');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=900x600', '-frames:v', '1', photo]);
  let frameNo = 0;
  const fake = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/liveview.jpg') return res.end(Buffer.concat([readFileSync(photo), Buffer.from(String(frameNo++))])); // each live picture differs, like a real camera
    if (u.searchParams.get('slc') === 'list') return res.end('SERIAL1');
    if (u.searchParams.get('slc') === 'capturenoaf') copyFileSync(photo, u.searchParams.get('param1') + '.jpg');
    res.end('OK');
  });
  await new Promise((ok) => fake.listen(5513, ok));
  try {
    await kiosk.locator('.staff select').nth(0).selectOption('digicam');
    await kiosk.getByText('Camera: Ready').waitFor();
    await click(kiosk, 'Back to booth');
    await click(phone, 'Back').catch(() => {});
    const third = await makeCode(1);
    await kiosk.locator('.welcome').click();
    for (const d of third) await kiosk.locator('.keys button', { hasText: d }).click();
    await kiosk.locator('.card').first().click();
    await click(kiosk, 'Next');
    await click(kiosk, '8 s');
    await click(kiosk, 'Next');
    await kiosk.locator('img.live').waitFor();
    await kiosk.waitForTimeout(800);
    await snap(kiosk, '19-nikon-preview');
    await click(kiosk, 'Start');
    await kiosk.getByText('Happy with your photo?').waitFor({ timeout: 30_000 });
    await snap(kiosk, '20-nikon-review');
    // 3 photos on the Nikon: the next countdown waits for live view to come back.
    await click(kiosk, /^Print$/);
    await kiosk.locator('.overlay').getByRole('button', { name: /^Print$/ }).click();
    await kiosk.getByText('Your print is coming out').waitFor();
    await click(kiosk, 'Finish');
    const fourth = await makeCode(1);
    await kiosk.locator('.welcome').click();
    for (const d of fourth) await kiosk.locator('.keys button', { hasText: d }).click();
    await kiosk.locator('.card').nth(1).click();
    await click(kiosk, 'Next');
    const wheelTop = await kiosk.locator('.wheel div.on').textContent();
    assert.ok(Number(wheelTop) >= 8, 'timer is at least 8');
    await click(kiosk, 'Less'); await click(kiosk, 'Less'); await click(kiosk, 'Less');
    assert.equal(await kiosk.locator('.wheel div.on').textContent(), '8', 'cannot go under 8 seconds');
    await snap(kiosk, '21-timer-min8');
    await click(kiosk, 'Next');
    await kiosk.locator('img.live').waitFor();
    await kiosk.waitForTimeout(800);
    await click(kiosk, 'Start');
    await kiosk.getByText('Next photo in a moment...').waitFor({ timeout: 30_000 });
    await snap(kiosk, '22-waiting-for-live');
    await kiosk.getByText('2 of 3').waitFor();
    await kiosk.getByText('Tap a photo to retake or move it').waitFor({ timeout: 90_000 });
    await snap(kiosk, '23-nikon-three');
  } finally { fake.closeAllConnections(); fake.close(); }
  console.log('PASS', { errors });
} finally {
  await browser.close();
  server.kill();
}
