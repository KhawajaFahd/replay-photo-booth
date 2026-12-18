import { createServer as createTcp } from 'node:net';
import { digicam, looseGet } from '../server/drivers.mjs';
// The Nikon driver against a fake digiCamControl, and the print flow against a fake printer.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createBooth } from '../server/core.mjs';

const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const fake = { mode: 'ok', calls: [], camera: true };
const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  fake.calls.push(req.url);
  if (u.pathname === '/liveview.jpg') return res.end(jpg);
  if (u.searchParams.get('slc') === 'list') return res.end(fake.camera ? 'SERIAL123\n' : 'OK');
  if (u.searchParams.get('slc') === 'capturenoaf') {
    if (fake.mode === 'hang') return;
    if (fake.mode === 'error') return res.end('Camera is busy');
    setTimeout(() => writeFileSync(u.searchParams.get('param1') + '.JPG', jpg), 100);
  }
  res.end('OK');
});
await new Promise((ok) => server.listen(0, ok));
after(() => { server.closeAllConnections(); server.close(); });

async function make(printer = { list: async () => [], print: async () => {} }) {
  // A folder with spaces, like the real Windows data folder.
  const dataDir = mkdtempSync(join(tmpdir(), 'replay photo booth '));
  const booth = createBooth({ dataDir, platform: 'win32', printer, captureTimeoutMs: 300, cameraOptions: { url: () => `http://localhost:${server.address().port}`, settleMs: 5, liveOffMs: 0, retryMs: 0, resumeMs: 0, fileWaitMs: 1500 } });
  await booth.watchCamera();
  return booth;
}
async function ready(booth) {
  await booth.configure({ printerName: 'EPSON' });
  const s = booth.enter(booth.newCode({ prints: 2 }).code);
  booth.update(s.id, { layout: 1 });
  return s.id;
}

test('captures through digiCamControl into a folder with spaces', async () => {
  const booth = await make(); const id = await ready(booth);
  assert.ok(await booth.preview());
  const next = await booth.capture(id, 0, Buffer.alloc(0));
  assert.ok(next.slots[0].url);
  assert.ok(fake.calls.some((c) => c.includes('LiveViewWnd_Hide')));
  assert.ok(fake.calls.some((c) => c.includes('replay%20photo%20booth')));
});

test('a hung or refused capture reports a timeout and uses nothing', async () => {
  const booth = await make(); const id = await ready(booth);
  for (fake.mode of ['hang', 'error']) await assert.rejects(booth.capture(id, 0, Buffer.alloc(0)), (e) => e.reason === 'timeout');
  fake.mode = 'ok';
  assert.ok((await booth.capture(id, 0, Buffer.alloc(0))).slots[0]);
});

test('no camera or no printer blocks new starts', async () => {
  const booth = await make();
  const { code } = booth.newCode({ prints: 1 });
  assert.throws(() => booth.enter(code), (e) => e.reason === 'printer');
  await booth.configure({ printerName: 'EPSON' });
  fake.camera = false; await booth.watchCamera();
  assert.throws(() => booth.enter(code), (e) => e.reason === 'camera');
  fake.camera = true;
});

test('real printer result marks the job done or failed, and print again works', async () => {
  let fail = true;
  const sent = [];
  const booth = await make({ list: async () => ['EPSON'], print: async (file, name, job) => { sent.push(job); if (fail) throw new Error('Printer problem: PaperOut'); } });
  const id = await ready(booth);
  await booth.capture(id, 0, Buffer.alloc(0));
  booth.print(id, 'k1', jpg);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(booth.health().problem, 'Printer problem: PaperOut');
  fail = false;
  booth.printAgain(booth.adminState().problemJobs[0].id);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(booth.health().printer, 'ok');
  assert.equal(booth.health().paper, 99);
  assert.deepEqual(sent, ['booth-k1', 'booth-k1']);
});

test('reads a reply with two Content-Length headers, which fetch refuses', async () => {
  const server = createTcp((c) => c.once('data', () =>
    c.end('HTTP/1.1 200 OK\r\nContent-Length: 8\r\nContent-Length: 8\r\n\r\n6189355\n')));
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/?slc=list`;
  await assert.rejects(fetch(url));
  assert.equal((await (await looseGet(url, 2000)).text()).trim(), '6189355');
  server.close();
});

test('a temporary photo that cannot be deleted does not fail the shot', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'booth ')), 'incoming');
  const server = createTcp((c) => c.once('data', (d) => {
    const path = String(d).split(' ')[1];
    const target = new URL(path, 'http://x').searchParams.get('param1');
    if (target) { writeFileSync(`${target}.jpg`, Buffer.from([0xff, 0xd8, 1])); chmodSync(dir, 0o555); }
    c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK');
  }));
  await new Promise((ok) => server.listen(0, ok));
  const camera = digicam({ dir, url: () => `http://localhost:${server.address().port}`, settleMs: 0, liveOffMs: 0, retryMs: 0, resumeMs: 0 });
  const jpeg = await camera.capture();
  chmodSync(dir, 0o755);
  server.close();
  assert.equal(jpeg.length, 3);
});

test('a refused shutter is tried once more before giving up', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'booth ')), 'incoming');
  let calls = 0;
  const server = createTcp((c) => c.once('data', (d) => {
    const target = new URL(String(d).split(' ')[1], 'http://x').searchParams.get('param1');
    if (!target) return c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK');
    calls++;
    if (calls === 1) return c.end('HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nrefuse');
    writeFileSync(`${target}.jpg`, Buffer.from([0xff, 0xd8, 1]));
    c.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK');
  }));
  await new Promise((ok) => server.listen(0, ok));
  const camera = digicam({ dir, url: () => `http://localhost:${server.address().port}`, settleMs: 0, liveOffMs: 0, retryMs: 0, resumeMs: 0 });
  const jpeg = await camera.capture();
  server.close();
  assert.equal(calls, 2);
  assert.equal(jpeg.length, 3);
});
