import { app, BrowserWindow, Menu, session, shell, type WebContents } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

import { Storage } from './library/storage.js';
import { setupIpc, teardownTunnel } from './ipc.js';
import { isBlockedHost } from '../shared/online.js';
import { installNetGuard } from './netGuard.js';

// Before anything can open a connection: Node-side requests to the Emufii servers throw.
installNetGuard();

// Capivarii's own identity and data folder (%APPDATA%\Capivarii on Windows), set before anything reads
// userData: the Storage below reads config.json as soon as it is constructed, and the single-instance lock is keyed on it.
// This is what lets Capivarii run next to an installed Emufii without sharing settings, keys or the lock.
app.setName('Capivarii');
app.setPath('userData', path.join(app.getPath('appData'), 'Capivarii'));
// Dev builds only: a separate profile for testing next to an installed Capivarii (compiled out of releases).
if (__CAPIVARII_DEV__ && process.env.CAPIVARII_USER_DATA) {
  app.setPath('userData', process.env.CAPIVARII_USER_DATA);
  // Windows answers these two from the registry, whatever USERPROFILE says: a test must not touch the real ones.
  if (process.env.USERPROFILE) {
    app.setPath('home', process.env.USERPROFILE);
    app.setPath('documents', path.join(process.env.USERPROFILE, 'Documents'));
    app.setPath('downloads', path.join(process.env.USERPROFILE, 'Downloads'));
  }
}
// Chromium only looks for the system keyring on desktops it knows. On the others (Hyprland, Sway…) it gives up, and the
// invitation and the network token could not be kept: ask for the Secret Service by name there.
if (
  process.platform === 'linux' &&
  !app.commandLine.hasSwitch('password-store') &&
  !/gnome|kde|unity|cinnamon|xfce|pantheon|deepin|ukui/i.test(process.env.XDG_CURRENT_DESKTOP || '')
) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}
/** Dev builds only: "x,y,width,height" for the window (scripts/duo.mjs puts the apps side by side). */
const testWindow = __CAPIVARII_DEV__ ? (process.env.CAPIVARII_TEST_WINDOW || '').split(',').map(Number) : [];
if (process.platform === 'win32') app.setAppUserModelId('io.github.luccashenrique1.capivarii');

/** Size the interface is drawn for; larger windows magnify it. */
const UI_WIDTH = 1060;
const UI_HEIGHT = 640;

let mainWindow: BrowserWindow | null = null;
let installerWindow: BrowserWindow | null = null;
const storage = new Storage();

function writeCrashReport(kind: string, err: unknown) {
  try {
    const dir = path.join(app.getPath('userData'), 'crashes');
    fs.mkdirSync(dir, { recursive: true });
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `crash_${stamp}.txt`);
    const stack = err instanceof Error ? err.stack || err.message : String(err);
    const body = [
      `Capivarii Crash Report`,
      `Version: ${app.getVersion() || '0.2.0'}`,
      `Timestamp: ${now.toISOString()}`,
      `Platform: ${process.platform} ${process.arch} (${os.release()})`,
      `Type: ${kind}`,
      ``,
      stack,
    ].join('\n');
    fs.writeFileSync(file, body, 'utf8');

    // Keep at most 10 recent crash files (matching Android CrashLogger)
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('crash_') && f.endsWith('.txt'))
      .map((f) => ({ name: f, full: path.join(dir, f), mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of files.slice(10)) {
      try {
        fs.unlinkSync(old.full);
      } catch {}
    }
  } catch {}
}

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  writeCrashReport('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
  writeCrashReport('unhandledRejection', reason);
});

function getAppIconPath(): string {
  const ico = path.join(__dirname, '../../build/icon.ico');
  const png = path.join(__dirname, '../../build/icon.png');
  const assetPng = path.join(__dirname, '../renderer/assets/logo.png');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  if (fs.existsSync(png)) return png;
  return assetPng;
}

function lockDownContents(contents: WebContents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file:')) event.preventDefault();
  });
}

function createWindow() {
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: isMac ? true : false,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    backgroundColor: '#0E0F11',
    icon: getAppIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Behind a full-screen game the window still has to notice the controller's Home button and the squad.
      backgroundThrottling: false,
    },
  });

  lockDownContents(mainWindow.webContents);
  setupIpc(mainWindow, storage);

  const indexPath = path.join(__dirname, '../renderer/index.html');
  mainWindow.loadFile(indexPath);

  // Like a console on a TV, the interface grows with the window: this many points always fit in it.
  const fitInterface = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const [width, height] = mainWindow.getContentSize();
    const zoom = Math.max(1, Math.min(3, width / UI_WIDTH, height / UI_HEIGHT));
    if (Math.abs(mainWindow.webContents.getZoomFactor() - zoom) > 0.005) mainWindow.webContents.setZoomFactor(zoom);
  };
  mainWindow.on('resize', fitInterface);
  mainWindow.webContents.on('did-finish-load', fitInterface);

  mainWindow.once('ready-to-show', () => {
    if (testWindow.length === 4) {
      const [x, y, width, height] = testWindow;
      mainWindow?.setBounds({ x, y, width, height });
      mainWindow?.showInactive();
    } else mainWindow?.show();
    fitInterface();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:state-changed', { maximized: true });
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:state-changed', { maximized: false });
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:state-changed', { maximized: true });
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:state-changed', { maximized: mainWindow?.isMaximized() || false });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createInstallerWindow() {
  const isMac = process.platform === 'darwin';

  installerWindow = new BrowserWindow({
    width: 740,
    height: 520,
    resizable: false,
    maximizable: false,
    frame: isMac ? true : false,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    backgroundColor: '#0D0A16',
    icon: getAppIconPath(),
    center: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  lockDownContents(installerWindow.webContents);
  setupIpc(installerWindow, storage, () => {
    // Transition from installer to main app
    if (installerWindow && !installerWindow.isDestroyed()) {
      installerWindow.close();
      installerWindow = null;
    }
    createWindow();
  });

  const installerPath = path.join(__dirname, '../renderer/installer.html');
  installerWindow.loadFile(installerPath);

  installerWindow.once('ready-to-show', () => {
    installerWindow?.show();
  });

  installerWindow.on('closed', () => {
    installerWindow = null;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.on('second-instance', () => {
  const win = mainWindow || installerWindow;
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(() => {
  // Second line of defence for etapa 1: cancel any request from a window to the old Emufii backend.
  // (Main-process code paths are switched off in ipc.ts through EMUFII_ONLINE_ENABLED.)
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    let blocked = false;
    try {
      blocked = isBlockedHost(new URL(details.url).hostname);
    } catch {}
    if (blocked) console.warn('[capivarii] blocked request to', details.url);
    callback({ cancel: blocked });
  });
  // The default menu's accelerators (Ctrl+R, Ctrl+W...) would reload or close the frameless window.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  const isInstallerMode = process.argv.includes('--installer') || process.argv.includes('--setup');

  if (isInstallerMode) {
    createInstallerWindow();
  } else {
    createWindow();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      if (isInstallerMode) createInstallerWindow();
      else createWindow();
    }
  });
});

let tunnelClosed = false;
app.on('before-quit', (event) => {
  if (tunnelClosed) return;
  event.preventDefault();
  tunnelClosed = true;
  teardownTunnel().finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
