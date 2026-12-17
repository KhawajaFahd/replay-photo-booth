import { app, BrowserWindow, dialog, powerSaveBlocker, session } from 'electron';
import { randomInt } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';
import { startServer } from '../server/index.mjs';
import { startUpdates } from './update.mjs';

const windowed = process.argv.includes('--windowed');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-pinch');

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  // Errors go to a file that can be sent for troubleshooting.
  // Photos, prints and the log live in Documents\Replay Photo Booth so staff can find them.
  let archive = join(app.getPath('userData'), 'archive');
  try { archive = join(app.getPath('documents'), 'Replay Photo Booth'); mkdirSync(join(archive, 'Logs'), { recursive: true }); } catch { archive = join(app.getPath('userData'), 'archive'); mkdirSync(join(archive, 'Logs'), { recursive: true }); }
  const log = join(archive, 'Logs', 'booth.log');
  const write = (...a) => { try { appendFileSync(log, `${new Date().toISOString()} ${format(...a)}\n`); } catch { /* disk full */ } };
  console.error = write;
  write('Booth started', app.getVersion());

  let booth, port, adminUrl, idleFor, updates;
  try {
    ({ booth, port, adminUrl, idleFor } = await startServer({ dataDir: app.getPath('userData'), archiveDir: archive, onExit: () => app.quit(), updates: () => updates }));
  } catch (e) {
    dialog.showErrorBox('The booth could not start', e.message);
    return app.quit();
  }
  let pin = booth.firstPin;
  if (process.argv.includes('--reset-pin')) { pin = String(randomInt(0, 1_000_000)).padStart(6, '0'); booth.setPin(pin); }
  if (pin) {
    dialog.showMessageBoxSync({ title: 'Staff PIN', message: `Your staff PIN is ${pin}`,
      detail: `Write it down now. It is not shown again.\n\nPhone admin page: ${adminUrl()}\nStaff menu: hold the top-right corner for 3 seconds.` });
  }

  const origin = `http://localhost:${port}`;
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(permission === 'media' && wc.getURL().startsWith(origin)));
  const win = new BrowserWindow({ width: 1440, height: 960, kiosk: !windowed, autoHideMenuBar: true, backgroundColor: '#4F010E' });
  // Stay above the digiCamControl windows.
  if (!windowed) win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) e.preventDefault(); });
  win.webContents.on('render-process-gone', () => win.reload());
  await win.loadURL(origin);

  powerSaveBlocker.start('prevent-display-sleep');
  if (app.isPackaged && process.platform === 'win32') app.setLoginItemSettings({ openAtLogin: true });
  if (app.isPackaged && process.platform === 'win32') updates = startUpdates({ version: app.getVersion(), idleFor });
  app.on('second-instance', () => win.focus());
});
app.on('window-all-closed', () => app.quit());
