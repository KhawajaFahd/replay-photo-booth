import { connect } from 'node:net';
// Real hardware: Nikon D5200 through digiCamControl, Epson through the Windows print system.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const DIGICAM_EXE = 'C:\\Program Files (x86)\\digiCamControl\\CameraControl.exe';

// digiCamControl's web server can send headers that strict clients (fetch) refuse,
// for example Content-Length twice. So read the reply from the socket ourselves.
export function looseGet(address, ms) {
  const { hostname, port, host, pathname, search } = new URL(address);
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = connect({ host: hostname.replace(/^\[|\]$/g, ''), port: Number(port || 80) }, () =>
      socket.write(`GET ${pathname}${search} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
    const fail = (e) => { clearTimeout(timer); socket.destroy(); reject(e); };
    const timer = setTimeout(() => fail(new Error('timed out')), ms);
    const finish = (atEnd) => {
      const all = Buffer.concat(chunks);
      const split = all.indexOf('\r\n\r\n');
      if (split < 0) return atEnd && fail(new Error('no reply'));
      const head = all.subarray(0, split).toString('latin1');
      const lengths = [...head.matchAll(/^content-length:\s*(\d+)/gim)].map((m) => Number(m[1]));
      const length = lengths.length ? Math.max(...lengths) : null;
      let body = all.subarray(split + 4);
      if (!atEnd && (length === null || body.length < length)) return;
      if (length !== null) body = body.subarray(0, length);
      clearTimeout(timer); socket.destroy();
      resolve({ ok: /^HTTP\/\S+ 2\d\d/.test(head), text: async () => body.toString('utf8'), arrayBuffer: async () => body });
    };
    socket.on('data', (d) => { chunks.push(d); finish(false); });
    socket.on('end', () => finish(true));
    socket.on('error', fail);
  });
}

export function digicam({ url = () => 'http://localhost:5513', exe = () => DIGICAM_EXE, dir, timeoutMs = 10_000, fileWaitMs = 8000, settleMs = 500, liveOffMs = 2000, retryMs = 2000, resumeMs = 2000 }) {
  // Windows refuses to delete a file digiCamControl still has open. That must never fail a
  // shot or stop the booth: leftovers are cleared on a later shot or the next start.
  const discard = (path) => { try { rmSync(path, { recursive: true, force: true }); } catch { /* still open */ } };
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) discard(join(dir, f));
  let shown = false, askedAt = 0, busy = false, restarting = null, lastFrame = null, stale = null;

  const get = (path, ms = 3000) => looseGet(url() + path, ms);
  // encodeURIComponent, not URLSearchParams: folder names contain spaces.
  const call = async (params, ms) => (await (await get('/?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'), ms)).text()).trim();
  const cmd = (name) => get(`/?CMD=${name}`).then((r) => r.arrayBuffer()).catch(() => {});

  // Written to booth.log only when it changes, not on every 5 second check.
  let lastProblem = '';
  function report(problem) {
    if (problem && problem !== lastProblem) console.error(problem);
    lastProblem = problem;
  }
  async function connected() {
    try {
      const r = await call({ slc: 'list', param1: 'cameras' });
      report(r !== '' && r !== 'OK' ? '' : `digiCamControl reports no camera (${r || 'empty reply'})`);
    } catch (e) { report(`Cannot talk to digiCamControl: ${e.message}`); }
    return !lastProblem;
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
    if (!shown) {
      // Live view is off (just after a photo): send nothing rather than an old picture.
      if (Date.now() - askedAt <= 2000) return null;
      askedAt = Date.now(); shown = true;
      await cmd('LiveViewWnd_Show'); await sleep(settleMs); await cmd('All_Minimize');
    }
    try {
      const r = await get('/liveview.jpg', 1500);
      const b = Buffer.from(await r.arrayBuffer());
      if (r.ok && b[0] === 0xff && b[1] === 0xd8) {
        if (stale?.equals(b)) return null; // still the picture from before the photo
        stale = null; lastFrame = b;
        return b;
      }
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
      // The camera needs a moment to leave live view before it will fire.
      stale = lastFrame;
      await stopPreview(); await sleep(Math.max(settleMs, liveOffMs));
      const name = randomUUID();
      let answer;
      for (let attempt = 0; ; attempt++) {
        try { answer = await call({ slc: 'capturenoaf', param1: join(dir, name), param2: '' }, timeoutMs); }
        catch (e) { console.error('Camera did not answer the capture:', e.message); await restart(); return null; }
        if (answer === 'OK') break;
        console.error('digiCamControl:', answer);
        if (attempt) return null;
        await sleep(retryMs); // refused (still busy): wait and try once more
      }
      const file = await waitForFile(name);
      if (!file) { console.error('No photo file arrived. Camera software said OK.'); await restart(); return null; }
      const jpeg = readFileSync(file);
      for (const f of readdirSync(dir)) discard(join(dir, f));
      return jpeg;
    } finally { busy = false; askedAt = Date.now() + resumeMs; } // give the camera time before live view starts again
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
  // Removes the booth's own jobs (named booth-...) from the Windows queue: the ones named, and any stuck in an error.
  clear: (printer, names) => {
    if (process.platform !== 'win32' || !printer) return Promise.resolve('');
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
    const list = names.length ? names.map(q).join(',') : "''";
    return ps(['-Command', `$n = @(${list}); Get-PrintJob -PrinterName ${q(printer)} | Where-Object { $_.DocumentName -like 'booth-*' -and ($n -contains $_.DocumentName -or "$($_.JobStatus)" -match 'Error|Retained|Paused|Blocked|Deleting|Offline') } | ForEach-Object { Remove-PrintJob -InputObject $_ -ErrorAction SilentlyContinue; $_.DocumentName }`], 30_000);
  },
  list: async () => (process.platform !== 'win32' ? [] : (await ps(['-Command', 'Get-Printer | Select-Object -ExpandProperty Name'], 20_000)).split(/\r?\n/).filter(Boolean)),
  print: (image, printer, jobName, size) => {
    const [w, h] = { '4x6': [400, 600], '5x7': [500, 700] }[size] ?? [550, 800]; // hundredths of an inch
    return ps(['-File', psScript, '-Image', image, '-Printer', printer, '-JobName', jobName, '-PaperWidth', String(w), '-PaperHeight', String(h)], 220_000);
  },
};

// Windows edge swipes (task view, widgets) can only be turned off by a Windows policy, which
// needs administrator rights. Windows asks for them when the staff button is tapped.
const EDGE_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\EdgeUI';
export const swipeLock = {
  // null = not a Windows tablet
  isOn: () => (process.platform !== 'win32' ? Promise.resolve(null) : new Promise((resolve) => {
    execFile('reg.exe', ['query', EDGE_KEY, '/v', 'AllowEdgeSwipe'], { windowsHide: true }, (err, out) => resolve(!err && /AllowEdgeSwipe\s+REG_DWORD\s+0x0\b/i.test(out)));
  })),
  set: (on) => {
    if (process.platform !== 'win32') return Promise.resolve();
    const change = `reg.exe add "${EDGE_KEY}" /v AllowEdgeSwipe /t REG_DWORD /d ${on ? 0 : 1} /f`;
    const encoded = Buffer.from(change, 'utf16le').toString('base64');
    return ps(['-Command', `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile -EncodedCommand ${encoded}'`], 120_000);
  },
};
