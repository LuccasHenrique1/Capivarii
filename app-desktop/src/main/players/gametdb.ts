// Player counts from GameTDB (https://www.gametdb.com) for Wii, GameCube, DS, 3DS and Wii U. The database is downloaded on
// the user's PC, only for consoles in the library, reduced to the few numbers we need and kept for a month.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { foldTitle, type PlayerFacts } from '../../shared/players.js';

export type TdbSystem = 'wii' | 'ds' | '3ds' | 'wiiu';
export const TDB_SYSTEM: Record<string, TdbSystem> = { Wii: 'wii', GameCube: 'wii', DS: 'ds', '3DS': '3ds', WiiU: 'wiiu' };
const URLS: Record<TdbSystem, string> = {
  wii: 'https://www.gametdb.com/wiitdb.zip?LANG=EN&GAMECUBE=1',
  ds: 'https://www.gametdb.com/dstdb.zip?LANG=EN',
  '3ds': 'https://www.gametdb.com/3dstdb.zip?LANG=EN',
  wiiu: 'https://www.gametdb.com/wiiutdb.zip?LANG=EN',
};
const MAX_AGE = 30 * 24 * 3600 * 1000;
const MAX_ZIP = 20 * 1024 * 1024;
const MAX_XML = 80 * 1024 * 1024;
const FORMAT = 1;

/** Titles Wikidata lists as single-player only / as multiplayer, folded, by console. */
export interface TitleLists {
  solo: Record<string, string[]>;
  multi: Record<string, string[]>;
}

/** The first file of a zip archive. */
export function unzipFirst(zip: Buffer): Buffer {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip file');
  const dir = zip.readUInt32LE(end + 16);
  if (zip.readUInt32LE(dir) !== 0x02014b50) throw new Error('damaged zip file');
  const method = zip.readUInt16LE(dir + 10);
  const size = zip.readUInt32LE(dir + 20);
  const local = zip.readUInt32LE(dir + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  if (method === 0) return data;
  if (method !== 8) throw new Error(`zip method ${method}`);
  return zlib.inflateRawSync(data, { maxOutputLength: MAX_XML });
}

/** Game code (its first four characters: any publisher) -> [on one machine, nearby, original online, solo]. */
export type TdbTable = Record<string, [number, number, number, number]>;

/**
 * GameTDB writes "1" for any game nobody documented. On Wii and GameCube every entry is documented; on DS and 3DS
 * Wii U a "1" only counts when Wikidata also lists the game as single-player.
 */
export function parseTdb(system: TdbSystem, xml: string, lists: TitleLists): TdbTable {
  const sets = new Map<string, Set<string>>();
  const has = (list: 'solo' | 'multi', console: string, name: string) => {
    const id = `${list}:${console}`;
    if (!sets.has(id)) sets.set(id, new Set(lists[list][console] || []));
    return sets.get(id)!.has(foldTitle(name));
  };
  const out: TdbTable = {};
  for (const [game] of xml.matchAll(/<game name[\s\S]*?<\/game>/g)) {
    const id = /<id>([A-Z0-9]{4,6})<\/id>/.exec(game)?.[1];
    if (!id) continue;
    const type = /<type>([^<]*)/.exec(game)?.[1] || '';
    if (type === 'CUSTOM' || type === 'Homebrew') continue;
    const name = (/<game name="([^"]*)"/.exec(game)?.[1] || '').replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'");
    const attr = (re: RegExp) => Number(re.exec(game)?.[1] || 0);
    const wifi = attr(/<wi-fi players="(\d+)"/);
    let local = 0;
    let lan = 0;
    let solo = 0;
    if (system === 'wii') {
      local = attr(/<input players="(\d+)"/);
      if (local === 1 && has('multi', type === 'GameCube' ? 'GameCube' : 'Wii', name)) local = 0;
    } else if (system === 'wiiu') {
      const n = attr(/<input players="(\d+)"/);
      if (n > 1) local = n;
      else if (n === 1 && wifi <= 1 && has('solo', 'WiiU', name)) solo = 1;
    } else {
      const n = system === 'ds'
        ? Math.max(attr(/<input[^>]*players-multi-cart="(\d+)"/), attr(/<input[^>]*players-single-cart="(\d+)"/))
        : attr(/<input players="(\d+)"/);
      if (n > 1) lan = n;
      else if (n === 1 && wifi <= 1 && has('solo', system === 'ds' ? 'DS' : '3DS', name)) solo = 1;
    }
    if (!local && !lan && !solo && wifi <= 1) continue;
    const key = id.slice(0, 4);
    const old = out[key] || [0, 0, 0, 0];
    out[key] = [Math.max(old[0], local), Math.max(old[1], lan), Math.max(old[2], wifi), Math.max(old[3], solo)];
  }
  return out;
}

export function tdbFacts(row: [number, number, number, number] | undefined): PlayerFacts | null {
  if (!row) return null;
  const [local, lan, wifi, solo] = row;
  return { source: 'gametdb', ...(local ? { local } : {}), ...(lan ? { lan } : {}), wifi, ...(solo && !lan ? { solo: true } : {}) };
}

export class GameTdb {
  private tables = new Map<TdbSystem, TdbTable>();
  private loading = new Map<TdbSystem, Promise<void>>();
  private failedAt = new Map<TdbSystem, number>();

  constructor(
    private readonly dir: string,
    private readonly lists: TitleLists,
    private readonly fetcher: (url: string, init?: any) => Promise<Response>,
    private readonly onReady: () => void
  ) {}

  private file(system: TdbSystem) {
    return path.join(this.dir, `gametdb-${system}.json`);
  }

  /** What GameTDB says about a game, from what is already here. Asks for the database when it is missing or old. */
  facts(console: string, code: string | null): PlayerFacts | null {
    const system = TDB_SYSTEM[console];
    if (!system || !code) return null;
    if (!this.tables.has(system)) this.read(system);
    return tdbFacts(this.tables.get(system)?.[code.slice(0, 4)]);
  }

  private read(system: TdbSystem) {
    let fresh = false;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file(system), 'utf8'));
      if (saved.format === FORMAT && saved.games) {
        this.tables.set(system, saved.games);
        fresh = Date.now() - saved.at < MAX_AGE;
      }
    } catch {}
    if (!fresh) void this.download(system);
  }

  private download(system: TdbSystem): Promise<void> {
    const running = this.loading.get(system);
    if (running) return running;
    if (Date.now() - (this.failedAt.get(system) || 0) < 10 * 60 * 1000) return Promise.resolve();
    const job = (async () => {
      try {
        const res = await this.fetcher(URLS[system], { signal: AbortSignal.timeout(90_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const zip = Buffer.from(await res.arrayBuffer());
        if (zip.length > MAX_ZIP) throw new Error('too big');
        const games = parseTdb(system, unzipFirst(zip).toString('utf8'), this.lists);
        if (Object.keys(games).length < 100) throw new Error('almost empty');
        this.tables.set(system, games);
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(`${this.file(system)}.tmp`, JSON.stringify({ format: FORMAT, at: Date.now(), games }));
        fs.renameSync(`${this.file(system)}.tmp`, this.file(system));
        this.onReady();
      } catch (err: any) {
        // Offline: what is cached stays in use and the labels say NÃO SABEMOS for the rest.
        this.failedAt.set(system, Date.now());
        console.warn(`GameTDB (${system}):`, err?.message || err);
      } finally {
        this.loading.delete(system);
      }
    })();
    this.loading.set(system, job);
    return job;
  }
}
