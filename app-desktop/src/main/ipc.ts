import { ipcMain, dialog, BrowserWindow, app, shell, nativeImage, net } from 'electron';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { Storage, cleanSteam, ensureSpecialRomDirectory, getSpecialRomDirectory } from './library/storage.js';
import { scanDirectory, scanFile, detectConsole, RomItem } from './library/scanner.js';
import { LibraryIndex } from './library/libraryIndex.js';
import { addPaths } from './library/addPaths.js';
import { PlayersService, type PlayersDb } from './players/service.js';
import playersDb from './players/players-db.json' with { type: 'json' };
import { CoordinatorClient } from './network/coordinator.js';
import { WireGuardManager } from './network/wireguard.js';
import { EmulatorManager } from './emulators/manager.js';
import { EmulatorDownloader } from './emulators/downloader.js';
import { EMUFII_ONLINE_ENABLED, OnlineDisabledError } from '../shared/online.js';
import { mainText } from './i18n.js';
import { besideAppImage, checkDigest, linuxKind, openAfterExit, pickLinuxAsset, putInPlace } from './linuxUpdate.js';
import { OnlineService } from './online/service.js';
import { SquadService } from './squad/service.js';
import { gameWindow, notifyInvite } from './squad/window.js';
import type { HostRequest, JoinRequest, OnlineMode } from '../shared/onlineTypes.js';

let onlineService: OnlineService | null = null;
let squadService: SquadService | null = null;

function parseSemver(v: string): number[] {
  const clean = (v || '').replace(/^v/i, '').split('-')[0];
  return clean.split('.').map((n) => parseInt(n, 10) || 0);
}

function isNewerSemver(current: string, latest: string): boolean {
  const c = parseSemver(current);
  const l = parseSemver(latest);
  for (let i = 0; i < Math.max(c.length, l.length); i++) {
    const cv = c[i] || 0;
    const lv = l[i] || 0;
    if (lv > cv) return true;
    if (lv < cv) return false;
  }
  return false;
}

// A release carries both the setup and the portable .exe: each copy of the app must update to its own kind.
// Nothing suitable returns null, and the update then opens the release page.
function pickWindowsAsset(assets: any[], portable: boolean, arch: string): any {
  const kind = portable ? 'portable' : 'setup';
  return (
    assets.find((a) => {
      const name = typeof a?.name === 'string' ? a.name.toLowerCase() : '';
      return name.includes(`-${kind}-`) && name.endsWith(`-${arch}.exe`);
    }) || null
  );
}

const RELEASES_REPO = 'LuccasHenrique1/Capivarii';
const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases`;
const UPDATE_EXTENSIONS = ['.exe', '.appimage', '.deb', '.dmg'];

const wireguard = new WireGuardManager();

export function teardownTunnel(): Promise<void> {
  // Capivarii online: close the presence server and any Eden room this app started.
  const left = squadService?.stop();
  // The Emufii WireGuard tunnel is never brought up, so there is nothing else to tear down.
  return Promise.resolve(left).then(() => {
    onlineService?.stop();
    return EMUFII_ONLINE_ENABLED ? wireguard.down() : undefined;
  });
}

type PendingUpdate = { downloadUrl: string; assetName: string | null; releaseUrl: string; digest?: unknown };
let pendingUpdate: PendingUpdate | null = null;

export function setupIpc(
  mainWindow: BrowserWindow,
  storage: Storage,
  onLaunchInstalledApp?: () => void
) {
  function safeHandle(channel: string, handler: (event: any, ...args: any[]) => any) {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, handler);
  }

  // Online handlers (Emufii coordinator + WireGuard). With EMUFII_ONLINE_ENABLED = false they are still registered,
  // so the renderer gets a clear OnlineDisabledError instead of "no handler", but they never touch the network.
  function onlineHandle(channel: string, handler: (event: any, ...args: any[]) => any) {
    safeHandle(channel, EMUFII_ONLINE_ENABLED ? handler : () => Promise.reject(new OnlineDisabledError()));
  }
  const lang = () => storage.getConfig().settings.language;

  const initialConfig = storage.getConfig();
  CoordinatorClient.identityKey = initialConfig.profile.ownerKey || null;
  const coordinator = new CoordinatorClient(initialConfig.settings.coordinatorUrl);

  const send = (channel: string, payload?: unknown) => {
    // Upstream called send() here, recursing until the stack overflowed on the first event.
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  };

  // --- Window controls ---
  safeHandle('window:minimize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    win?.minimize();
  });
  safeHandle('window:maximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    if (!win) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });
  safeHandle('window:close', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    win?.close();
  });
  safeHandle('window:isMaximized', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    return win?.isMaximized() ?? false;
  });
  safeHandle('app:openExternal', async (_, url: string) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      await shell.openExternal(url);
    }
  });

  // --- Installer Actions ---
  safeHandle('installer:launchInstalledApp', () => {
    if (onLaunchInstalledApp) {
      onLaunchInstalledApp();
    }
  });

  // --- Storage & Config ---
  // Secrets (WireGuard private key, profile owner key) never leave the main process.
  const publicProfile = (profile: any) => {
    const { ownerKey, ...rest } = profile;
    return rest;
  };
  const publicConfig = (cfg: ReturnType<typeof storage.getConfig>) => ({
    ...cfg,
    profile: publicProfile(cfg.profile),
    wgKeys: { publicKey: cfg.wgKeys.publicKey },
  });

  safeHandle('config:get', () => publicConfig(storage.getConfig()));
  safeHandle('config:updateProfile', (_, partial) => {
    const { ownerKey, id, steam, ...safe } = partial || {};
    return publicProfile(storage.updateProfile(safe));
  });
  safeHandle('config:updateSettings', (_, partial) => {
    if (partial?.coordinatorUrl && !/^https?:\/\/[^\s/]+/i.test(partial.coordinatorUrl)) {
      delete partial.coordinatorUrl;
    }
    const updated = storage.updateSettings(partial);
    if (partial.coordinatorUrl) {
      coordinator.setBaseUrl(partial.coordinatorUrl);
    }
    return updated;
  });
  safeHandle('config:addFriend', (_, code, nickname) => storage.addFriend(code, nickname));
  safeHandle('config:removeFriend', (_, code) => storage.removeFriend(code));
  safeHandle('config:noteFriendMetadata', (_, names, avatars, hashes) =>
    storage.noteFriendMetadata(names, avatars, hashes)
  );
  safeHandle('config:renameRom', (_, id, title) => storage.renameRom(id, title));
  safeHandle('config:toggleHideRom', (_, id) => storage.toggleHideRom(id));
  safeHandle('config:restoreHiddenRoms', () => storage.restoreHiddenRoms());
  safeHandle('config:resetProfile', () => {
    const resetCfg = storage.resetProfile();
    CoordinatorClient.identityKey = resetCfg.profile.ownerKey || null;
    return publicConfig(resetCfg);
  });
  safeHandle('config:setConsoleVisible', (_, consoleName, visible) =>
    storage.setConsoleVisible(consoleName, visible)
  );

  // --- File Dialogs ---
  safeHandle('dialog:selectDirectory', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory'],
      title: mainText(lang(), 'selectRomFolder'),
    });
    return res.canceled ? null : res.filePaths[0];
  });

  safeHandle('dialog:selectRomFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [
        {
          name: mainText(lang(), 'gameRoms'),
          extensions: [
            'gba', 'agb', '3ds', 'cci', 'cxi', 'cia', '3dsx',
            'nds', 'dsi', 'ids', 'srl',
            'nsp', 'xci',
            'iso', 'cso', 'pbp', 'chd',
            'gcm', 'rvz', 'wia', 'wbfs', 'zip', '7z'
          ],
        },
        { name: mainText(lang(), 'allFiles'), extensions: ['*'] },
      ],
      title: mainText(lang(), 'selectRomFile'),
    });
    return res.canceled ? null : res.filePaths[0];
  });

  safeHandle('dialog:selectRomFiles', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: mainText(lang(), 'gameRoms'),
          extensions: [
            'gba', 'agb', '3ds', 'cci', 'cxi', 'cia', '3dsx',
            'nds', 'dsi', 'ids', 'srl',
            'nsp', 'xci',
            'iso', 'cso', 'pbp', 'chd',
            'gcm', 'rvz', 'wia', 'wbfs', 'zip', '7z'
          ],
        },
        { name: mainText(lang(), 'allFiles'), extensions: ['*'] },
      ],
      title: mainText(lang(), 'selectRomFiles'),
    });
    return res.canceled ? [] : res.filePaths;
  });

  safeHandle('dialog:selectExecutable', async (e, emulatorName: string) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      title: mainText(lang(), 'selectExecutable', { name: emulatorName }),
    });
    return res.canceled ? null : res.filePaths[0];
  });

  safeHandle('dialog:selectAvatar', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: mainText(lang(), 'images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      title: mainText(lang(), 'selectAvatar'),
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const file = res.filePaths[0];
    try {
      const img = nativeImage.createFromPath(file);
      if (!img.isEmpty()) {
        const size = img.getSize();
        const side = Math.min(size.width, size.height);
        const cropped = img.crop({
          x: Math.floor((size.width - side) / 2),
          y: Math.floor((size.height - side) / 2),
          width: side,
          height: side,
        });
        const resized = cropped.resize({ width: 256, height: 256, quality: 'better' });
        const jpegBuf = resized.toJPEG(85);
        return `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
      }
    } catch {}
    const data = fs.readFileSync(file);
    const mime = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    return `data:${mime};base64,${data.toString('base64')}`;
  });

  // --- Library Scanning & Metadata ---
  const libraryIndex = new LibraryIndex(app.getPath('userData'));

  // Player labels. The library the window shows is kept here so new data can label it again.
  let libraryItems: RomItem[] = [];
  const players = new PlayersService(
    path.join(app.getPath('userData'), 'players'),
    playersDb as unknown as PlayersDb,
    (url, init) => net.fetch(url, init),
    () => void sendLabels()
  );
  const sendLabels = async () => {
    libraryItems = await players.apply(libraryItems);
    send('players:update', Object.fromEntries(libraryItems.map((i) => [i.filePath, i.players])));
  };
  let scannedPaths = new Set<string>();
  safeHandle('library:scan', async () => {
    const cfg = storage.getConfig().settings;
    const dirs = cfg.romDirectories || [];
    const files = cfg.romFiles || [];
    const items: RomItem[] = [];
    const seenPaths = new Set<string>();

    for (const dir of dirs) {
      const scanned = await scanDirectory(dir);
      for (const item of scanned) {
        if (!seenPaths.has(item.filePath)) {
          seenPaths.add(item.filePath);
          items.push(item);
        }
      }
    }

    for (const file of files) {
      if (!seenPaths.has(file)) {
        const item = await scanFile(file);
        if (item) {
          seenPaths.add(file);
          items.push(item);
        }
      }
    }

    scannedPaths = new Set(items.map((i) => i.filePath));
    libraryItems = await players.apply(libraryIndex.apply(items));
    squadService?.libraryChanged();
    return libraryItems;
  });

  // Cover art for the 3D cases: the stage needs pixels it can read, and most cover hosts send no CORS
  // headers, so the main process fetches the image and hands back a data URL. Only image files from the
  // known cover hosts or the local disk.
  const ARTWORK_HOSTS = new Set(['art.gametdb.com', 'raw.githubusercontent.com', 'thumbnails.libretro.com', 'api.nlib.cc']);
  const artworkCache = new Map<string, Promise<string | null>>();
  const loadArtwork = async (url: unknown): Promise<string | null> => {
    if (typeof url !== 'string' || url.length > 2048) return null;
    let cached = artworkCache.get(url);
    if (cached) return cached;
    cached = (async () => {
      try {
        const parsed = new URL(url);
        let bytes: Buffer;
        let type: string;
        if (parsed.protocol === 'file:') {
          const file = fileURLToPath(parsed);
          const ext = path.extname(file).toLowerCase();
          const types: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
          if (!types[ext]) return null;
          const stat = await fs.promises.stat(file);
          if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return null;
          bytes = await fs.promises.readFile(file);
          type = types[ext];
        } else if (parsed.protocol === 'https:' && ARTWORK_HOSTS.has(parsed.hostname)) {
          const res = await net.fetch(url);
          if (!res.ok) return null;
          type = (res.headers.get('content-type') || '').split(';')[0].trim();
          if (!/^image\/(png|jpeg|webp)$/.test(type)) return null;
          bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length > 8 * 1024 * 1024) return null;
        } else {
          return null;
        }
        return `data:${type};base64,${bytes.toString('base64')}`;
      } catch {
        return null;
      }
    })();
    artworkCache.set(url, cached);
    // A miss (offline, host down) is not remembered: the next request tries again.
    void cached.then((r) => r ?? artworkCache.delete(url));
    if (artworkCache.size > 300) artworkCache.delete(artworkCache.keys().next().value as string);
    return cached;
  };
  safeHandle('library:artworkData', (_, url: unknown) => loadArtwork(url));

  // Covers the user manages from the Information sheet. The window only names a game of the last scan; the image
  // itself is picked in a dialog of the main process.
  const knownRom = (romPath: unknown): romPath is string => typeof romPath === 'string' && scannedPaths.has(romPath);
  const romNow = async (romPath: string): Promise<RomItem | null> => {
    const item = await scanFile(romPath);
    return item ? (await players.apply(libraryIndex.apply([item])))[0] : null;
  };

  safeHandle('library:pickCover', async (e, romPath: unknown) => {
    if (!knownRom(romPath)) return { ok: false, code: 'unknown-game' };
    const win = BrowserWindow.fromWebContents(e.sender) || mainWindow;
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: mainText(lang(), 'images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      title: mainText(lang(), 'selectCover'),
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, code: 'canceled' };
    const saved = libraryIndex.setCover(romPath, res.filePaths[0]);
    return saved.ok ? { ok: true, rom: await romNow(romPath) } : saved;
  });

  safeHandle('library:removeCover', async (_, romPath: unknown) => {
    if (!knownRom(romPath)) return { ok: false, code: 'unknown-game' };
    libraryIndex.removeCover(romPath);
    return { ok: true, rom: await romNow(romPath) };
  });

  /** Forgets the automatic cover (extracted icon included) and asks its sources again. */
  safeHandle('library:refreshCover', async (_, romPath: unknown) => {
    if (!knownRom(romPath)) return { ok: false, code: 'unknown-game' };
    const before = await scanFile(romPath);
    const iconsDir = path.join(app.getPath('userData'), 'icons') + path.sep;
    for (const url of [before?.artworkUrl, before?.fallbackArtworkUrl]) {
      if (!url?.startsWith('file:')) continue;
      const file = path.normalize(fileURLToPath(url));
      if (file.startsWith(iconsDir)) await fs.promises.rm(file, { force: true });
    }
    libraryIndex.markRefreshed(romPath);
    const rom = await romNow(romPath);
    const found = !!rom && !!((await loadArtwork(rom.artworkUrl)) || (await loadArtwork(rom.fallbackArtworkUrl)));
    return { ok: true, rom, found };
  });

  safeHandle('players:correct', async (_, romPath: unknown, correction: unknown, share: unknown) => {
    const rom = libraryItems.find((i) => i.filePath === romPath);
    if (!rom) return { ok: false, code: 'unknown-game' };
    const saved = players.correct(rom, correction);
    if (correction !== null && !saved) return { ok: false, code: 'bad-correction' };
    await sendLabels();
    return { ok: true, sent: !!saved && share === true && (await squad().shareLabel(rom, saved)) };
  });

  safeHandle('library:addDirectory', async (_, dir: string) => {
    storage.addRomDirectory(dir);
    return true;
  });

  safeHandle('library:removeDirectory', async (_, dir: string) => {
    storage.removeRomDirectory(dir);
    return true;
  });

  safeHandle('library:getSpecialRomDirectory', () => {
    const specialRomDir = ensureSpecialRomDirectory();
    return {
      path: specialRomDir,
      exists: fs.existsSync(specialRomDir),
    };
  });

  safeHandle('library:openPath', async (_, targetPath?: string) => {
    const p = targetPath || ensureSpecialRomDirectory();
    // shell.openPath would happily execute a file, so only folders are allowed.
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
      await shell.openPath(p);
      return true;
    }
    return false;
  });

  safeHandle('library:importRomFiles', async (_, filePaths: string[], targetDir?: string) => {
    if (!filePaths || !Array.isArray(filePaths) || filePaths.length === 0) {
      return { success: false, count: 0, error: 'No files provided' };
    }

    const specialDir = ensureSpecialRomDirectory();
    const destDir = (targetDir && fs.existsSync(targetDir)) ? targetDir : specialDir;
    fs.mkdirSync(destDir, { recursive: true });

    const importedFiles: string[] = [];

    for (const src of filePaths) {
      if (!fs.existsSync(src)) continue;
      const fileName = path.basename(src);
      const consoleType = detectConsole(src);

      // Check if console-specific subfolder exists inside destDir
      let finalDestDir = destDir;
      if (consoleType) {
        const consoleSubDir = path.join(destDir, consoleType);
        if (fs.existsSync(consoleSubDir)) {
          finalDestDir = consoleSubDir;
        }
      }

      const destFile = path.join(finalDestDir, fileName);
      try {
        if (path.resolve(src) !== path.resolve(destFile)) {
          await fs.promises.copyFile(src, destFile);
        }
        importedFiles.push(destFile);
      } catch (err) {
        console.error(`Failed to copy ROM ${src} to ${destFile}:`, err);
      }
    }

    // Ensure destDir is in romDirectories
    storage.addRomDirectory(destDir);

    return {
      success: true,
      count: importedFiles.length,
      destination: destDir,
      importedFiles,
    };
  });

  safeHandle('library:addPaths', async (_, paths: string[]) => {
    if (!Array.isArray(paths)) return [];
    return addPaths(paths.slice(0, 200), {
      addRomDirectory: (dir) => storage.addRomDirectory(dir),
      addRomFile: (file) => storage.addRomFile(file),
      romDirectories: () => storage.getConfig().settings.romDirectories || [],
      specialRomDir: () => ensureSpecialRomDirectory(),
      progress: (p) => send('library:addProgress', p),
    });
  });

  safeHandle('library:addFile', async (_, filePath: string) => {
    storage.addRomFile(filePath);
    return await scanFile(filePath);
  });

  safeHandle('library:removeFile', async (_, filePath: string) => {
    storage.removeRomFile(filePath);
    return true;
  });

  // Compatibility and metadata lists came from the Emufii coordinator: off in etapa 1.
  safeHandle('library:fetchCompat', async () => {
    if (!EMUFII_ONLINE_ENABLED) return null;
    try {
      const url = `${coordinator.getBaseUrl()}/compat`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Fallback
    }
    return null;
  });

  safeHandle('library:fetchMeta', async () => {
    if (!EMUFII_ONLINE_ENABLED) return null;
    try {
      const url = `${coordinator.getBaseUrl()}/meta`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Fallback
    }
    return null;
  });

  // --- Coordinator Client ---
  onlineHandle('coordinator:checkHealth', () => coordinator.checkHealth());
  onlineHandle('coordinator:createSession', (_, params) => coordinator.createSession(params));
  onlineHandle('coordinator:patchSession', (_, code, ip, port, token) =>
    coordinator.patchSession(code, ip, port, token)
  );
  onlineHandle('coordinator:setHostReady', (_, code, ready, token) =>
    coordinator.setHostReady(code, ready, token)
  );
  onlineHandle('coordinator:getSession', (_, code) => coordinator.getSession(code));
  onlineHandle('coordinator:listRelays', () => coordinator.listRelays());
  onlineHandle('coordinator:listSessions', () => coordinator.listSessions());
  onlineHandle('coordinator:heartbeat', (_, code, id, name, rttMs) =>
    coordinator.heartbeat(code, id, name, rttMs)
  );
  onlineHandle('coordinator:leaveSession', (_, code, id, token) =>
    coordinator.leaveSession(code, id, token)
  );
  onlineHandle('coordinator:deleteSession', (_, code, token) => coordinator.deleteSession(code, token));
  onlineHandle('coordinator:announcePresence', (_, id, name, inSession) =>
    coordinator.announcePresence(id, name, inSession)
  );
  onlineHandle('coordinator:announceLastGame', (_, id, title, titleId) => {
    const profileName = storage.getConfig().profile?.name || null;
    return coordinator.announceLastGame(id, title, titleId, profileName);
  });
  onlineHandle('coordinator:friendStatuses', (_, codes) => coordinator.friendStatuses(codes));
  onlineHandle('coordinator:claimAddress', (_, code, pubKey, name, profileId) =>
    coordinator.claimAddress(code, pubKey, name, profileId)
  );
  onlineHandle('coordinator:uploadAvatar', (_, id, key, imageBase64) => {
    const effectiveKey = key && key.length >= 32 ? key : storage.getConfig().profile.ownerKey || key;
    return coordinator.uploadAvatar(id, effectiveKey, imageBase64);
  });
  onlineHandle('coordinator:deleteAvatar', (_, id, key) => {
    const effectiveKey = key && key.length >= 32 ? key : storage.getConfig().profile.ownerKey || key;
    return coordinator.deleteAvatar(id, effectiveKey);
  });
  onlineHandle('coordinator:fetchAvatar', (_, id: string) => coordinator.fetchAvatar(id));
  onlineHandle('coordinator:fetchMemberAvatar', (_, code: string, handle: string) =>
    coordinator.fetchMemberAvatar(code, handle)
  );
  onlineHandle('coordinator:sendFriendRequest', (_, targetCode: string, fromCode: string, fromName: string) =>
    coordinator.sendFriendRequest(targetCode, fromCode, fromName)
  );
  onlineHandle('coordinator:fetchFriendInbox', (_, myCode: string) =>
    coordinator.fetchFriendInbox(myCode)
  );
  onlineHandle('coordinator:answerFriendRequest', (_, myCode: string, fromCode: string, accept: boolean, myName?: string) =>
    coordinator.answerFriendRequest(myCode, fromCode, accept, myName || storage.getConfig().profile?.name || 'Jogador')
  );
  onlineHandle('coordinator:sendSessionInvite', (_, fromCode: string, toCode: string, sessionCode: string, fromName: string) =>
    coordinator.sendSessionInvite(fromCode, toCode, sessionCode, fromName)
  );
  onlineHandle('coordinator:dismissSessionInvite', (_, myCode: string, fromCode: string, sessionCode: string) =>
    coordinator.dismissSessionInvite(myCode, fromCode, sessionCode)
  );
  onlineHandle('coordinator:clearFriendRequestInbox', (_, myCode: string) =>
    coordinator.clearFriendRequestInbox(myCode)
  );
  onlineHandle('coordinator:pingHost', (_, host: string) =>
    coordinator.pingHost(host)
  );
  onlineHandle('coordinator:measureRelays', () =>
    coordinator.measureRelays()
  );
  onlineHandle('coordinator:reportJoinFailure', (_, reason, consoleType, code) =>
    coordinator.reportJoinFailure(reason, consoleType, code)
  );
  onlineHandle('coordinator:reportEvent', (_, params) =>
    coordinator.reportEvent(params)
  );

  // --- Crash Logs ---
  safeHandle('crashLogs:list', () => {
    try {
      const dir = path.join(app.getPath('userData'), 'crashes');
      if (!fs.existsSync(dir)) return [];
      return fs
        .readdirSync(dir)
        .filter((f) => f.startsWith('crash_') && f.endsWith('.txt'))
        .map((f) => {
          const full = path.join(dir, f);
          const stat = fs.statSync(full);
          const content = fs.readFileSync(full, 'utf8');
          return {
            name: f,
            path: full,
            mtime: stat.mtimeMs,
            size: stat.size,
            content,
          };
        })
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, 10);
    } catch {
      return [];
    }
  });
  safeHandle('crashLogs:clear', () => {
    try {
      const dir = path.join(app.getPath('userData'), 'crashes');
      if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
          if (f.startsWith('crash_') && f.endsWith('.txt')) {
            try {
              fs.unlinkSync(path.join(dir, f));
            } catch {}
          }
        }
      }
      return true;
    } catch {
      return false;
    }
  });
  safeHandle('crashLogs:openFolder', async () => {
    try {
      const dir = path.join(app.getPath('userData'), 'crashes');
      fs.mkdirSync(dir, { recursive: true });
      await shell.openPath(dir);
      return true;
    } catch {
      return false;
    }
  });

  // --- WireGuard ---
  onlineHandle('wireguard:up', (_, info, dns) => {
    const appData = app.getPath('userData');
    const privateKey = storage.getConfig().wgKeys.privateKey;
    return wireguard.up(info, privateKey, appData, dns);
  });
  onlineHandle('wireguard:down', () => wireguard.down());
  onlineHandle('wireguard:status', () => wireguard.getStatus());

  // --- Capivarii online (Tailscale) ---
  // One service for the main window only (the installer window reuses this IPC setup and needs none of it).
  if (!onLaunchInstalledApp && !onlineService) {
    onlineService = new OnlineService(storage, (channel, payload) => send(channel, payload));
    squadService = new SquadService({
      online: onlineService,
      storage,
      library: () => libraryItems,
      receiveLabel: (game, correction, by) => {
        if (players.receive(game, correction, by)) void sendLabels();
      },
      send,
      window: gameWindow(mainWindow),
      notify: (leader) => notifyInvite(mainWindow, mainText(lang(), 'squadCalled', { name: leader })),
    });
    void onlineService.start();
  }
  const squad = () => {
    if (!squadService) throw new Error('The squad is not available in this window');
    return squadService;
  };
  safeHandle('squad:getState', () => squad().view());
  safeHandle('squad:home', () => gameWindow(mainWindow).front());
  safeHandle('steam:accounts', () => squad().steamAccounts());
  // An account of this PC, a SteamID64 or the address of a profile that has one. null unlinks.
  safeHandle('steam:link', (_, raw: unknown) => {
    const text = raw && typeof raw === 'object' ? (raw as any).id : raw;
    const id = typeof text === 'string' ? text.trim().match(/^(?:https?:\/\/steamcommunity\.com\/profiles\/)?(\d{17})\/?$/)?.[1] : null;
    const steam = cleanSteam(raw === null ? null : { id, name: (raw as any)?.name });
    if (raw !== null && !steam) return { ok: false };
    storage.updateProfile({ steam });
    squadService?.libraryChanged();
    return { ok: true, steam };
  });
  safeHandle('squad:act', (_, action: unknown) => squad().act(action));
  const online = () => {
    if (!onlineService) throw new Error('Online is not available in this window');
    return onlineService;
  };
  const isMode = (m: unknown): m is OnlineMode => m === 'rede' || m === 'sala';
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const strOrNull = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : null);
  safeHandle('online:getState', () => online().view());
  safeHandle('online:refresh', () => online().refreshStatus());
  safeHandle('online:installTailscale', () => online().install());
  safeHandle('online:login', () => online().login());
  safeHandle('online:networks', () => online().networks());
  safeHandle('online:switchNetwork', (_, id: unknown) => online().switchNetwork(str(id, 40)));
  safeHandle('online:joinOtherNetwork', () => online().joinOtherNetwork());
  safeHandle('online:goBack', () => online().goBack());
  safeHandle('online:openLoginAgain', () => online().openLoginAgain());
  safeHandle('online:openTailscaleApp', () => online().startTailscale());
  safeHandle('online:dismissFirewallNotice', () => online().dismissFirewallNotice());
  safeHandle('online:host', (_, req: any) => {
    if (!req || !isMode(req.mode)) return { ok: false, code: 'bad-request' };
    const clean: HostRequest = {
      romPath: str(req.romPath, 1024),
      console: str(req.console, 16),
      title: str(req.title, 120),
      titleId: strOrNull(req.titleId, 32),
      discId: strOrNull(req.discId, 32),
      ps2ElfCrc: strOrNull(req.ps2ElfCrc, 16),
      mode: req.mode,
    };
    return online().host(clean);
  });
  safeHandle('online:join', (_, req: any) => {
    if (!req) return { ok: false, code: 'bad-request' };
    const clean: JoinRequest = {
      friendId: str(req.friendId, 128),
      romPath: str(req.romPath, 1024),
      console: str(req.console, 16),
      title: str(req.title, 120),
      titleId: strOrNull(req.titleId, 32),
      discId: strOrNull(req.discId, 32),
      ps2ElfCrc: strOrNull(req.ps2ElfCrc, 16),
    };
    return online().join(clean);
  });
  safeHandle('online:leave', () => online().leave());
  safeHandle('online:testRoom', () => online().testRoom());
  safeHandle('online:saveCredential', (_, raw: unknown) => online().saveCredential(str(raw, 300)));
  safeHandle('online:clearCredential', () => online().clearCredential());
  safeHandle('online:createInvite', (_, name: unknown, kind: unknown) => online().createInvite(str(name, 32), kind === 'member' ? 'member' : 'guest'));
  safeHandle('online:cancelInvite', (_, id: unknown) => online().cancelInvite(str(id, 32)));
  safeHandle('online:useInvite', (_, code: unknown) => online().useInvite(str(code, 8000)));
  safeHandle('online:dropInvite', () => online().dropInvite());
  safeHandle('online:openInvite', () => online().openInvite());
  safeHandle('online:leaveNetwork', () => online().leaveNetwork());
  safeHandle('online:refreshTeam', () => online().refreshTeam(true));
  mainWindow.on('focus', () => onlineService?.windowFocused());
  safeHandle('online:openAdmin', (_, page: unknown) => {
    const pages: Record<string, string> = {
      users: 'https://login.tailscale.com/admin/users',
      machines: 'https://login.tailscale.com/admin/machines',
      keys: 'https://login.tailscale.com/admin/settings/keys',
      download: 'https://tailscale.com/download/windows',
    };
    const url = pages[String(page)];
    if (url) void shell.openExternal(url);
  });

  // --- Emulators ---
  EmulatorManager.setOnGameStart(() => {
    gameWindow(mainWindow).startShortcut();
    send('emulators:game-started');
  });
  EmulatorManager.setOnGameExit(() => {
    send('emulators:game-closed');
    onlineService?.onGameExit();
    squadService?.gameClosed();
    gameWindow(mainWindow).stopShortcut();
  });

  safeHandle('emulators:killActiveGame', () => {
    EmulatorManager.killActiveGame();
  });
  safeHandle('emulators:detectAll', () => {
    const custom = storage.getConfig().settings.customEmulatorPaths;
    return EmulatorManager.detectAll(custom);
  });
  safeHandle('emulators:download', async (_, consoleType: string) => {
    return EmulatorDownloader.downloadEmulator(consoleType, (percent, status) => {
      send('emulators:download-progress', { consoleType, percent, status });
    });
  });
  safeHandle('emulators:downloadAll', async () => {
    return EmulatorDownloader.downloadAll((consoleType, percent, status) => {
      send('emulators:download-progress', { consoleType, percent, status });
    });
  });
  safeHandle('emulators:isDownloaded', (_, consoleType: string) => {
    return EmulatorDownloader.isDownloaded(consoleType);
  });
  safeHandle('emulators:launchGame', async (_, consoleType, options) => {
    // Opening a game of one's own leaves the squad's.
    if (EmulatorManager.active) squadService?.gameClosed();
    const cfg = storage.getConfig();
    const custom = cfg.settings.customEmulatorPaths[consoleType];
    const appRes = app.isPackaged
      ? path.join(process.resourcesPath)
      : path.join(__dirname, '..', '..', 'src', 'renderer', 'assets');

    if (EMUFII_ONLINE_ENABLED && cfg.settings.shareLastGame !== false && cfg.profile?.id && options?.romPath) {
      const fallbackName = path.basename(options.romPath, path.extname(options.romPath));
      const gameTitle = options.romTitle || options.displayName || fallbackName;
      if (gameTitle) {
        coordinator
          .announceLastGame(cfg.profile.id, gameTitle, options.titleId || null, cfg.profile.name)
          .catch(() => {});
      }
    }

    const result = await EmulatorManager.launchGame(consoleType, {
      ...options,
      customExecutable: custom,
      appResourceDir: appRes,
    });
    if (result.success) {
      if (typeof options?.romPath === 'string') storage.recordPlayed(options.romPath);
      const fallbackTitle = options?.romPath ? path.basename(String(options.romPath), path.extname(String(options.romPath))) : '';
      onlineService?.setActivity('playing', {
        title: String(options?.romTitle || fallbackTitle).slice(0, 120),
        console: String(consoleType).slice(0, 16),
        titleId: typeof options?.titleId === 'string' ? options.titleId.slice(0, 32) : null,
      });
    }
    return result;
  });

  // --- Application Updates ---
  safeHandle('app:checkForUpdates', async () => {
    const currentVersion = app.getVersion() || '0.2.0';
    let releaseData: any = null;
    pendingUpdate = null;

    try {
      const res = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
        headers: { 'User-Agent': 'Capivarii-Desktop' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = await res.json();
        if (json && json.tag_name) releaseData = json;
      }
    } catch {}

    if (!releaseData) {
      return {
        ok: true,
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        releaseUrl: RELEASES_PAGE,
        downloadUrl: RELEASES_PAGE,
        assetName: null,
        notes: mainText(lang(), 'upToDate'),
      };
    }

    const rawTag: string = releaseData.tag_name || currentVersion;
    const latestVersion = rawTag.replace(/^v/i, '').replace(/-desktop.*$/i, '');
    const updateAvailable = isNewerSemver(currentVersion, latestVersion);
    const assets: any[] = Array.isArray(releaseData.assets) ? releaseData.assets : [];
    const platform = process.platform;

    let matchedAsset = null;
    if (platform === 'win32') {
      matchedAsset = pickWindowsAsset(assets, !!process.env.PORTABLE_EXECUTABLE_FILE, process.arch);
    } else if (platform === 'linux') {
      matchedAsset = pickLinuxAsset(assets, linuxKind(), process.arch);
    } else if (platform === 'darwin') {
      matchedAsset = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.dmg'));
    }

    const releaseUrl = releaseData.html_url || RELEASES_PAGE;
    const downloadUrl = matchedAsset?.browser_download_url || releaseUrl;
    const assetName = matchedAsset?.name ? path.basename(matchedAsset.name) : null;
    if (updateAvailable) pendingUpdate = { downloadUrl, assetName, releaseUrl, digest: matchedAsset?.digest };

    return {
      ok: true,
      currentVersion,
      latestVersion,
      updateAvailable,
      releaseUrl,
      downloadUrl,
      assetName,
      notes: releaseData.body || mainText(lang(), 'updateNotes'),
    };
  });

  // The renderer only triggers the update; what gets downloaded comes from the last GitHub check.
  safeHandle('app:performUpdate', async () => {
    const info = pendingUpdate;
    if (!info) {
      await shell.openExternal(RELEASES_PAGE);
      return { success: true, openedBrowser: true };
    }
    const url = info.downloadUrl;
    const assetName = info.assetName;
    const trustedHost = (() => {
      try {
        return new URL(url).hostname === 'github.com';
      } catch {
        return false;
      }
    })();

    if (!assetName || !trustedHost || !UPDATE_EXTENSIONS.some((ext) => assetName.toLowerCase().endsWith(ext))) {
      await shell.openExternal(info.releaseUrl);
      return { success: true, openedBrowser: true };
    }

    try {
      const downloadsDir = app.getPath('downloads');
      const beside = process.platform === 'linux' && assetName.endsWith('.AppImage') ? besideAppImage() : null;
      const destPath = beside || path.join(downloadsDir, assetName);

      send('app:update-progress', { percent: 5, status: mainText(lang(), 'updConnecting', { name: assetName }) });

      const response = await fetch(url, {
        headers: { 'User-Agent': 'Capivarii-Desktop' },
        redirect: 'follow',
      });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`);
      }

      const totalBytes = Number(response.headers.get('content-length')) || 0;
      let receivedBytes = 0;
      const fileStream = fs.createWriteStream(destPath);

      for await (const chunk of response.body as any) {
        if (!fileStream.write(chunk)) await new Promise<void>((r) => fileStream.once('drain', () => r()));
        receivedBytes += chunk.length;
        const mbDone = (receivedBytes / 1024 / 1024).toFixed(1);
        if (totalBytes > 0) {
          const mbTotal = (totalBytes / 1024 / 1024).toFixed(1);
          const percent = Math.min(96, Math.round((receivedBytes / totalBytes) * 90) + 5);
          send('app:update-progress', {
            percent,
            status: mainText(lang(), 'updDownloadingOf', { done: mbDone, total: mbTotal }),
          });
        } else {
          send('app:update-progress', {
            percent: 55,
            status: mainText(lang(), 'updDownloading', { done: mbDone }),
          });
        }
      }

      await new Promise<void>((resolve, reject) => {
        fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });

      if (process.platform === 'linux') {
        try {
          await checkDigest(destPath, info.digest);
        } catch (err) {
          fs.rmSync(destPath, { force: true });
          throw err;
        }
        if (beside) {
          const current = process.env.APPIMAGE!;
          putInPlace(beside, current);
          // Never close the app under a game: the new version is there the next time it opens.
          const restart = !EmulatorManager.active;
          send('app:update-progress', { percent: 100, status: mainText(lang(), restart ? 'updRestart' : 'updNextTime') });
          if (restart)
            setTimeout(() => {
              openAfterExit(current);
              app.quit();
            }, 1500);
          return { success: true, filePath: current };
        }
        if (assetName.endsWith('.AppImage')) fs.chmodSync(destPath, 0o755);
      }

      send('app:update-progress', {
        percent: 100,
        status: mainText(lang(), process.platform === 'linux' ? 'updSaved' : 'updDone'),
      });

      if (process.platform === 'win32' && assetName.endsWith('.exe')) {
        await shell.openPath(destPath);
      } else {
        shell.showItemInFolder(destPath);
      }

      return { success: true, filePath: destPath };
    } catch (err: any) {
      await shell.openExternal(info.releaseUrl);
      return { success: true, openedBrowser: true, fallbackReason: err.message };
    }
  });
}
