import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { basename, extname, join, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { BoothError, createBooth } from './core.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

async function body(req, limit = 15_000_000) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new BoothError('too large', 413); chunks.push(c); }
  return Buffer.concat(chunks);
}
const json = async (req) => { const b = await body(req, 10_000); return b.length ? JSON.parse(b) : {}; };
const reply = (res, status, data, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(data ?? {})); };
const file = (res, path) => { res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); createReadStream(path).pipe(res); };

export async function startServer({ port = Number(process.env.PORT ?? 4600), dataDir = process.env.BOOTH_DATA ?? join(root, 'data'), archiveDir, onExit, updates } = {}) {
const booth = createBooth({ dataDir, archiveDir });
const tokens = new Set();
let pinFails = 0, pinLock = 0;
let lastUsed = Date.now(); // last tap that reached the booth; updates wait for a quiet spell
const lan = () => Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
const adminUrl = () => `http://${lan() ?? 'localhost'}:${port}/admin`;
function requirePin(pin) {
  if (Date.now() < pinLock) throw new BoothError('Too many tries. Wait 5 minutes.', 429);
  if (!booth.checkPin(pin)) {
    if (++pinFails >= 5) { pinFails = 0; pinLock = Date.now() + 300_000; }
    throw new BoothError('Wrong PIN', 401);
  }
  pinFails = 0;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://booth');
    const p = url.pathname, post = req.method === 'POST';

    // Customer side: only the tablet itself may use it.
    if (p.startsWith('/api/kiosk/') || p.startsWith('/api/photos/')) {
      if (!isLocal(req)) return reply(res, 403, { reason: 'tablet only' });
      if (p.startsWith('/api/photos/')) {
        const path = join(booth.photos, basename(p));
        return existsSync(path) ? file(res, path) : reply(res, 404);
      }
      // Blocks other websites open in the same browser from posting to the booth.
      if (post && req.headers['x-booth'] !== '1') return reply(res, 403);
      if (post) lastUsed = Date.now();
      if (p === '/api/kiosk/health') return reply(res, 200, booth.health());
      if (p === '/api/kiosk/preview.jpg') {
        const frame = await booth.preview();
        if (!frame) return reply(res, 503);
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
        return res.end(frame);
      }
      if (p === '/api/kiosk/preview-stop' && post) { await booth.stopPreview(); return reply(res, 200); }
      // Help menu: anyone at the booth, no PIN. Only these two actions.
      if (post && p === '/api/kiosk/help/cancel-print') return reply(res, 200, await booth.cancelStuckPrints());
      if (post && p === '/api/kiosk/help/print-again') return reply(res, 200, await booth.reprintStuck());
      if (post && p === '/api/kiosk/help/restart-camera') {
        console.error('Help menu: restart camera');
        await booth.restartCamera();
        return reply(res, 200, { camera: booth.health().camera });
      }
      const staff = post && p.match(/^\/api\/kiosk\/staff\/([\w-]+)$/)?.[1];
      if (staff) {
        requirePin(req.headers['x-pin']);
        if (staff === 'test-print') return reply(res, 200, await booth.testPrint(await body(req)));
        const b = await json(req);
        if (staff === 'code') return reply(res, 200, booth.newCode(b));
        if (staff === 'config') await booth.configure(b);
        else if (staff === 'settings') booth.settings(b);
        else if (staff === 'restart-camera') await booth.restartCamera();
        else if (staff === 'job') b.action === 'cancel' ? booth.cancelJob(b.id) : booth.printAgain(b.id);
        else if (staff === 'swipe-lock') await booth.lockSwipes(b.on);
        else if (staff === 'update') updates?.()?.run();
        else if (staff === 'exit') { reply(res, 200); return onExit?.(); }
        else if (staff !== 'state') return reply(res, 404);
        return reply(res, 200, { ...(await booth.config()), update: updates?.()?.info(), adminUrl: adminUrl(), qr: await QRCode.toDataURL(adminUrl(), { margin: 1 }) });
      }
      if (p === '/api/kiosk/enter' && post) return reply(res, 200, booth.enter((await json(req)).code));
      const m = p.match(/^\/api\/kiosk\/session\/(\d+)(?:\/(\w+))?$/);
      if (m) {
        const [, id, action] = m;
        if (!post) return reply(res, 200, booth.view(id));
        if (!action) return reply(res, 200, booth.update(id, await json(req)));
        if (action === 'capture') return reply(res, 200, await booth.capture(id, Number(url.searchParams.get('slot')), await body(req)));
        if (action === 'useOld') return reply(res, 200, booth.useOld(id, (await json(req)).slot));
        if (action === 'retakeAll') return reply(res, 200, booth.retakeAll(id));
        if (action === 'choose') return reply(res, 200, booth.choose(id, (await json(req)).shot));
        if (action === 'newPhotos') return reply(res, 200, booth.newPhotos(id));
        if (action === 'print') return reply(res, 200, booth.print(id, url.searchParams.get('key'), await body(req)));
      }
      return reply(res, 404);
    }

    if (p.startsWith('/api/admin/')) {
      if (post && req.headers['x-booth'] !== '1') return reply(res, 403);
      if (p === '/api/admin/login' && post) {
        requirePin((await json(req)).pin);
        const t = randomBytes(24).toString('hex'); tokens.add(t);
        return reply(res, 200, {}, { 'set-cookie': `booth=${t}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=2592000` });
      }
      const token = /booth=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
      if (!tokens.has(token)) return reply(res, 401, { reason: 'login' });
      if (p === '/api/admin/state') return reply(res, 200, booth.adminState());
      if (!post) return reply(res, 404);
      let m;
      if (p === '/api/admin/logout') tokens.delete(token);
      else if (p === '/api/admin/batch') booth.newBatch(await json(req));
      else if (p === '/api/admin/batch/cancel') booth.cancelUnsold();
      else if (p === '/api/admin/codes') return reply(res, 200, booth.newCode(await json(req)));
      else if ((m = p.match(/^\/api\/admin\/codes\/(\d+)\/(add-print|cancel)$/))) m[2] === 'cancel' ? booth.cancelCode(+m[1]) : booth.addPrint(+m[1]);
      else if ((m = p.match(/^\/api\/admin\/jobs\/(\d+)\/(again|cancel)$/))) m[2] === 'cancel' ? booth.cancelJob(+m[1]) : booth.printAgain(+m[1]);
      else if (p === '/api/admin/settings') booth.settings(await json(req));
      else if (p === '/api/admin/sim') booth.simulate(await json(req));
      else return reply(res, 404);
      return reply(res, 200, booth.adminState());
    }

    let path = join(root, 'dist', normalize(p));
    if (!existsSync(path) || !statSync(path).isFile()) path = join(root, 'dist', 'index.html');
    file(res, path);
  } catch (e) {
    if (e instanceof BoothError) return reply(res, e.status, { reason: e.reason, ...e.extra });
    console.error(e);
    reply(res, 500, { reason: 'error' });
  }
});

await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, ok); });
booth.purge();
await booth.startCamera();
setInterval(() => booth.purge(), 3_600_000).unref();
setInterval(() => booth.watchCamera(), 5000).unref();
return { booth, server, port, adminUrl, idleFor: () => Date.now() - lastUsed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { booth, port, adminUrl } = await startServer();
  console.log(`\nBooth screen (this computer):  http://localhost:${port}`);
  console.log(`Admin (phone, same Wi-Fi):     ${adminUrl()}`);
  if (booth.firstPin) console.log(`Staff PIN (shown only once):   ${booth.firstPin}`);
}
