// Real hardware: Nikon D5200 through digiCamControl, Epson through the Windows print system.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const DIGICAM_EXE = 'C:\\Program Files (x86)\\digiCamControl\\CameraControl.exe';

export function digicam({ url = () => 'http://localhost:5513', exe = () => DIGICAM_EXE, dir, timeoutMs = 10_000, fileWaitMs = 8000, settleMs = 500 }) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  let shown = false, askedAt = 0, busy = false, restarting = null;

  const get = (path, ms = 3000) => fetch(url() + path, { signal: AbortSignal.timeout(ms) });
  // encodeURIComponent, not URLSearchParams: folder names contain spaces.
  const call = async (params, ms) => (await (await get('/?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'), ms)).text()).trim();
  const cmd = (name) => get(`/?CMD=${name}`).then((r) => r.arrayBuffer()).catch(() => {});

  async function connected() {
    try { const r = await call({ slc: 'list', param1: 'cameras' }); return r !== '' && r !== 'OK'; } catch { return false; }
  }
  const running = () => get('/session.json', 1500).then(() => true, () => false);

  function launch() {
    if (process.platform !== 'win32' || !existsSync(exe())) return false;
    spawn(exe(), [], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  // Kill and reopen digiCamControl. Cannot unfreeze the camera itself.
  function restart() {
    restarting ??= (async () => {
      shown = false;
      if (process.platform !== 'win32') return;
      await new Promise((done) => execFile('taskkill', ['/IM', 'CameraControl.exe', '/F'], () => done()));
      if (!launch()) return;
      for (let i = 0; i < 30 && !(await running()); i++) await sleep(500);
      await cmd('All_Minimize');
    })().finally(() => { restarting = null; });
    return restarting;
  }

  async function preview() {
    if (busy || restarting) return null;
    if (!shown && Date.now() - askedAt > 2000) {
      askedAt = Date.now(); shown = true;
      await cmd('LiveViewWnd_Show'); await sleep(settleMs); await cmd('All_Minimize');
    }
    try {
      const r = await get('/liveview.jpg', 1500);
      const b = Buffer.from(await r.arrayBuffer());
      if (r.ok && b[0] === 0xff && b[1] === 0xd8) return b;
    } catch { /* not ready */ }
    if (Date.now() - askedAt > 5000) shown = false;
    return null;
  }
  async function stopPreview() {
    if (!shown) return;
    shown = false; askedAt = 0;
    await cmd('LiveViewWnd_Hide');
  }

  async function waitForFile(name) {
    let last = -1;
    for (const end = Date.now() + fileWaitMs; Date.now() < end; await sleep(250)) {
      const found = readdirSync(dir).find((f) => f.toLowerCase().startsWith(name) && /\.jpe?g$/i.test(f));
      if (!found) continue;
      const size = statSync(join(dir, found)).size;
      if (size > 0 && size === last) return join(dir, found);
      last = size;
    }
    return null;
  }

  async function capture() {
    if (busy) throw new Error('busy');
    busy = true;
    try {
      await stopPreview(); await sleep(settleMs);
      const name = randomUUID();
      let answer;
      try { answer = await call({ slc: 'capturenoaf', param1: join(dir, name), param2: '' }, timeoutMs); }
      catch (e) { console.error('Camera did not answer the capture:', e.message); await restart(); return null; }
      if (answer !== 'OK') { console.error('digiCamControl:', answer); return null; }
      const file = await waitForFile(name);
      if (!file) { console.error('No photo file arrived. Camera software said OK.'); await restart(); return null; }
      const jpeg = readFileSync(file);
      rmSync(file, { force: true });
      return jpeg;
    } finally { busy = false; }
  }

  return { connected, running, launch, restart, preview, stopPreview, capture };
}

// PowerShell and .NET ship with Windows, so there is nothing extra to install.
const psScript = fileURLToPath(new URL('./print.ps1', import.meta.url)).replace('app.asar', 'app.asar.unpacked');
const ps = (args, timeout) => new Promise((resolve, reject) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { timeout, windowsHide: true },
    (err, stdout) => (err ? reject(new Error(stdout.trim().split('\n').pop() || 'Printing failed')) : resolve(stdout.trim())));
});

export const windowsPrinter = {
  list: async () => (process.platform !== 'win32' ? [] : (await ps(['-Command', 'Get-Printer | Select-Object -ExpandProperty Name'], 20_000)).split(/\r?\n/).filter(Boolean)),
  print: (image, printer, jobName) => ps(['-File', psScript, '-Image', image, '-Printer', printer, '-JobName', jobName], 220_000),
};
