import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { app } from 'electron';
import { generateFriendCode, isValidFriendCode, normalizeFriendCode } from '../profile/friendCode.js';
import { DEFAULT_SFX_VOLUME } from '../../shared/defaults.js';
import { isSteamId, type SteamAccount } from '../../shared/steam.js';
import { WireGuardManager, WgKeys } from '../network/wireguard.js';

export interface FriendRequestItem {
  code: string;
  name: string;
  avatarDataUrl?: string | null;
  at: number;
}

export interface SessionInviteEntry {
  from: string;
  name: string;
  code: string;
  romTitle: string | null;
  romTitleId: string | null;
  at: number;
}

export interface AppConfig {
  version?: number;
  profile: {
    id: string;
    name: string;
    avatarDataUrl?: string | null;
    ownerKey?: string;
    /** The person's Steam account, for the squad's host to invite (Modo Steam). Only the squad gets the number. */
    steam?: SteamAccount | null;
  };
  wgKeys: WgKeys;
  settings: {
    romDirectories: string[];
    romFiles?: string[];
    theme: 'system' | 'light' | 'dark' | 'oled' | 'day' | 'night';
    accent: 'caramel' | 'teal' | 'coral' | 'cyan' | 'purple' | 'green' | 'yellow' | 'red' | 'blue';
    animations: boolean;
    soundEffects: boolean;
    librarySort: 'az' | 'played' | 'date';
    coordinatorUrl: string;
    customEmulatorPaths: Record<string, string>;
    hiddenRoms: string[];
    customTitles: Record<string, string>;
    friends: string[];
    friendNicknames: Record<string, string>;
    friendNames?: Record<string, string>;
    friendAvatars?: Record<string, string>;
    friendAvatarHashes?: Record<string, string>;
    pendingFriendRequests?: FriendRequestItem[];
    pendingSessionInvites?: SessionInviteEntry[];
    steamGridDbKey?: string;
    language: 'pt-BR' | 'en';
    hiddenConsoles: string[];
    hideIncompatible: boolean;
    notifyFriends: boolean;
    shareLastGame: boolean;
    autoDownloadUpdates: boolean;
    /** Capivarii online: the Windows Firewall explanation was read. */
    onlineFirewallNoticeSeen?: boolean;
    /** Capivarii online: join Eden rooms through eden-cli (experimental; separate controller config). */
    edenCliJoin?: boolean;
    /** Home: Nintendo layout puts A on the right face button, Xbox on the bottom one. */
    controllerLayout?: 'nintendo' | 'xbox';
    /** Opening a game from the Home: the whole box animation, straight to the insert, or none. */
    openAnimation?: 'full' | 'quick' | 'off';
    /** Master volume of the interface sounds, 0..1. */
    sfxVolume?: number;
    /** romId -> last time it was launched (ms). The Home's "played last" row. */
    playHistory?: Record<string, number>;
  };
}

export function cleanSteam(v: any): SteamAccount | null {
  return v && typeof v === 'object' && isSteamId(v.id) ? { id: v.id, name: typeof v.name === 'string' ? v.name.slice(0, 64) : '' } : null;
}

/** Keeps the newest 60 well-formed entries of the play history. */
export function cleanHistory(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([k, v]) => typeof k === 'string' && k.length > 0 && k.length <= 2048 && typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .slice(0, 60);
  return Object.fromEntries(entries) as Record<string, number>;
}

export function getSpecialRomDirectory(): string {
  const home = app.getPath('home');
  // Capivarii keeps its own ROM folder so it never mixes with an Emufii install on the same PC.
  return path.join(home, 'Capivarii', 'ROMs');
}

export function ensureSpecialRomDirectory(): string {
  const romDir = getSpecialRomDirectory();
  try {
    if (!fs.existsSync(romDir)) {
      fs.mkdirSync(romDir, { recursive: true });
    }
    const subfolders = ['Wii', 'WiiU', 'GameCube', 'PS2', 'PSP', 'DS', 'GBA', '3DS', 'Switch'];
    for (const sub of subfolders) {
      const subPath = path.join(romDir, sub);
      if (!fs.existsSync(subPath)) {
        fs.mkdirSync(subPath, { recursive: true });
      }
    }
  } catch (err) {
    console.error('Failed to create special ROM directory:', err);
  }
  return romDir;
}

export class Storage {
  private configPath: string;
  private config: AppConfig;

  constructor() {
    const userData = app.getPath('userData');
    this.configPath = path.join(userData, 'config.json');
    this.config = this.load();
  }

  private load(): AppConfig {
    let loaded: Partial<AppConfig> = {};
    try {
      if (fs.existsSync(this.configPath)) {
        loaded = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      }
    } catch {
      // Keep the unreadable file: it holds the friend code and keys we are about to regenerate.
      try {
        fs.copyFileSync(this.configPath, `${this.configPath}.corrupt-${Date.now()}`);
      } catch {}
      loaded = {};
    }

    // Default Profile
    let id = loaded.profile?.id;
    if (!id || !isValidFriendCode(id)) {
      id = generateFriendCode();
    }
    const ownerKey =
      loaded.profile?.ownerKey && /^[0-9a-f]{64}$/i.test(loaded.profile.ownerKey)
        ? loaded.profile.ownerKey
        : crypto.randomBytes(32).toString('hex');

    const profile = {
      id,
      name: loaded.profile?.name || 'Jogador',
      avatarDataUrl: loaded.profile?.avatarDataUrl || null,
      ownerKey,
      steam: cleanSteam(loaded.profile?.steam),
    };

    // Default WireGuard keys
    let wgKeys = loaded.wgKeys;
    if (!wgKeys || !wgKeys.privateKey || !wgKeys.publicKey) {
      wgKeys = WireGuardManager.generateKeyPair();
    }

    // Ensure Special ROM Directory exists and is registered in settings
    const specialRomDir = ensureSpecialRomDirectory();
    // Older builds saved a dropped file (or the bare name of one dragged out of an archive
    // window) as a folder when it was not a game. Drop those; a missing absolute folder stays,
    // since it may be on a drive that is not plugged in.
    const isFile = (p: string) => {
      try { return fs.statSync(p).isFile(); } catch { return false; }
    };
    let romDirs: string[] = (loaded.settings?.romDirectories || []).filter(
      (d: unknown): d is string => typeof d === 'string' && path.isAbsolute(d) && !isFile(d)
    );
    if (!romDirs.includes(specialRomDir)) {
      romDirs = [specialRomDir, ...romDirs];
    }

    // Filter out self from friends list if ever present
    const rawFriends = loaded.settings?.friends || [];
    const cleanFriends = rawFriends
      .map((c) => normalizeFriendCode(c) || c)
      .filter((c, idx, arr) => c && c !== id && arr.indexOf(c) === idx);

    // Default Settings
    const settings: AppConfig['settings'] = {
      romDirectories: romDirs,
      romFiles: loaded.settings?.romFiles || [],
      theme: (loaded.settings?.theme as any) || 'dark',
      accent: (loaded.settings?.accent as any) || 'caramel',
      animations: loaded.settings?.animations !== false,
      soundEffects: loaded.settings?.soundEffects !== false,
      // Etapa 4: the Library has one section per console, so the old 'console' order became A-Z.
      librarySort: (['az', 'played', 'date'] as const).find((s) => s === loaded.settings?.librarySort) || 'az',
      // Etapa 1: no coordinator. Etapa 2 points this at the Tailscale-based backend.
      coordinatorUrl: loaded.settings?.coordinatorUrl || '',
      customEmulatorPaths: loaded.settings?.customEmulatorPaths || {},
      hiddenRoms: loaded.settings?.hiddenRoms || [],
      customTitles: loaded.settings?.customTitles || {},
      friends: cleanFriends,
      friendNicknames: loaded.settings?.friendNicknames || {},
      friendNames: loaded.settings?.friendNames || {},
      friendAvatars: loaded.settings?.friendAvatars || {},
      friendAvatarHashes: loaded.settings?.friendAvatarHashes || {},
      pendingFriendRequests: loaded.settings?.pendingFriendRequests || [],
      pendingSessionInvites: loaded.settings?.pendingSessionInvites || [],
      steamGridDbKey: loaded.settings?.steamGridDbKey || '',
      language: loaded.settings?.language === 'en' ? 'en' : 'pt-BR',
      hiddenConsoles: loaded.settings?.hiddenConsoles || [],
      hideIncompatible: !!loaded.settings?.hideIncompatible,
      notifyFriends: loaded.settings?.notifyFriends !== false,
      shareLastGame: loaded.settings?.shareLastGame !== false,
      autoDownloadUpdates: loaded.settings?.autoDownloadUpdates !== false,
      onlineFirewallNoticeSeen: !!loaded.settings?.onlineFirewallNoticeSeen,
      edenCliJoin: !!loaded.settings?.edenCliJoin,
      controllerLayout: loaded.settings?.controllerLayout === 'xbox' ? 'xbox' : 'nintendo',
      openAnimation: (['full', 'quick', 'off'] as const).includes(loaded.settings?.openAnimation as any)
        ? (loaded.settings!.openAnimation as 'full' | 'quick' | 'off')
        : 'full',
      sfxVolume: Number.isFinite(loaded.settings?.sfxVolume) ? Math.min(1, Math.max(0, Number(loaded.settings!.sfxVolume))) : DEFAULT_SFX_VOLUME,
      playHistory: cleanHistory(loaded.settings?.playHistory),
    };

    // Early desktop builds defaulted to the "cyan" accent; the shared default is the Android teal.
    if ((loaded.version || 1) < 2 && settings.accent === 'cyan') {
      settings.accent = 'teal';
    }

    // Etapa 3: the Emufii teal gave way to Capivarii's caramel; a teal that was only the old default moves with it.
    if ((loaded.version || 1) < 3 && settings.accent === 'teal') {
      settings.accent = 'caramel';
    }

    // Etapa 4: GBA is a console of its own. Its games used to count as DS, so what was set for DS follows them:
    // a hidden DS keeps them hidden, and an mGBA picked as the "DS emulator" moves to GBA.
    if ((loaded.version || 1) < 4) {
      if (settings.hiddenConsoles.includes('DS') && !settings.hiddenConsoles.includes('GBA')) {
        settings.hiddenConsoles = [...settings.hiddenConsoles, 'GBA'];
      }
      const { DS: dsPath, ...otherPaths } = settings.customEmulatorPaths;
      if (dsPath && !otherPaths.GBA && /^mgba/i.test(path.win32.basename(dsPath))) {
        settings.customEmulatorPaths = { ...otherPaths, GBA: dsPath };
      }
    }

    const config: AppConfig = { version: 4, profile, wgKeys, settings };
    this.save(config);
    return config;
  }

  save(config = this.config) {
    this.config = config;
    try {
      const dir = path.dirname(this.configPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.configPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.configPath);
    } catch (err) {
      console.error('Failed to save config:', err);
    }
  }

  getConfig(): AppConfig {
    return this.config;
  }

  updateProfile(partial: Partial<AppConfig['profile']>) {
    this.config.profile = { ...this.config.profile, ...partial };
    this.save();
    return this.config.profile;
  }

  /** Notes that a game was just launched (Home: "played last"). Keyed by its file path, like a ROM's id. */
  recordPlayed(romPath: string) {
    if (typeof romPath !== 'string' || !romPath || romPath.length > 2048) return;
    const history = { ...(this.config.settings.playHistory || {}), [romPath]: Date.now() };
    this.config.settings = { ...this.config.settings, playHistory: cleanHistory(history) };
    this.save();
  }

  updateSettings(partial: Partial<AppConfig['settings']>) {
    this.config.settings = { ...this.config.settings, ...partial };
    this.save();
    return this.config.settings;
  }

  addFriend(code: string, nickname?: string): { ok: boolean; error?: 'invalid' | 'self' | 'duplicate'; code?: string } {
    const normalized = normalizeFriendCode(code);
    if (!normalized) {
      return { ok: false, error: 'invalid' };
    }
    const myCode = normalizeFriendCode(this.config.profile.id) || this.config.profile.id;
    if (normalized === myCode) {
      return { ok: false, error: 'self' };
    }

    const alreadyExisted = this.config.settings.friends.includes(normalized);
    if (!alreadyExisted) {
      this.config.settings.friends.push(normalized);
    }

    if (nickname !== undefined) {
      const trimmed = nickname.trim();
      if (trimmed) {
        this.config.settings.friendNicknames[normalized] = trimmed;
      } else {
        delete this.config.settings.friendNicknames[normalized];
      }
    }

    // Remove from pending requests if present
    if (this.config.settings.pendingFriendRequests) {
      this.config.settings.pendingFriendRequests = this.config.settings.pendingFriendRequests.filter(
        (r) => r.code !== normalized
      );
    }

    this.save();
    return { ok: true, code: normalized };
  }

  removeFriend(code: string) {
    const normalized = normalizeFriendCode(code) || code;
    this.config.settings.friends = this.config.settings.friends.filter((c) => c !== normalized && c !== code);
    delete this.config.settings.friendNicknames[normalized];
    delete this.config.settings.friendNicknames[code];
    if (this.config.settings.friendNames) {
      delete this.config.settings.friendNames[normalized];
    }
    if (this.config.settings.friendAvatars) {
      delete this.config.settings.friendAvatars[normalized];
    }
    if (this.config.settings.friendAvatarHashes) {
      delete this.config.settings.friendAvatarHashes[normalized];
    }
    this.save();
  }

  noteFriendMetadata(
    names: Record<string, string>,
    avatars?: Record<string, string>,
    hashes?: Record<string, string>
  ) {
    let changed = false;
    if (!this.config.settings.friendNames) this.config.settings.friendNames = {};
    if (!this.config.settings.friendAvatars) this.config.settings.friendAvatars = {};
    if (!this.config.settings.friendAvatarHashes) this.config.settings.friendAvatarHashes = {};

    for (const [code, name] of Object.entries(names || {})) {
      if (name && name.trim() && this.config.settings.friendNames[code] !== name.trim()) {
        this.config.settings.friendNames[code] = name.trim();
        changed = true;
      }
    }
    for (const [code, dataUrl] of Object.entries(avatars || {})) {
      if (dataUrl && this.config.settings.friendAvatars[code] !== dataUrl) {
        this.config.settings.friendAvatars[code] = dataUrl;
        changed = true;
      }
    }
    for (const [code, hash] of Object.entries(hashes || {})) {
      if (hash && this.config.settings.friendAvatarHashes[code] !== hash) {
        this.config.settings.friendAvatarHashes[code] = hash;
        changed = true;
      }
    }

    if (changed) {
      this.save();
    }
    return this.config.settings;
  }

  renameRom(romId: string, customTitle: string) {
    if (customTitle.trim()) {
      this.config.settings.customTitles[romId] = customTitle.trim();
    } else {
      delete this.config.settings.customTitles[romId];
    }
    this.save();
  }

  toggleHideRom(romId: string) {
    const list = this.config.settings.hiddenRoms;
    const index = list.indexOf(romId);
    if (index >= 0) {
      list.splice(index, 1);
    } else {
      list.push(romId);
    }
    this.save();
  }

  addRomDirectory(dir: string) {
    if (!this.config.settings.romDirectories.includes(dir)) {
      this.config.settings.romDirectories.push(dir);
      this.save();
    }
  }

  removeRomDirectory(dir: string) {
    this.config.settings.romDirectories = this.config.settings.romDirectories.filter((d) => d !== dir);
    this.save();
  }

  addRomFile(filePath: string) {
    if (!this.config.settings.romFiles) {
      this.config.settings.romFiles = [];
    }
    if (!this.config.settings.romFiles.includes(filePath)) {
      this.config.settings.romFiles.push(filePath);
      this.save();
    }
  }

  removeRomFile(filePath: string) {
    if (!this.config.settings.romFiles) return;
    this.config.settings.romFiles = this.config.settings.romFiles.filter((f) => f !== filePath);
    this.save();
  }

  restoreHiddenRoms() {
    this.config.settings.hiddenRoms = [];
    this.save();
    return this.config.settings.hiddenRoms;
  }

  setConsoleVisible(console: string, visible: boolean) {
    const list = this.config.settings.hiddenConsoles || [];
    if (visible) {
      this.config.settings.hiddenConsoles = list.filter((c) => c !== console);
    } else {
      if (!list.includes(console)) {
        list.push(console);
      }
      this.config.settings.hiddenConsoles = list;
    }
    this.save();
    return this.config.settings.hiddenConsoles;
  }

  resetProfile() {
    this.config.profile = {
      id: generateFriendCode(),
      name: 'Jogador',
      avatarDataUrl: null,
      ownerKey: crypto.randomBytes(32).toString('hex'),
    };
    this.config.wgKeys = WireGuardManager.generateKeyPair();
    this.config.settings.friends = [];
    this.config.settings.friendNicknames = {};
    this.config.settings.friendNames = {};
    this.config.settings.friendAvatars = {};
    this.config.settings.friendAvatarHashes = {};
    this.config.settings.pendingFriendRequests = [];
    this.save();
    return this.config;
  }
}
