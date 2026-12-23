// The label of each game in the library: a correction made by hand first, then one a friend sent, then the sources.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { RomItem } from '../library/scanner.js';
import {
  cleanCorrection,
  codeOf,
  correctedInfo,
  foldTitle,
  gameKey,
  labelFor,
  sourceKey,
  type PlayerCorrection,
  type PlayerFacts,
  type PlayersInfo,
} from '../../shared/players.js';
import { GameTdb, type TitleLists } from './gametdb.js';

export interface PlayersDb extends TitleLists {
  PS2: Record<string, number>;
  GBA: Record<string, number>;
  GBAnames: Record<string, number>;
  PSP: Record<string, number>;
  Switch: Record<string, number | string>;
  /** By title: games where GameTDB's number counts people online. */
  WiiU: Record<string, number>;
}

type Saved = PlayerCorrection & { at: number; by?: string };
interface CorrectionFile {
  mine: Record<string, Saved>;
  group: Record<string, Saved>;
}

const MAX_GROUP = 500;

/** What the bundled database says about a game. */
export function bundledFacts(db: PlayersDb, console: string, code: string | null, crc: string | null, title: string): PlayerFacts | null {
  const own = <T>(o: Record<string, T>, k: string | null): T | undefined => (k && Object.hasOwn(o, k) ? o[k] : undefined);
  switch (console) {
    case 'PS2': {
      const n = own(db.PS2, code);
      return n ? { source: 'libretro', local: n } : null;
    }
    case 'GBA': {
      const n = own(db.GBA, crc) || own(db.GBAnames, foldTitle(title));
      return n ? { source: 'libretro', local: n } : null;
    }
    case 'PSP': {
      const n = own(db.PSP, code);
      return !n ? null : n === 1 ? { source: 'wikidata', solo: true } : { source: n > 1 ? 'curated' : 'wikidata', lan: n };
    }
    case 'WiiU': {
      const n = own(db.WiiU, foldTitle(title));
      return n ? { source: 'curated', local: n } : null;
    }
    case 'Switch': {
      const v = own(db.Switch, code);
      if (!v) return null;
      if (v === 1) return { source: 'titledb', solo: true };
      const n = Number(String(v).slice(1));
      return String(v)[0] === 'w' ? { source: 'curated', lan: n } : { source: 'titledb', local: n };
    }
  }
  return null;
}

export class PlayersService {
  private readonly tdb: GameTdb;
  private readonly correctionsFile: string;
  private readonly crcFile: string;
  private corrections: CorrectionFile = { mine: {}, group: {} };
  private crcs: Record<string, string> = {};

  constructor(
    dir: string,
    private readonly db: PlayersDb,
    fetcher: (url: string, init?: any) => Promise<Response>,
    /** More data arrived: label the library again. */
    onChange: () => void
  ) {
    this.tdb = new GameTdb(dir, db, fetcher, onChange);
    this.correctionsFile = path.join(dir, 'corrections.json');
    this.crcFile = path.join(dir, 'gba-crc.json');
    const load = (file: string) => {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8')) || {};
      } catch {
        return {};
      }
    };
    const saved = load(this.correctionsFile);
    for (const who of ['mine', 'group'] as const) {
      for (const [key, raw] of Object.entries<any>(saved[who] || {})) {
        const clean = cleanCorrection(key.split(':')[0], raw);
        if (clean) this.corrections[who][key] = { ...clean, at: Number(raw.at) || 0, ...(typeof raw.by === 'string' ? { by: raw.by.slice(0, 40) } : {}) };
      }
    }
    this.crcs = load(this.crcFile);
  }

  private write(file: string, data: unknown) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.error('Could not save player data:', err);
    }
  }

  private async crcOf(rom: RomItem): Promise<string | null> {
    if (rom.fileSizeBytes > 64 * 1024 * 1024) return null;
    try {
      const { mtimeMs, size } = await fs.promises.stat(rom.filePath);
      const key = `${rom.filePath}|${size}|${Math.round(mtimeMs)}`;
      if (!this.crcs[key]) {
        const data = await fs.promises.readFile(rom.filePath);
        this.crcs[key] = zlib.crc32(data).toString(16).toUpperCase().padStart(8, '0');
        this.crcsDirty = true;
      }
      return this.crcs[key];
    } catch {
      return null;
    }
  }
  private crcsDirty = false;

  private static ref(rom: RomItem) {
    return { console: rom.console, title: rom.displayName, titleId: codeOf(rom) };
  }

  async infoFor(rom: RomItem): Promise<PlayersInfo> {
    const ref = PlayersService.ref(rom);
    const key = gameKey(ref);
    if (this.corrections.mine[key]) return correctedInfo(rom.console, this.corrections.mine[key]);
    const group = this.corrections.group[key];
    if (group) return correctedInfo(rom.console, group, group.by || '?');
    const code = sourceKey(rom.console, ref.titleId);
    const crc = rom.console === 'GBA' ? await this.crcOf(rom) : null;
    const ours = () => bundledFacts(this.db, rom.console, code, crc, rom.displayName);
    return labelFor(rom.console, (rom.console === 'WiiU' && ours()) || this.tdb.facts(rom.console, code) || ours());
  }

  async apply(items: RomItem[]): Promise<RomItem[]> {
    const out: RomItem[] = [];
    for (const rom of items) out.push({ ...rom, players: await this.infoFor(rom) });
    if (this.crcsDirty) {
      this.crcsDirty = false;
      this.write(this.crcFile, this.crcs);
    }
    return out;
  }

  /** Saves this PC's correction (null: back to automatic, forgetting a friend's one too). */
  correct(rom: RomItem, raw: unknown): PlayerCorrection | null {
    const key = gameKey(PlayersService.ref(rom));
    const clean = raw === null ? null : cleanCorrection(rom.console, raw);
    if (clean) this.corrections.mine[key] = { ...clean, at: Date.now() };
    else if (raw === null) {
      delete this.corrections.mine[key];
      delete this.corrections.group[key];
    } else return null;
    this.write(this.correctionsFile, this.corrections);
    return clean;
  }

  /** A friend's correction, through the squad. It never replaces one made on this PC. */
  receive(game: { console: string; title: string; titleId?: string | null }, raw: unknown, by: string): boolean {
    const clean = cleanCorrection(game.console, raw);
    if (!clean) return false;
    this.corrections.group[gameKey(game)] = { ...clean, at: Date.now(), by: by.slice(0, 40) };
    const keys = Object.entries(this.corrections.group).sort((a, b) => b[1].at - a[1].at);
    this.corrections.group = Object.fromEntries(keys.slice(0, MAX_GROUP));
    this.write(this.correctionsFile, this.corrections);
    return true;
  }
}
