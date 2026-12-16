// Self-update from the GitHub releases. A new version downloads in the background and is
// installed only when nobody has used the booth for a while, or from the staff menu.
import updater from 'electron-updater';

const CHECK_EVERY = 10 * 60_000, QUIET_BEFORE_INSTALL = 5 * 60_000;

export function startUpdates({ version, idleFor }) {
  const { autoUpdater } = updater;
  let status = 'Up to date', ready = false, lastError = '';
  autoUpdater.logger = null;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (i) => { status = `Downloading version ${i.version}...`; console.error(status); });
  autoUpdater.on('update-not-available', () => { status = 'Up to date'; lastError = ''; });
  autoUpdater.on('update-downloaded', (i) => { ready = true; status = `Version ${i.version} is ready to install`; console.error(status); });
  autoUpdater.on('error', (e) => {
    const message = String(e?.message ?? e).split('\n')[0];
    status = 'Could not check for updates (is the tablet online?)';
    if (message !== lastError) console.error('Update:', message);
    lastError = message;
  });

  const check = () => { if (!ready) autoUpdater.checkForUpdates().catch(() => {}); };
  const install = () => autoUpdater.quitAndInstall(true, true); // silent, then reopen
  setTimeout(check, 15_000);
  setInterval(check, CHECK_EVERY);
  setInterval(() => { if (ready && idleFor() > QUIET_BEFORE_INSTALL) install(); }, 30_000);

  return {
    info: () => ({ version, status, ready }),
    // Staff button: install now if it is downloaded, otherwise look for one.
    run: () => { if (ready) setTimeout(install, 500); else check(); },
  };
}
