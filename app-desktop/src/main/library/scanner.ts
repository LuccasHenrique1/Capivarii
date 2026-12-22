import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { identifyRom, RomIdentity } from './discIdentity.js';
import { extractEmbeddedRomIcon, getLibretroBoxartUrl, getLibretroFallbackUrl, getGameTdbUrl, getGameTdbFallbackUrl, getSwitchCoverUrl } from './embeddedIcons.js';

import { isExtraTitle, wiiUFolderFile, wiiUFolderGame, wiiUFolderOf } from './wiiu.js';
import type { PlayersInfo } from '../../shared/players.js';

export type ConsoleType = '3DS' | 'PSP' | 'DS' | 'Switch' | 'GameCube' | 'Wii' | 'PS2' | 'GBA' | 'WiiU';

export interface RomItem {
  id: string;
  filePath: string;
  fileName: string;
  displayName: string;
  console: ConsoleType;
  titleId?: string | null;
  productCode?: string | null;
  ps2ElfCrc?: string | null;
  discId?: string | null;
  fileSizeBytes: number;
  addedAt: number;
  compatRating?: string | null;
  compatNote?: string | null;
  artworkUrl?: string | null;
  fallbackArtworkUrl?: string | null;
  /** artworkUrl is an image the user picked ("Trocar capa"). */
  customCover?: boolean;
  /** Revision in the game's header, when it has one. */
  revision?: number | null;
  /** How many people play it and how (players/service.ts). */
  players?: PlayersInfo;
}

const CONSOLE_EXTENSIONS: Record<string, ConsoleType> = {
  // 3DS
  '3ds': '3DS',
  'cci': '3DS',
  'cxi': '3DS',
  'cia': '3DS',
  '3dsx': '3DS',
  // DS
  'nds': 'DS',
  'dsi': 'DS',
  'ids': 'DS',
  'srl': 'DS',
  // GBA
  'gba': 'GBA',
  'agb': 'GBA',
  // Switch
  'nsp': 'Switch',
  'xci': 'Switch',
  // GameCube & Wii
  'gcm': 'GameCube',
  'rvz': 'Wii',
  'wia': 'Wii',
  'wbfs': 'Wii',
  // Wii U (a folder game is found by its code/*.rpx)
  'wua': 'WiiU',
  'wux': 'WiiU',
  'wud': 'WiiU',
  // PSP
  'cso': 'PSP',
  'pbp': 'PSP',
  // Ambiguous: iso and chd are handled via folder + header identification
};

const FOLDER_CONSOLES: Record<string, ConsoleType> = {
  'gba': 'GBA',
  'gameboyadvance': 'GBA',
  'mgba': 'GBA',
  'ps2': 'PS2',
  'playstation2': 'PS2',
  'sonyps2': 'PS2',
  'sonyplaystation2': 'PS2',
  'psp': 'PSP',
  'playstationportable': 'PSP',
  'nds': 'DS',
  'ds': 'DS',
  'nintendods': 'DS',
  '3ds': '3DS',
  'n3ds': '3DS',
  'nintendo3ds': '3DS',
  'switch': 'Switch',
  'nintendoswitch': 'Switch',
  'wii': 'Wii',
  'nintendowii': 'Wii',
  'wiiu': 'WiiU',
  'nintendowiiu': 'WiiU',
  'gc': 'GameCube',
  'ngc': 'GameCube',
  'gamecube': 'GameCube',
  'nintendogamecube': 'GameCube',
};

const IGNORED_EXTENSIONS = new Set([
  'sav', 'srm', 'state', 'dsv', 'bkr', 'bak', 'cht', 'mcr', 'txt', 'nfo',
  'jpg', 'jpeg', 'png', 'webp', 'mp3', 'flac', 'wav', 'ogg', 'json', 'xml',
  'ini', 'cfg', 'log', 'db', 'tmp', 'git', 'md', 'rar', '7z', 'tar', 'gz'
]);

export function detectConsole(filePath: string): ConsoleType | null {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, '');
  const fileName = path.basename(filePath).toLowerCase();

  // Exclude non-ROM extensions
  if (IGNORED_EXTENSIONS.has(ext) || ext.startsWith('state')) {
    return null;
  }

  // Exclude non-game media files and photos
  if (
    fileName.startsWith('photo') ||
    fileName.includes('photos-') ||
    fileName.includes('screenshot') ||
    fileName.startsWith('img_') ||
    fileName.startsWith('dsc_')
  ) {
    return null;
  }

  // Compound extensions like .nkit.iso, .nkit.gcz
  if (fileName.includes('.nkit.')) {
    return 'Wii';
  }

  // A program of a Wii U game folder. Homebrew .rpx files lie around loose: those are not games.
  if (ext === 'rpx') return path.basename(path.dirname(filePath)).toLowerCase() === 'code' ? 'WiiU' : null;

  // 1. Explicit single-console extensions
  if (CONSOLE_EXTENSIONS[ext]) {
    return CONSOLE_EXTENSIONS[ext];
  }

  // 2. Ambiguous extensions: .iso, .chd
  if (ext === 'iso' || ext === 'chd') {
    const lowerPath = filePath.toLowerCase();
    if (lowerPath.includes('wii') || fileName.includes('.nkit.')) return 'Wii';
    if (lowerPath.includes('gamecube') || lowerPath.includes('gc') || fileName.includes('.gcz')) return 'GameCube';
    if (lowerPath.includes('psp')) return 'PSP';
    if (lowerPath.includes('ps2') || lowerPath.includes('playstation 2')) return 'PS2';
    // Fallback: will be verified by identifyRom magic sniffing
    return 'Wii';
  }

  // 3. DS zip archive (only if the filename itself mentions nds)
  if (ext === 'zip') {
    if (fileName.includes('.nds') || fileName.includes('nds.') || fileName.endsWith('.nds.zip')) {
      return 'DS';
    }
  }

  // 4. Folder names (only for generic disc/cartridge formats like .bin, .rom, .img)
  const genericRomExts = ['bin', 'rom', 'img', 'raw'];
  if (genericRomExts.includes(ext)) {
    const parts = filePath.toLowerCase().split(/[\\/]/);
    for (const part of parts.reverse()) {
      const cleaned = part.replace(/[^a-z0-9]/g, '');
      if (FOLDER_CONSOLES[cleaned]) {
        return FOLDER_CONSOLES[cleaned];
      }
    }
  }

  return null;
}

function findLocalArtwork(filePath: string): string | null {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, path.extname(filePath));
  const extensions = ['.png', '.jpg', '.jpeg', '.webp'];

  // 1. Check same directory: base.png, base.jpg, base.webp
  for (const ext of extensions) {
    const candidate = path.join(dir, base + ext);
    if (fs.existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }

  // 2. Check media/covers subfolders
  const subdirs = ['covers', 'media', 'artwork', 'boxart'];
  for (const sub of subdirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, sub, base + ext);
      if (fs.existsSync(candidate)) {
        return pathToFileURL(candidate).href;
      }
    }
  }

  return null;
}

export function cleanDisplayName(filename: string): string {
  const noExt = filename
    .replace(/\.nkit(\.iso|\.gcz|\.cso|\.chd)?$/i, '')
    .replace(/\.[^/.]+$/, '')
    .replace(/\.nkit$/i, '');
  const stripped = noExt
    .replace(/\s*\[[^\]]*\]/g, '')
    .split(' (')[0]
    .trim()
    .replace(/\s+/g, ' ');
  const withoutSceneNumber = stripped.replace(/\s+\d{4,}$/, '');
  return withoutSceneNumber || noExt;
}

const folderSizes = new Map<string, number>();
/** What a folder game takes on disk. Thousands of files: added up once. */
function folderSize(dir: string): number {
  const known = folderSizes.get(dir);
  if (known !== undefined) return known;
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
      if (e.isFile()) total += fs.statSync(path.join(e.parentPath, e.name)).size;
    }
  } catch {
    // part of it is unreadable: show what was counted
  }
  folderSizes.set(dir, total);
  return total;
}

export async function scanFile(filePath: string): Promise<RomItem | null> {
  if (!fs.existsSync(filePath)) return null;
  const fallbackConsole = detectConsole(filePath);
  if (!fallbackConsole) return null;

  const ext = path.extname(filePath);
  // A folder game goes by the folder's name, everywhere a file's name would be used.
  const inFolder = ext.toLowerCase() === '.rpx';
  const namedPath = inFolder ? wiiUFolderFile(filePath) : filePath;
  const fileName = inFolder ? path.basename(wiiUFolderOf(filePath)) : path.basename(filePath);
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile()) return null;
    const identity = await identifyRom(filePath, ext);
    const consoleType = identity.detectedConsole || fallbackConsole;
    if (consoleType === 'WiiU' && isExtraTitle(identity.titleId)) return null;

    const cleanTitle = cleanDisplayName(path.basename(namedPath));
    // Prefer clean Title Case from filename over ALL CAPS internal disc title (e.g. RHYTHM HEAVEN FEVER)
    const isInternalAllUpper = identity.title && identity.title === identity.title.toUpperCase() && identity.title.length > 5;
    const properTitle = inFolder && identity.title && !isInternalAllUpper;
    const displayName = properTitle ? identity.title! : isInternalAllUpper ? cleanTitle : (identity.title && identity.title.length > 12 ? identity.title : cleanTitle);

    // 1. Check local artwork
    let artworkUrl = findLocalArtwork(namedPath);
    let fallbackArtworkUrl: string | null = null;

    // 2. Official box art from GameTDB (DS, 3DS, GameCube, Wii, Wii U). The 3D shelf needs a real
    //    front cover; the tiny embedded icon only stands in when GameTDB has nothing or we're offline.
    const tdbId = identity.productCode || identity.titleId;
    const tdbUrl = !artworkUrl ? getGameTdbUrl(consoleType, tdbId) : null;

    // 3. Check embedded ROM icon (3DS SMDH, NDS Banner, PSP ISO)
    if (!artworkUrl) {
      try {
        const { app } = await import('electron');
        const userData = app?.getPath ? app.getPath('userData') : path.join(process.cwd(), '.data');
        const iconsDir = path.join(userData, 'icons');
        const cacheKey = identity.titleId || identity.productCode || crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);
        artworkUrl = await extractEmbeddedRomIcon(filePath, consoleType, iconsDir, cacheKey);
      } catch {
        // Ignore embedded icon extraction errors
      }
    }

    if (tdbUrl) {
      fallbackArtworkUrl = artworkUrl || getGameTdbFallbackUrl(consoleType, tdbId) || getLibretroFallbackUrl(consoleType, fileName, cleanTitle);
      artworkUrl = tdbUrl;
    }

    // 4. Switch: the cover the Nlib API keeps for the Title ID
    if (!artworkUrl && consoleType === 'Switch') {
      artworkUrl = getSwitchCoverUrl(identity.titleId);
      if (artworkUrl) fallbackArtworkUrl = getLibretroBoxartUrl(consoleType, fileName);
    }

    // 5. Libretro Thumbnails URL (for GBA, PSP, PS2, or if GameTDB is unlisted)
    if (!artworkUrl) {
      artworkUrl = getLibretroBoxartUrl(consoleType, path.basename(namedPath));
      fallbackArtworkUrl = getLibretroFallbackUrl(consoleType, fileName, cleanTitle);
    }

    return {
      id: Buffer.from(filePath).toString('base64url'),
      filePath: filePath,
      fileName: fileName,
      displayName: displayName,
      console: consoleType,
      titleId: identity.titleId,
      productCode: identity.productCode,
      ps2ElfCrc: identity.ps2ElfCrc,
      discId: identity.discId,
      revision: identity.revision ?? null,
      fileSizeBytes: inFolder ? folderSize(wiiUFolderOf(filePath)) : stats.size,
      // A downloaded or unpacked game keeps an old modified date but gets a fresh creation date.
      addedAt: Math.max(stats.mtimeMs, stats.birthtimeMs || 0),
      artworkUrl: artworkUrl,
      fallbackArtworkUrl: fallbackArtworkUrl,
    };
  } catch {
    return null;
  }
}

export async function scanDirectory(
  rootDir: string,
  maxDepth = 4,
  currentDepth = 0
): Promise<RomItem[]> {
  const results: RomItem[] = [];
  if (!fs.existsSync(rootDir) || currentDepth > maxDepth) return results;

  // A Wii U game kept as a folder is one game; there is nothing else to find inside it.
  const folderGame = wiiUFolderGame(rootDir);
  if (folderGame) {
    const item = await scanFile(folderGame);
    return item ? [item] : results;
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);

    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && entry.name !== 'node_modules') {
        const sub = await scanDirectory(fullPath, maxDepth, currentDepth + 1);
        results.push(...sub);
      }
    } else if (entry.isFile()) {
      const item = await scanFile(fullPath);
      if (item) {
        results.push(item);
      }
    }
  }

  return results;
}

