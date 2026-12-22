// What a Wii U game says about itself: folder dumps and .wua carry a readable meta.xml; .wud, .wux and .iso are
// encrypted after a short label, which has the product code but not the Title ID.
import fs from 'node:fs';
import path from 'node:path';
import { decompress } from 'fzstd';
import companies from './wiiuCompanies.json' with { type: 'json' };

export interface WiiUGame {
  title?: string;
  /** 16 hex digits. null in disc images: it is in the encrypted part. */
  titleId?: string;
  /** GameTDB's six characters: AMKE01. */
  code?: string;
}

const XML_MAX = 1024 * 1024;

/** AMKE -> AMKE01. Discs do not say the publisher; the few that are not Nintendo's own are listed (GameTDB). */
export function wiiUCode(product: string | null | undefined, company?: string | null): string | null {
  const four = (product || '').toUpperCase().match(/^(?:WUP-[A-Z]-)?([A-Z0-9]{4})(?:[^A-Z0-9]|$)/)?.[1];
  if (!four) return null;
  const maker = (company || '').toUpperCase().match(/^(?:00)?([A-Z0-9]{2})$/)?.[1];
  return four + (maker && maker !== '00' ? maker : (companies as Record<string, string>)[four] || '01');
}

/** Updates (0005000E) and extra content (0005000C) sit next to the game but do not start. */
export const isExtraTitle = (titleId: string | null | undefined) => /^0005000[EC]/i.test(titleId || '');

export function parseMeta(xml: string): WiiUGame {
  const text = (tag: string) =>
    xml.match(new RegExp(`<${tag}\\b[^>]*>([^<]*)</${tag}>`))?.[1]
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim() || '';
  const titleId = text('title_id').toUpperCase();
  const found: WiiUGame = {
    title: text('longname_en') || text('longname_pt') || text('longname_ja') || undefined,
    titleId: /^[0-9A-F]{16}$/.test(titleId) ? titleId : undefined,
    code: wiiUCode(text('product_code'), text('company_code')) || undefined,
  };
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v));
}

/** The program to start in a folder dump (code/*.rpx), or null when the folder is not a Wii U game. */
export function wiiUFolderGame(dir: string): string | null {
  try {
    const code = path.join(dir, 'code');
    if (!fs.existsSync(path.join(dir, 'meta')) && !fs.existsSync(path.join(dir, 'content'))) return null;
    const programs = fs.readdirSync(code).filter((f) => /\.rpx$/i.test(f)).sort();
    if (!programs.length) return null;
    let main: string | undefined;
    try {
      const starts = fs.readFileSync(path.join(code, 'cos.xml'), 'utf8').match(/<argstr\b[^>]*>\s*([^\s<]+)/)?.[1]?.toLowerCase();
      main = programs.find((f) => f.toLowerCase() === starts);
    } catch {
      // no cos.xml
    }
    return path.join(code, main || programs[0]);
  } catch {
    return null;
  }
}

/** The folder's own name serves for covers and titles: code/*.rpx has a program's name (Turbo.rpx). */
export const wiiUFolderFile = (rpx: string) => `${wiiUFolderOf(rpx)}.wua`;

/** The game's folder, for a path to its code/*.rpx. */
export const wiiUFolderOf = (rpx: string) => path.dirname(path.dirname(rpx));

function read(fd: number, at: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  const n = fs.readSync(fd, buf, 0, length, at);
  if (n !== length) throw new Error('short read');
  return buf;
}

/** The label at the start of a disc image: WUP-P-AMKE-… */
function readDisc(fd: number, size: number): WiiUGame | null {
  const head = read(fd, 0, 32);
  let at = 0;
  if (head.toString('latin1', 0, 4) === 'WUX0' && head.readUInt32LE(4) === 0x1099d02e) {
    const sector = head.readUInt32LE(8);
    const full = Number(head.readBigUInt64LE(16));
    if (sector < 0x100 || sector > 0x10000000 || full <= 0) return null;
    const table = 32 + Math.ceil(full / sector) * 4;
    const first = read(fd, 32, 4).readUInt32LE(0);
    at = Math.ceil(table / sector) * sector + first * sector;
  }
  if (at + 32 > size) return null;
  const label = read(fd, at, 22).toString('latin1');
  const code = /^WUP-[A-Z]-[A-Z0-9]{4}/.test(label) ? wiiUCode(label) : null;
  return code ? { code } : null;
}

const BLOCK = 0x10000;

/** One file out of a .wua (ZArchive: 64 KB zstd blocks, a tree of names at the end). */
class Wua {
  private readonly data: [number, number];
  private readonly records: Buffer;
  private readonly names: Buffer;
  private readonly tree: Buffer;

  constructor(private readonly fd: number, size: number) {
    const foot = read(fd, size - 144, 144);
    if (foot.readUInt32BE(140) !== 0x169f52d6 || foot.readUInt32BE(136) !== 0x61bf3a01) throw new Error('not a .wua');
    const section = (i: number, max: number): [number, number] => {
      const at = Number(foot.readBigUInt64BE(i * 16));
      const length = Number(foot.readBigUInt64BE(i * 16 + 8));
      if (at + length > size || length > max) throw new Error('damaged .wua');
      return [at, length];
    };
    this.data = section(0, Number.MAX_SAFE_INTEGER);
    this.records = read(fd, ...section(1, 64 * 1024 * 1024));
    this.names = read(fd, ...section(2, 64 * 1024 * 1024));
    this.tree = read(fd, ...section(3, 128 * 1024 * 1024));
  }

  list(node = 0): { name: string; node: number; file: boolean }[] {
    const first = this.tree.readUInt32BE(node * 16 + 4);
    const count = this.tree.readUInt32BE(node * 16 + 8);
    const out = [];
    for (let i = first; i < first + Math.min(count, 10_000); i++) {
      const tag = this.tree.readUInt32BE(i * 16);
      out.push({ name: this.name(tag & 0x7fffffff), node: i, file: tag >>> 31 === 1 });
    }
    return out;
  }

  private name(at: number): string {
    let length = this.names[at++];
    if (length & 0x80) length = (length & 0x7f) | (this.names[at++] << 7);
    return this.names.toString('utf8', at, at + length);
  }

  child(node: number, name: string) {
    return this.list(node).find((e) => e.name.toLowerCase() === name) || null;
  }

  file(node: number): Buffer {
    const at = this.tree.readUInt32BE(node * 16 + 4) + this.tree.readUInt16BE(node * 16 + 14) * 2 ** 32;
    const length = this.tree.readUInt32BE(node * 16 + 8);
    if (length > XML_MAX) throw new Error('too big');
    const parts: Buffer[] = [];
    for (let b = Math.floor(at / BLOCK); b * BLOCK < at + length; b++) parts.push(this.block(b));
    const skip = at % BLOCK;
    return Buffer.concat(parts).subarray(skip, skip + length);
  }

  /** Records of 40 bytes: where sixteen blocks start, then the size of each, minus one. */
  private block(n: number): Buffer {
    const record = Math.floor(n / 16) * 40;
    let at = Number(this.records.readBigUInt64BE(record));
    for (let i = 0; i < n % 16; i++) at += this.records.readUInt16BE(record + 8 + i * 2) + 1;
    const size = this.records.readUInt16BE(record + 8 + (n % 16) * 2) + 1;
    const raw = read(this.fd, this.data[0] + at, size);
    return size === BLOCK ? raw : Buffer.from(decompress(raw, new Uint8Array(BLOCK)));
  }
}

function readWua(fd: number, size: number): WiiUGame | null {
  const wua = new Wua(fd, size);
  const titles = wua.list().flatMap((e) => {
    const id = !e.file && e.name.match(/^([0-9a-f]{16})_v\d+$/i)?.[1].toUpperCase();
    return id ? [{ id, node: e.node }] : [];
  });
  if (!titles.length) return null;
  const game = titles.find((x) => !isExtraTitle(x.id));
  if (!game) return { titleId: titles[0].id }; // an update or extra content, by itself
  const named: WiiUGame = /^0+$/.test(game.id) ? {} : { titleId: game.id };
  try {
    const meta = wua.child(game.node, 'meta');
    const xml = meta && wua.child(meta.node, 'meta.xml');
    // Some packers name the folder 0000000000000000: the game's own file knows better.
    if (xml) return { ...named, ...parseMeta(wua.file(xml.node).toString('utf8')) };
  } catch {
    // the folder name may be enough
  }
  return named;
}

/** null: this file is not a Wii U game (an .iso is usually something else). */
export function readWiiU(file: string): WiiUGame | null {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.rpx') {
    const dir = wiiUFolderOf(file);
    let game: WiiUGame = {};
    try {
      game = parseMeta(fs.readFileSync(path.join(dir, 'meta', 'meta.xml'), 'utf8'));
    } catch {
      // a dump without its meta folder still starts
    }
    return { ...game, title: game.title || path.basename(dir) };
  }
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    return ext === '.wua' ? readWua(fd, size) : readDisc(fd, size);
  } catch {
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}
