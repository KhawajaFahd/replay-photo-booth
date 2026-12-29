import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBooth } from '../server/core.mjs';

const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const MIN = 60_000;
function make() {
  const clock = { t: 1_000_000 };
  const booth = createBooth({ platform: 'darwin', dataDir: mkdtempSync(join(tmpdir(), 'booth-')), now: () => clock.t, printDelayMs: 5, captureTimeoutMs: 5 });
  return { booth, clock };
}
async function shoot(booth, code, layout = 1) {
  const s = booth.enter(code);
  booth.update(s.id, { layout });
  for (let i = 0; i < (layout === 6 ? 3 : layout); i++) await booth.capture(s.id, i, jpg);
  return s.id;
}
const reason = (r) => (e) => e.reason === r;

test('a code lasts one week and ends when its prints are used', () => {
  const { booth, clock } = make();
  const a = booth.newCode({ prints: 1 });
  clock.t += 6 * 24 * 60 * MIN;
  assert.ok(booth.enter(a.code));
  clock.t += 2 * 24 * 60 * MIN;
  assert.throws(() => booth.enter(a.code), reason('expired'));
});

test('five wrong codes lock the keypad', () => {
  const { booth } = make();
  for (let i = 0; i < 4; i++) assert.throws(() => booth.enter('x'), reason('bad'));
  assert.throws(() => booth.enter('x'), reason('locked'));
  assert.throws(() => booth.enter(booth.newCode({ prints: 1 }).code), reason('locked'));
});

test('print limit holds and a double tap prints once', async () => {
  const { booth } = make();
  const c = booth.newCode({ prints: 2 });
  const id = await shoot(booth, c.code);
  booth.print(id, 'k1', jpg); booth.print(id, 'k1', jpg);
  assert.equal(booth.view(id).printsLeft, 1);
  booth.print(id, 'k2', jpg);
  assert.throws(() => booth.print(id, 'k3', jpg), reason('used'));
});

test('three photos in all: two retakes, then no more; each can be chosen for the print', async () => {
  const { booth } = make();
  const id = await shoot(booth, booth.newCode({ prints: 1 }).code, 1);
  assert.equal(booth.view(id).retakesLeft, 2);
  assert.equal((await booth.capture(id, 0, jpg)).retakesLeft, 1);
  const v = await booth.capture(id, 0, jpg);
  assert.equal(v.retakesLeft, 0);
  assert.equal(v.photos.length, 3);
  assert.deepEqual(v.photos.map((p) => p.chosen), [false, false, true]); // newest is chosen
  await assert.rejects(booth.capture(id, 0, jpg), reason('no retakes left'));
  const picked = booth.choose(id, v.photos[0].id);
  assert.equal(picked.slots[0].url, v.photos[0].url);
  assert.deepEqual(picked.photos.map((p) => p.chosen), [true, false, false]);
});

test('3 photos: each photo can be retaken once, two in all; old one can come back; retake all', async () => {
  const { booth } = make();
  const id = await shoot(booth, booth.newCode({ prints: 1 }).code, 3);
  const v = await booth.capture(id, 0, jpg);
  assert.equal(v.retakesLeft, 1);
  assert.ok(v.slots[0].retaken && v.slots[0].oldUrl);
  await assert.rejects(booth.capture(id, 0, jpg), reason('no retakes left')); // photo 1 already retaken
  assert.equal((await booth.capture(id, 1, jpg)).retakesLeft, 0);
  await assert.rejects(booth.capture(id, 2, jpg), reason('no retakes left'));
  const back = booth.useOld(id, 0);
  assert.equal(back.slots[0].url, v.slots[0].oldUrl);
  assert.throws(() => booth.retakeAll(id), reason('no retakes left'));
  const id2 = await shoot(booth, booth.newCode({ prints: 1 }).code, 6);
  const all = booth.retakeAll(id2);
  assert.ok(all.slots.every((x) => x === null));
  assert.equal(all.retakesLeft, 0);
});

test('only this session can be chosen from, and new photos give fresh retakes', async () => {
  const { booth } = make();
  const a = await shoot(booth, booth.newCode({ prints: 2 }).code, 1);
  const b = await shoot(booth, booth.newCode({ prints: 1 }).code, 1);
  const other = booth.view(b).photos[0].id;
  assert.throws(() => booth.choose(a, other), reason('no such photo'));
  await booth.capture(a, 0, jpg); await booth.capture(a, 0, jpg);
  assert.equal(booth.view(a).photos.length, 3);
  const fresh = booth.newPhotos(a);
  assert.equal(fresh.photos.length, 0);
  assert.equal(fresh.retakesLeft, 2);
});

test('failed print blocks the booth; cancel returns the print', async () => {
  const { booth } = make();
  const c = booth.newCode({ prints: 1 });
  const id = await shoot(booth, c.code);
  booth.simulate({ printer: 'nopaper' });
  booth.print(id, 'k1', jpg);
  assert.equal(booth.health().printer, 'blocked');
  assert.throws(() => booth.enter(booth.newCode({ prints: 1 }).code), reason('printer'));
  booth.cancelJob(booth.adminState().problemJobs[0].id);
  assert.equal(booth.health().printer, 'ok');
  assert.equal(booth.view(id).printsLeft, 1);
});

test('help menu cancels stuck prints without a PIN; a print still going is left alone', async () => {
  const { booth, clock } = make();
  const id = await shoot(booth, booth.newCode({ prints: 1 }).code);
  booth.simulate({ printer: 'nopaper' });
  booth.print(id, 'k1', jpg);
  assert.equal(booth.health().printer, 'blocked');
  booth.simulate({ printer: 'ok' });
  assert.deepEqual(await booth.cancelStuckPrints(), { cancelled: 1, fromQueue: 0 });
  assert.equal(booth.health().printer, 'ok');
  assert.equal(booth.view(id).printsLeft, 1); // the guest gets the print back
  assert.equal((await booth.cancelStuckPrints()).cancelled, 0);
  clock.t += 10 * MIN; // nothing else to cancel later either
  assert.equal((await booth.cancelStuckPrints()).cancelled, 0);
});

test('help menu prints a stuck print again without using another print', async () => {
  const { booth } = make();
  const id = await shoot(booth, booth.newCode({ prints: 1 }).code);
  booth.simulate({ printer: 'offline' });
  booth.print(id, 'k1', jpg);
  assert.equal(booth.health().printer, 'blocked');
  booth.simulate({ printer: 'ok' });
  assert.equal((await booth.reprintStuck()).reprinted, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(booth.health().printer, 'ok');
  assert.equal(booth.view(id).printsLeft, 0); // the same print, not a new one
  assert.equal((await booth.reprintStuck()).reprinted, 0);
});

test('camera hang times out without using anything, then resumes', async () => {
  const { booth } = make();
  const c = booth.newCode({ prints: 1 });
  const s = booth.enter(c.code);
  booth.update(s.id, { layout: 3 });
  await booth.capture(s.id, 0, jpg);
  booth.simulate({ camera: 'hang' });
  await assert.rejects(booth.capture(s.id, 1, jpg), reason('timeout'));
  booth.simulate({ camera: 'ok' });
  assert.equal(booth.enter(c.code).resume, 'ready');
  assert.throws(() => booth.update(s.id, { layout: 6 }), reason('layout is locked'));
});

test('cancelled code stops an open session; add print reopens an expired one', () => {
  const { booth, clock } = make();
  const c = booth.newCode({ prints: 1 });
  const s = booth.enter(c.code);
  booth.cancelCode(c.id);
  assert.throws(() => booth.view(s.id), reason('cancelled'));
  const d = booth.newCode({ prints: 1 });
  clock.t += 8 * 24 * 60 * MIN;
  booth.addPrint(d.id);
  assert.ok(booth.enter(d.code));
});

test('listed codes last one week from when they are made', () => {
  const { booth, clock } = make();
  booth.newBatch({ count: 100, prints: 1 });
  const { unsold, codes } = booth.adminState();
  assert.equal(unsold.length, 100);
  assert.equal(codes.length, 0);
  assert.equal(new Set(unsold.map((c) => c.code)).size, 100);
  clock.t += 6 * 24 * 60 * MIN;
  assert.ok(booth.enter(unsold[9].code));
  assert.equal(booth.adminState().unsold.length, 99);
  booth.cancelUnsold();
  assert.throws(() => booth.enter(unsold[0].code), reason('cancelled'));
  booth.newBatch({ count: 100, prints: 1 });
  const fresh = booth.adminState().unsold[0];
  clock.t += 8 * 24 * 60 * MIN;
  assert.equal(booth.adminState().unsold.length, 0);
  assert.throws(() => booth.enter(fresh.code), reason('expired'));
});

test('six photos takes three pictures; 2 and 4 are gone', async () => {
  const { booth } = make();
  const id = await shoot(booth, booth.newCode({ prints: 1 }).code, 6);
  assert.equal(booth.view(id).slots.length, 3);
  assert.equal(booth.view(id).resume, 'arrange');
  await assert.rejects(booth.capture(id, 3, jpg), reason('bad slot'));
  const other = booth.enter(booth.newCode({ prints: 1 }).code);
  for (const layout of [2, 4]) assert.throws(() => booth.update(other.id, { layout }), reason('bad layout'));
});

test('the owner code never expires and starts a fresh visit each time', () => {
  const { booth, clock } = make();
  assert.throws(() => booth.settings({ ownerCode: '12' }));
  booth.settings({ ownerCode: '246810' });
  const first = booth.enter('246810');
  assert.equal(first.printsLeft, 10);
  clock.t += 400 * 24 * 60 * MIN;
  assert.notEqual(booth.enter('246810').id, first.id);
  booth.settings({ ownerCode: '' });
  assert.throws(() => booth.enter('246810'), reason('bad'));
});

test('every photo and print is also saved in the archive folder', async () => {
  const { readdirSync } = await import('node:fs');
  const archiveDir = mkdtempSync(join(tmpdir(), 'archive-'));
  const booth = createBooth({ platform: 'darwin', dataDir: mkdtempSync(join(tmpdir(), 'booth-')), printDelayMs: 5, captureTimeoutMs: 5, archiveDir });
  const code = booth.newCode({ prints: 1 }).code;
  const id = await shoot(booth, code, 3);
  booth.print(id, 'k1', jpg);
  const count = (kind) => readdirSync(join(archiveDir, kind)).flatMap((d) => readdirSync(join(archiveDir, kind, d))).length;
  assert.equal(count('Photos'), 3);
  assert.equal(count('Prints'), 1);
});
