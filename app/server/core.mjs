// All booth rules live here. Screens only display what this returns.
import { randomInt, randomUUID, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DIGICAM_EXE, digicam, windowsPrinter, swipeLock } from './drivers.mjs';

const MIN = 60_000;
export class BoothError extends Error {
  constructor(reason, status = 400, extra = {}) { super(reason); this.reason = reason; this.status = status; this.extra = extra; }
}

export function createBooth({ dataDir, now = () => Date.now(), printDelayMs = 3000, captureTimeoutMs = 10_000,
  platform = process.platform, printer = windowsPrinter, cameraOptions = {}, archiveDir = null }) {
  const photos = join(dataDir, 'photos'), outbox = join(dataDir, 'outbox');
  mkdirSync(photos, { recursive: true }); mkdirSync(outbox, { recursive: true });
  // Every photo and print is also kept in archiveDir/Photos and /Prints, one folder per day. Never deleted by the booth.
  function keep(kind, label, jpeg) {
    if (!archiveDir) return;
    try {
      const d = new Date(now()), p2 = (n) => String(n).padStart(2, '0');
      const dir = join(archiveDir, kind, `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
      mkdirSync(dir, { recursive: true });
      const path = join(dir, `${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}_${label}.jpg`);
      writeFileSync(path, jpeg);
      console.error(`Saved ${kind.toLowerCase()}: ${path}`);
    } catch (e) { console.error(`Could not save a copy in ${kind}:`, e.message); }
  }
  const db = new DatabaseSync(join(dataDir, 'booth.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS codes(id INTEGER PRIMARY KEY, code TEXT UNIQUE, created_at INT, activate_by INT,
      prints_allowed INT, first_used_at INT, reopened_until INT, cancelled_at INT);
    CREATE TABLE IF NOT EXISTS sessions(id INTEGER PRIMARY KEY, code_id INT UNIQUE, layout INT, countdown INT DEFAULT 10,
      round INT DEFAULT 1, slot_order TEXT, retakes INT DEFAULT 0, updated_at INT);
    CREATE TABLE IF NOT EXISTS shots(id INTEGER PRIMARY KEY, session_id INT, round INT, slot INT, file TEXT, chosen INT, taken_at INT);
    CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, session_id INT, key TEXT UNIQUE, file TEXT, status TEXT, error TEXT, created_at INT);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
  `);
  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const setting = (k, d) => get('SELECT value FROM settings WHERE key=?', k)?.value ?? d;
  const setSetting = (k, v) => run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));

  // On Windows the real hardware is the default; elsewhere the simulators are.
  const real = platform === 'win32';
  const cameraMode = () => setting('camera_mode', real ? 'digicam' : 'sim');
  const printerMode = () => setting('printer_mode', real ? 'windows' : 'sim');
  const printerName = () => setting('printer_name', '');
  const sim = { camera: 'ok', printer: 'ok' };
  const nikon = digicam({ dir: join(dataDir, 'incoming'), url: () => setting('digicam_url', 'http://localhost:5513'),
    exe: () => setting('digicam_exe', DIGICAM_EXE), timeoutMs: captureTimeoutMs, ...cameraOptions });
  let nikonConnected = false;
  async function watchCamera() {
    if (cameraMode() !== 'digicam') return;
    nikonConnected = await nikon.connected();
  }

  // A print that was in flight when the app stopped needs a human to look.
  run("UPDATE jobs SET status='unknown', error='App restarted during this print' WHERE status='sent'");

  function setPin(pin) {
    if (!/^\d{6}$/.test(pin)) throw new BoothError('PIN must be 6 numbers');
    const salt = randomBytes(8).toString('hex');
    setSetting('pin', `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`);
  }
  // batch=1 marks codes made as a list in one go.
  if (!all('PRAGMA table_info(codes)').some((c) => c.name === 'batch')) db.exec('ALTER TABLE codes ADD COLUMN batch INT DEFAULT 0');

  // The 2 and 4 photo layouts are gone; a visit saved with one starts over.
  db.exec('UPDATE sessions SET layout=NULL, slot_order=NULL, round=round+1 WHERE layout IN (2,4)');

  let firstPin = null;
  if (!setting('pin')) { firstPin = String(randomInt(0, 1_000_000)).padStart(6, '0'); setPin(firstPin); }
  const checkPin = (pin) => {
    const [salt, hash] = setting('pin').split(':');
    return timingSafeEqual(scryptSync(String(pin), salt, 32), Buffer.from(hash, 'hex'));
  };

  // The owner's own code: chosen on the admin page, kept only as a hash on this tablet.
  // It never expires; each use makes an ordinary one-off code behind the scenes.
  const isOwnerCode = (code) => {
    const [salt, hash] = (setting('owner_code') ?? '').split(':');
    return !!hash && timingSafeEqual(scryptSync(String(code), salt, 32), Buffer.from(hash, 'hex'));
  };
  function setOwnerCode(code) {
    if (code === '') return setSetting('owner_code', '');
    if (!/^\d{6}$/.test(code)) throw new BoothError('The owner code must be 6 numbers', 400);
    if (get('SELECT id FROM codes WHERE code=?', code)) throw new BoothError('Choose a different number', 400);
    const salt = randomBytes(8).toString('hex');
    setSetting('owner_code', `${salt}:${scryptSync(code, salt, 32).toString('hex')}`);
  }

  const printsUsed = (codeId) => get(
    "SELECT COUNT(*) n FROM jobs j JOIN sessions s ON s.id=j.session_id WHERE s.code_id=? AND j.status!='cancelled'", codeId).n;
  const printsLeft = (c) => Math.max(0, c.prints_allowed - printsUsed(c.id));
  // A code lasts one week and ends sooner when its prints are used.
  const WEEK = 7 * 24 * 60 * MIN;
  const validUntil = (c) => Math.max(c.created_at + WEEK, c.reopened_until ?? 0);
  const codeStatus = (c) => c.cancelled_at ? 'cancelled' : printsLeft(c) === 0 ? 'used'
    : now() > validUntil(c) ? 'expired' : c.first_used_at ? 'in use' : 'waiting';

  const jobs = () => all("SELECT * FROM jobs WHERE status IN ('failed','unknown') ORDER BY id");
  const paper = () => Number(setting('paper', 100));
  function health() {
    const problem = jobs()[0]?.error ?? (paper() <= 0 ? 'Paper is finished'
      : printerMode() === 'windows' && !printerName() ? 'No printer chosen yet (staff menu)' : null);
    const down = cameraMode() === 'digicam' ? !nikonConnected : sim.camera === 'down';
    return { camera: down ? 'down' : 'ok', cameraMode: cameraMode(), printer: problem ? 'blocked' : 'ok', problem, paper: paper(), footer: setting('footer', 'Replay'), sheetSize: sheetSize(), adjust: adjust() };
  }

  let wrong = 0, lockedUntil = 0;
  function enter(input) {
    if (now() < lockedUntil) throw new BoothError('locked', 429, { wait: Math.ceil((lockedUntil - now()) / 1000) });
    let c = get('SELECT * FROM codes WHERE code=?', String(input));
    const owner = !c && isOwnerCode(input);
    if (!c && !owner) {
      if (++wrong >= 5) { wrong = 0; lockedUntil = now() + MIN; throw new BoothError('locked', 429, { wait: 60 }); }
      throw new BoothError('bad', 404);
    }
    wrong = 0;
    const st = owner ? 'waiting' : codeStatus(c);
    if (st === 'cancelled' || st === 'expired' || st === 'used') throw new BoothError(st, 403);
    const h = health();
    if (h.camera !== 'ok') throw new BoothError('camera', 503);
    if (h.printer !== 'ok') throw new BoothError('printer', 503);
    if (owner) c = get('SELECT * FROM codes WHERE id=?', newCode({ prints: 10 }).id);
    if (!c.first_used_at) run('UPDATE codes SET first_used_at=? WHERE id=?', now(), c.id);
    let s = get('SELECT * FROM sessions WHERE code_id=?', c.id);
    if (!s) s = get('SELECT * FROM sessions WHERE id=?', run('INSERT INTO sessions(code_id, updated_at) VALUES(?,?)', c.id, now()).lastInsertRowid);
    return view(s.id);
  }

  function session(id) {
    const s = get('SELECT * FROM sessions WHERE id=?', Number(id));
    if (!s) throw new BoothError('no session', 404);
    const c = get('SELECT * FROM codes WHERE id=?', s.code_id);
    if (c.cancelled_at) throw new BoothError('cancelled', 403);
    return { s, c };
  }

  // 6 prints three pictures twice, so only three are taken.
  const shots = (layout) => (layout === 6 ? 3 : layout ?? 0);
  const sheetSize = () => setting('sheet_size', '5.5x8');
  const adjust = () => JSON.parse(setting('adjust', '{"scale":100,"x":0,"y":0}'));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));

  function view(id) {
    const { s, c } = session(id);
    const rows = all('SELECT * FROM shots WHERE session_id=? AND round=? ORDER BY id', s.id, s.round);
    const slots = [];
    for (let i = 0; i < shots(s.layout); i++) {
      const mine = rows.filter((r) => r.slot === i);
      const chosen = mine.find((r) => r.chosen), old = mine.find((r) => !r.chosen);
      slots.push(chosen ? { index: i, url: `/api/photos/${chosen.file}`, retaken: mine.length > 1, oldUrl: old ? `/api/photos/${old.file}` : null } : null);
    }
    // Every picture taken in this round of this session (and nobody else's), oldest first, so the guest can choose between them.
    const photoList = rows.map((r, n) => ({ id: r.id, n: n + 1, slot: r.slot, url: `/api/photos/${r.file}`, chosen: !!r.chosen }));
    const order = s.slot_order ? JSON.parse(s.slot_order) : slots.map((_, i) => i);
    const complete = !!s.layout && slots.every(Boolean);
    const printed = get("SELECT COUNT(*) n FROM jobs WHERE session_id=? AND status!='cancelled'", s.id).n > 0;
    return {
      id: s.id, layout: s.layout, countdown: s.countdown, slots, photos: photoList, order, printsLeft: printsLeft(c),
      retakesLeft: Math.max(0, 2 - s.retakes), printed,
      resume: printed && complete ? 'printed' : complete ? 'arrange' : slots.some(Boolean) ? 'ready' : 'layout',
    };
  }

  function update(id, { layout, countdown, order }) {
    const { s } = session(id);
    if (layout !== undefined) {
      if (![1, 3, 6].includes(layout)) throw new BoothError('bad layout');
      const started = get('SELECT COUNT(*) n FROM shots WHERE session_id=? AND round=?', s.id, s.round).n > 0;
      if (started && layout !== s.layout) throw new BoothError('layout is locked');
      run('UPDATE sessions SET layout=?, slot_order=NULL WHERE id=?', layout, s.id);
    }
    if (countdown !== undefined) run('UPDATE sessions SET countdown=? WHERE id=?', Math.min(59, Math.max(8, Math.round(countdown))), s.id);
    if (order !== undefined) {
      const n = shots(session(id).s.layout);
      if (!Array.isArray(order) || order.length !== n || [...order].sort().join() !== [...Array(n).keys()].join()) throw new BoothError('bad order');
      run('UPDATE sessions SET slot_order=? WHERE id=?', JSON.stringify(order), s.id);
    }
    return view(id);
  }

  async function capture(id, slot, jpeg) {
    const { s, c } = session(id);
    if (!(slot >= 0 && slot < shots(s.layout))) throw new BoothError('bad slot');
    const before = all('SELECT * FROM shots WHERE session_id=? AND round=? AND slot=?', s.id, s.round, slot);
    // 1 photo: two retakes, any of the three can go on the print. 3 or 6 photos: each photo can be retaken once, two in all.
    if (before.length && (s.retakes >= 2 || (shots(s.layout) > 1 && before.length > 1))) throw new BoothError('no retakes left', 403);
    if (cameraMode() === 'digicam') {
      if (!nikonConnected) throw new BoothError('camera', 503);
      jpeg = await nikon.capture();
      if (!jpeg) throw new BoothError('timeout', 504);
    } else {
      if (sim.camera === 'down') throw new BoothError('camera', 503);
      if (sim.camera === 'hang') { await new Promise((r) => setTimeout(r, captureTimeoutMs)); throw new BoothError('timeout', 504); }
    }
    if (!jpeg?.length || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new BoothError('not a photo');
    const file = `${randomUUID()}.jpg`;
    writeFileSync(join(photos, file), jpeg);
    keep('Photos', `code${c.code}_photo${slot + 1}${before.length ? `_retake${s.retakes + 1}` : ''}`, jpeg);
    if (before.length) {
      run('UPDATE shots SET chosen=0 WHERE session_id=? AND round=? AND slot=?', s.id, s.round, slot);
      run('UPDATE sessions SET retakes=retakes+1 WHERE id=?', s.id);
    }
    run('INSERT INTO shots(session_id, round, slot, file, chosen, taken_at) VALUES(?,?,?,?,1,?)', s.id, s.round, slot, file, now());
    return view(id);
  }

  // The guest picks which of this session's photos goes on the print.
  function choose(id, shotId) {
    const { s } = session(id);
    const row = get('SELECT * FROM shots WHERE id=? AND session_id=? AND round=?', Number(shotId), s.id, s.round);
    if (!row) throw new BoothError('no such photo', 404);
    run('UPDATE shots SET chosen=0 WHERE session_id=? AND round=? AND slot=?', s.id, s.round, row.slot);
    run('UPDATE shots SET chosen=1 WHERE id=?', row.id);
    return view(id);
  }

  // 3 or 6 photos: swap a retaken photo back to the one before it.
  function useOld(id, slot) {
    const { s } = session(id);
    const rows = all('SELECT id, chosen FROM shots WHERE session_id=? AND round=? AND slot=?', s.id, s.round, slot);
    if (rows.length < 2) throw new BoothError('no old photo');
    for (const r of rows) run('UPDATE shots SET chosen=? WHERE id=?', r.chosen ? 0 : 1, r.id);
    return view(id);
  }

  // 3 or 6 photos: retake every photo with the same layout and timer. Uses up the session's retakes.
  function retakeAll(id) {
    const { s } = session(id);
    if (!s.layout) throw new BoothError('no layout');
    if (s.retakes >= 2) throw new BoothError('no retakes left', 403);
    run('UPDATE sessions SET round=round+1, slot_order=NULL, retakes=2 WHERE id=?', s.id);
    return view(id);
  }

  function newPhotos(id) {
    const { s } = session(id);
    run('UPDATE sessions SET round=round+1, layout=NULL, slot_order=NULL, retakes=0 WHERE id=?', s.id);
    return view(id);
  }

  const finish = (jobId, error) => {
    try {
      if (error) run("UPDATE jobs SET status='failed', error=? WHERE id=? AND status='sent'", error, jobId);
      else if (run("UPDATE jobs SET status='done' WHERE id=? AND status='sent'", jobId).changes) setSetting('paper', paper() - 1);
    } catch { /* database closed */ }
  };
  const attempts = new Map();
  function send(jobId) {
    const job = get('SELECT * FROM jobs WHERE id=?', jobId);
    if (printerMode() === 'windows') {
      run("UPDATE jobs SET status='sent', error=NULL WHERE id=?", jobId);
      // Only the latest attempt may finish the job: an old, hung attempt that gives up later is ignored.
      const attempt = (attempts.get(jobId) ?? 0) + 1; attempts.set(jobId, attempt);
      const latest = () => attempts.get(jobId) === attempt;
      printer.print(join(outbox, job.file), printerName(), `booth-${job.key}`, sheetSize()).then((report) => { console.error('Print:', report); if (latest()) finish(jobId); }, (e) => { console.error('Print failed:', e.message); if (latest()) finish(jobId, e.message); });
      return;
    }
    const fail = { offline: 'Printer is off or not on Wi-Fi', nopaper: 'Printer is out of paper' }[sim.printer] ?? (paper() <= 0 ? 'Paper is finished' : null);
    run("UPDATE jobs SET status=?, error=? WHERE id=?", fail ? 'failed' : 'sent', fail, jobId);
    if (fail) return;
    setTimeout(() => finish(job.id), printDelayMs).unref();
  }

  function print(id, key, jpeg) {
    const { s, c } = session(id);
    if (!key) throw new BoothError('missing key');
    if (get('SELECT id FROM jobs WHERE key=?', key)) return view(id); // double tap
    if (!view(id).slots.every(Boolean) || !s.layout) throw new BoothError('photos missing');
    if (printsLeft(c) === 0) throw new BoothError('used', 403);
    if (health().printer !== 'ok') throw new BoothError('printer', 503);
    if (!jpeg?.length || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new BoothError('not a photo');
    const file = `${randomUUID()}.jpg`;
    writeFileSync(join(outbox, file), jpeg);
    keep('Prints', `code${c.code}_print`, jpeg);
    const jobId = run("INSERT INTO jobs(session_id, key, file, status, created_at) VALUES(?,?,?,'reserved',?)", s.id, key, file, now()).lastInsertRowid;
    send(Number(jobId));
    return view(id);
  }

  // Admin
  const describe = (c) => ({
    id: c.id, code: c.code, status: codeStatus(c), prints: c.prints_allowed, printsUsed: printsUsed(c.id), validUntil: validUntil(c),
    jobs: all("SELECT j.id, j.status, j.error FROM jobs j JOIN sessions s ON s.id=j.session_id WHERE s.code_id=? ORDER BY j.id", c.id),
  });
  const adminState = () => ({
    ...health(), now: now(), sim, problemJobs: jobs(),
    // Unsold listed codes are shown as their own list, so they do not bury the others.
    codes: all('SELECT * FROM codes WHERE batch=0 OR first_used_at IS NOT NULL ORDER BY COALESCE(first_used_at, created_at) DESC, id DESC LIMIT 100').map(describe),
    unsold: unsold(),
    hasOwnerCode: !!setting('owner_code'),
  });
  function newCode({ prints }) {
    if (!(prints >= 1 && prints <= 10)) throw new BoothError('bad code settings');
    let code;
    do code = String(randomInt(0, 1_000_000)).padStart(6, '0'); while (get('SELECT id FROM codes WHERE code=?', code) || isOwnerCode(code));
    const id = run('INSERT INTO codes(code, created_at, activate_by, prints_allowed) VALUES(?,?,?,?)', code, now(), now() + WEEK, prints).lastInsertRowid;
    return describe(get('SELECT * FROM codes WHERE id=?', id));
  }
  function newBatch({ count, prints }) {
    if (!(Number.isInteger(count) && count >= 1 && count <= 100) || !(prints >= 1 && prints <= 10)) throw new BoothError('bad code settings');
    if (unsold().length + count > 500) throw new BoothError('Too many unused codes. Cancel the old list first.', 400);
    for (let i = 0; i < count; i++) run('UPDATE codes SET batch=1 WHERE id=?', newCode({ prints }).id);
  }
  const unsold = () => all('SELECT * FROM codes WHERE batch=1 AND first_used_at IS NULL AND cancelled_at IS NULL ORDER BY id')
    .filter((c) => now() <= validUntil(c)).map((c) => ({ code: c.code, prints: c.prints_allowed, validUntil: validUntil(c) }));
  const cancelUnsold = () => run('UPDATE codes SET cancelled_at=? WHERE batch=1 AND first_used_at IS NULL AND cancelled_at IS NULL', now());
  const addPrint = (id) => run('UPDATE codes SET prints_allowed=prints_allowed+1, reopened_until=? WHERE id=? AND cancelled_at IS NULL', now() + WEEK, id);
  const cancelCode = (id) => run('UPDATE codes SET cancelled_at=? WHERE id=?', now(), id);
  const cancelJob = (id) => run("UPDATE jobs SET status='cancelled' WHERE id=? AND status IN ('failed','unknown')", id);
  // Help menu (no PIN): cancel prints that failed or have hung for 2 minutes, and take them off the Windows queue.
  // A cancelled print goes back on the guest's code.
  const stuckJobs = () => all("SELECT id, key FROM jobs WHERE status IN ('failed','unknown') OR (status='sent' AND created_at<?)", now() - 2 * MIN);
  async function clearQueue(stuck) {
    if (printerMode() !== 'windows') return 0;
    try { return (await printer.clear?.(printerName(), stuck.map((j) => `booth-${j.key}`)) ?? '').split(/\r?\n/).filter(Boolean).length; }
    catch (e) { console.error('Could not clear the print queue:', e.message); return 0; }
  }
  async function cancelStuckPrints() {
    const stuck = stuckJobs();
    for (const j of stuck) run("UPDATE jobs SET status='cancelled' WHERE id=?", j.id);
    const fromQueue = await clearQueue(stuck);
    console.error(`Help menu: cancelled ${stuck.length} stuck print(s), removed ${fromQueue} from the Windows queue`);
    return { cancelled: stuck.length, fromQueue };
  }
  // Help menu: take the stuck print off the queue and send the same picture again. Uses no extra print.
  async function reprintStuck() {
    const stuck = stuckJobs();
    for (const j of stuck) run("UPDATE jobs SET status='failed' WHERE id=?", j.id); // a hung print cannot finish later and count twice
    await clearQueue(stuck);
    if (paper() <= 0) return { reprinted: 0, reason: 'paper' };
    for (const j of stuck) send(j.id);
    console.error(`Help menu: printing ${stuck.length} stuck print(s) again`);
    return { reprinted: stuck.length };
  }
  function printAgain(id) {
    if (get("SELECT id FROM jobs WHERE id=? AND status IN ('failed','unknown')", id)) send(id);
  }
  function settings({ paper: p, footer, pin, ownerCode }) {
    if (ownerCode !== undefined) setOwnerCode(String(ownerCode));
    if (p !== undefined) setSetting('paper', Math.max(0, Math.min(999, Math.round(p))));
    if (footer !== undefined) setSetting('footer', String(footer).slice(0, 40));
    if (pin) setPin(pin);
  }
  function simulate({ camera, printer }) {
    if (['ok', 'hang', 'down'].includes(camera)) sim.camera = camera;
    if (['ok', 'offline', 'nopaper'].includes(printer)) sim.printer = printer;
  }
  function purge(hours = 24) {
    const cutoff = now() - hours * 60 * MIN;
    for (const r of all('SELECT id, file FROM shots WHERE taken_at<?', cutoff)) {
      if (existsSync(join(photos, r.file))) unlinkSync(join(photos, r.file));
      run('DELETE FROM shots WHERE id=?', r.id);
    }
    for (const r of all("SELECT file FROM jobs WHERE created_at<? AND status IN ('done','cancelled')", cutoff))
      if (existsSync(join(outbox, r.file))) unlinkSync(join(outbox, r.file));
  }

  // Staff menu on the tablet
  const config = async () => ({
    ...adminState(), printerMode: printerMode(), printerName: printerName(), digicamExe: setting('digicam_exe', DIGICAM_EXE),
    printers: await printer.list().catch(() => []),
    swipeLock: await swipeLock.isOn(),
  });
  async function configure({ cameraMode: c, printerMode: p, printerName: n, digicamExe, sheetSize: size, adjust: a }) {
    if (a) setSetting('adjust', JSON.stringify({ scale: clamp(a.scale, 60, 110), x: clamp(a.x, -30, 30), y: clamp(a.y, -30, 30) }));
    if (['5.5x8', '5x7', '4x6'].includes(size)) setSetting('sheet_size', size);
    if (['sim', 'digicam'].includes(c)) setSetting('camera_mode', c);
    if (['sim', 'windows'].includes(p)) setSetting('printer_mode', p);
    if (n !== undefined) setSetting('printer_name', String(n));
    if (digicamExe) setSetting('digicam_exe', String(digicamExe));
    await watchCamera();
  }
  // Declining the Windows question leaves it unchanged; the menu then shows the real state.
  const lockSwipes = (on) => swipeLock.set(!!on).catch((e) => console.error('Swipe lock:', e.message));
  async function testPrint(jpeg) {
    if (!jpeg?.length || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new BoothError('not a photo');
    const file = join(outbox, `test-${randomUUID()}.jpg`);
    writeFileSync(file, jpeg);
    if (printerMode() !== 'windows') return { message: `Simulated. Saved to ${file}` };
    if (!printerName()) throw new BoothError('Choose a printer first');
    let report;
    try { report = await printer.print(file, printerName(), 'booth-test', sheetSize()); } catch (e) { throw new BoothError(e.message, 502); }
    const used = String(report ?? '').replace(/^OK\s*/, '');
    console.error('Test print:', used);
    return { message: `Test print sent. Windows used ${used || 'unknown settings'}.` };
  }
  async function preview() { return cameraMode() === 'digicam' ? nikon.preview() : null; }
  async function stopPreview() { if (cameraMode() === 'digicam') await nikon.stopPreview(); }
  async function restartCamera() {
    if (cameraMode() !== 'digicam') return; // the webcam needs no restart
    await nikon.restart(); await watchCamera();
  }
  async function startCamera() {
    if (cameraMode() === 'digicam' && !(await nikon.running())) nikon.launch();
    await watchCamera();
  }

  return { lockSwipes, newBatch, cancelUnsold, config, configure, testPrint, preview, stopPreview, restartCamera, startCamera, watchCamera, setPin, photos, firstPin, health, enter, view, update, capture, choose, useOld, retakeAll, newPhotos, print, checkPin, adminState, newCode,
    addPrint, cancelCode, cancelJob, cancelStuckPrints, reprintStuck, printAgain, settings, simulate, purge, close: () => db.close() };
}
