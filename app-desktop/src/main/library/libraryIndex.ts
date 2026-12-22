// What Capivarii itself knows about each game file, next to config.json (library-index.json): when it entered the
// library, the cover the user picked for it, and when its automatic cover was last asked for again.
// Picked covers are copied to <userData>/covers; nothing is ever written to the game's folder.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { RomItem } from './scanner.js';

export const COVER_MAX_BYTES = 8 * 1024 * 1024;

interface IndexFile {
  version: 1;
  firstSeen: Record<string, number>;
  /** file path -> file name inside the covers folder */
  covers: Record<string, string>;
  /** file path -> when "find the cover again" was last used; part of the cover's URL, so no cache answers for it */
  refreshed: Record<string, number>;
}

export type CoverResult = { ok: true } | { ok: false; code: 'too-big' | 'not-image' | 'unreadable' };

/** The image type by its first bytes (a renamed file is not taken at its word). */
export function imageExtension(bytes: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (bytes.length > 24 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.length > 24 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length > 24 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function numbers(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => Number.isFinite(v))) as Record<string, number>;
}

export class LibraryIndex {
  private readonly file: string;
  private readonly coversDir: string;
  private data: IndexFile = { version: 1, firstSeen: {}, covers: {}, refreshed: {} };
  /** No index yet: the games found now were already in the library, so they keep their file dates. */
  private seeding = true;

  constructor(userData: string) {
    this.file = path.join(userData, 'library-index.json');
    this.coversDir = path.join(userData, 'covers');
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const covers = Object.entries(raw.covers || {}).filter(
        ([, name]) => typeof name === 'string' && /^[0-9a-f]+-[0-9a-f]+\.(png|jpg|webp)$/.test(name)
      );
      this.data = {
        version: 1,
        firstSeen: numbers(raw.firstSeen),
        covers: Object.fromEntries(covers) as Record<string, string>,
        refreshed: numbers(raw.refreshed),
      };
      this.seeding = false;
    } catch {}
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data), 'utf8');
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('Failed to save the library index:', err);
    }
  }

  /** Puts the index's knowledge on freshly scanned games. */
  apply(items: RomItem[], now = Date.now()): RomItem[] {
    let changed = this.seeding;
    const out = items.map((item) => {
      if (!this.data.firstSeen[item.filePath]) {
        this.data.firstSeen[item.filePath] = this.seeding ? Math.min(item.addedAt, now) : now;
        changed = true;
      }
      return this.decorate(item);
    });
    this.seeding = false;
    if (changed) this.save();
    return out;
  }

  private decorate(item: RomItem): RomItem {
    const stamp = this.data.refreshed[item.filePath];
    const fresh = (url?: string | null) => (url && stamp ? `${url}?r=${stamp}` : url);
    const auto = { artworkUrl: fresh(item.artworkUrl), fallbackArtworkUrl: fresh(item.fallbackArtworkUrl) };
    const name = this.data.covers[item.filePath];
    const custom = name ? path.join(this.coversDir, name) : null;
    const hasCustom = !!custom && fs.existsSync(custom);
    return {
      ...item,
      ...auto,
      addedAt: this.data.firstSeen[item.filePath] || item.addedAt,
      customCover: hasCustom,
      ...(hasCustom ? { artworkUrl: pathToFileURL(custom!).href, fallbackArtworkUrl: auto.artworkUrl } : {}),
    };
  }

  /** Copies `source` as the cover of the game at `romPath`. Each cover gets a new file name, so no cache shows the old one. */
  setCover(romPath: string, source: string): CoverResult {
    let bytes: Buffer;
    try {
      if (fs.statSync(source).size > COVER_MAX_BYTES) return { ok: false, code: 'too-big' };
      bytes = fs.readFileSync(source);
    } catch {
      return { ok: false, code: 'unreadable' };
    }
    const ext = imageExtension(bytes);
    if (!ext) return { ok: false, code: 'not-image' };
    const hash = (data: string | Buffer) => crypto.createHash('sha1').update(data).digest('hex').slice(0, 16);
    const name = `${hash(romPath)}-${hash(bytes)}.${ext}`;
    try {
      fs.mkdirSync(this.coversDir, { recursive: true });
      fs.writeFileSync(path.join(this.coversDir, name), bytes);
    } catch {
      return { ok: false, code: 'unreadable' };
    }
    const old = this.data.covers[romPath];
    this.data.covers[romPath] = name;
    this.save();
    if (old && old !== name) this.deleteCoverFile(old);
    return { ok: true };
  }

  removeCover(romPath: string) {
    const old = this.data.covers[romPath];
    if (!old) return;
    delete this.data.covers[romPath];
    this.save();
    this.deleteCoverFile(old);
  }

  private deleteCoverFile(name: string) {
    try {
      fs.unlinkSync(path.join(this.coversDir, name));
    } catch {}
  }

  markRefreshed(romPath: string, now = Date.now()) {
    this.data.refreshed[romPath] = now;
    this.save();
  }
}
