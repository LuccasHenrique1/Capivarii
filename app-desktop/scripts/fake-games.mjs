// Header-only files that look like games to the Library, for tests. They hold no game data and open in no emulator.
//   node scripts/fake-games.mjs <folder> [set]      set: all (default), lucas, carol
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SECTOR = 2048;

function disc(id, title, wii, revision = 0) {
  const b = Buffer.alloc(0x10000);
  b.write(id, 0, 'ascii');
  b[7] = revision;
  if (wii) b.writeUInt32BE(0x5d1c9ea3, 0x18);
  else b.writeUInt32BE(0xc2339f3d, 0x1c);
  b.write(title.slice(0, 60), 0x20, 'ascii');
  return b;
}

function nds(code, title) {
  const b = Buffer.alloc(0x4000);
  b.write(title.toUpperCase().slice(0, 12), 0, 'ascii');
  b.write(code, 12, 'ascii');
  return b;
}

/** A tiny ISO9660 disc: volume descriptor, root directory and, for PS2, SYSTEM.CNF and a boot file. */
function iso(system, serial) {
  const b = Buffer.alloc(24 * SECTOR);
  const pvd = 16 * SECTOR;
  b[pvd] = 1;
  b.write('CD001', pvd + 1, 'ascii');
  b.write(system.padEnd(32), pvd + 8, 'ascii');
  const record = (at, lba, size, name, dir) => {
    const length = 33 + name.length + ((name.length + 1) % 2);
    b[at] = length;
    b.writeUInt32LE(lba, at + 2);
    b.writeUInt32LE(size, at + 10);
    b[at + 25] = dir ? 2 : 0;
    b[at + 32] = name.length;
    b.write(name, at + 33, 'binary');
    return at + length;
  };
  record(pvd + 156, 18, SECTOR, '\0', true);
  if (system === 'PLAYSTATION') {
    const boot = `${serial.slice(0, 4)}_${serial.slice(5, 8)}.${serial.slice(8)}`;
    const cnf = `BOOT2 = cdrom0:\\${boot};1\r\nVER = 1.00\r\n`;
    let at = record(18 * SECTOR, 18, SECTOR, '\0', true);
    at = record(at, 18, SECTOR, '\x01', true);
    at = record(at, 20, cnf.length, 'SYSTEM.CNF;1');
    record(at, 21, 1024, `${boot};1`);
    b.write(cnf, 20 * SECTOR, 'ascii');
    b.write(serial.repeat(8), 21 * SECTOR, 'ascii');
  } else b.write(`${serial.slice(0, 4)}-${serial.slice(4)}|0000|0001|G`, pvd + 883, 'ascii');
  return b;
}

const metaXml = (code, titleId, title) => `<?xml version="1.0" encoding="utf-8"?>
<menu type="complex" access="777">
  <product_code type="string" length="32">WUP-P-${code.slice(0, 4)}</product_code>
  <company_code type="string" length="8">00${code.slice(4)}</company_code>
  <title_id type="hexBinary" length="8">${titleId}</title_id>
  <longname_en type="string" length="512">${title}</longname_en>
</menu>`;

/** A .wua (ZArchive) with each title's meta.xml, in blocks stored without compression. titles: [folder name, xml]. */
export function wua(titles) {
  const BLOCK = 0x10000;
  const names = [];
  let nameAt = 0;
  const name = (s) => {
    const at = nameAt;
    names.push(Buffer.from([s.length]), Buffer.from(s, 'latin1'));
    nameAt += s.length + 1;
    return at;
  };
  // Root, then the titles, then one "meta" per title, then one meta.xml per title.
  const n = titles.length;
  const tree = Buffer.alloc((1 + 3 * n) * 16);
  const entry = (i, tag, a, b) => {
    tree.writeUInt32BE(tag >>> 0, i * 16);
    tree.writeUInt32BE(a, i * 16 + 4);
    tree.writeUInt32BE(b, i * 16 + 8);
  };
  entry(0, 0x7fffffff, 1, n);
  let data = Buffer.alloc(0);
  titles.forEach(([folder, xml], i) => {
    entry(1 + i, name(folder), 1 + n + i, 1);
    entry(1 + n + i, name('meta'), 1 + 2 * n + i, 1);
    entry(1 + 2 * n + i, 0x80000000 + name('meta.xml'), data.length, Buffer.byteLength(xml));
    data = Buffer.concat([data, Buffer.from(xml)]);
  });
  const blocks = Math.max(1, Math.ceil(data.length / BLOCK));
  data = Buffer.concat([data, Buffer.alloc(blocks * BLOCK - data.length)]);
  const records = Buffer.alloc(Math.ceil(blocks / 16) * 40, 0xff);
  for (let r = 0; r < records.length / 40; r++) records.writeBigUInt64BE(BigInt(r * 16 * BLOCK), r * 40);
  const parts = [data, records, Buffer.concat(names), tree];
  const foot = Buffer.alloc(144);
  let at = 0;
  parts.forEach((p, i) => {
    foot.writeBigUInt64BE(BigInt(at), i * 16);
    foot.writeBigUInt64BE(BigInt(p.length), i * 16 + 8);
    at += p.length;
  });
  foot.writeBigUInt64BE(BigInt(at + 144), 128);
  foot.writeUInt32BE(0x61bf3a01, 136);
  foot.writeUInt32BE(0x169f52d6, 140);
  return Buffer.concat([...parts, foot]);
}

/** The readable start of a disc image. */
export function wud(code) {
  const b = Buffer.alloc(0x8000);
  b.write(`WUP-P-${code}-00`, 0, 'latin1');
  return b;
}

/** The same, as .wux: a table saying where each sector is, then the sectors. */
export function wux(code) {
  const sector = 0x8000;
  const head = Buffer.alloc(sector);
  head.write('WUX0', 0, 'latin1');
  head.writeUInt32LE(0x1099d02e, 4);
  head.writeUInt32LE(sector, 8);
  head.writeBigUInt64LE(BigInt(sector * 2), 16);
  head.writeUInt32LE(1, 32); // the first sector is stored second
  return Buffer.concat([head, Buffer.alloc(sector), wud(code)]);
}

/** A game kept as a folder. */
export function wiiUFolder(dir, code, titleId, title, program = 'Turbo.rpx') {
  for (const d of ['code', 'content', 'meta']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'code', program), Buffer.alloc(64));
  fs.writeFileSync(path.join(dir, 'code', 'cos.xml'), `<app><argstr type="string" length="4096">${program}</argstr></app>`);
  fs.writeFileSync(path.join(dir, 'content', 'data.bin'), Buffer.alloc(1000));
  fs.writeFileSync(path.join(dir, 'meta', 'meta.xml'), metaXml(code, titleId, title));
}
export { metaXml };

const GAMES = {
  mk8u: ['Wii U/Mario Kart 8 (USA).wua', () => wua([['000500001010ec00_v0', metaXml('AMKE01', '000500001010EC00', 'MARIO KART 8')]])],
  sm3dw: ['Wii U/Super Mario 3D World (USA).wux', () => wux('ARDE')],
  mk8: ['Mario Kart 8 Deluxe [0100152000022000][v0].nsp', () => Buffer.alloc(4096)],
  smash: ['Super Smash Bros. Ultimate [01006A800016E000][v0].nsp', () => Buffer.alloc(4096)],
  hollow: ['Hollow Knight [0100633007D48000][v0].nsp', () => Buffer.alloc(4096)],
  mkwUS: ['Wii/Mario Kart Wii (USA).iso', () => disc('RMCE01', 'Mario Kart Wii', true)],
  mkwEU: ['Wii/Mario Kart Wii (Europe).iso', () => disc('RMCP01', 'Mario Kart Wii', true)],
  melee: ['GameCube/Super Smash Bros. Melee (USA).iso', () => disc('GALE01', 'Super Smash Bros. Melee', false, 2)],
  mkds: ['Mario Kart DS (USA).nds', () => nds('AMCE', 'MARIOKARTDS')],
  mhfu: ['PSP/Monster Hunter Freedom Unite (USA).iso', () => iso('PSP GAME', 'ULUS10391')],
  sly: ['PS2/Sly Cooper and the Thievius Raccoonus (USA).iso', () => iso('PLAYSTATION', 'SCUS-97198')],
  burnout: ['PS2/Burnout 3 - Takedown (USA).iso', () => iso('PLAYSTATION', 'SLUS-21050')],
};

const SETS = {
  all: Object.keys(GAMES).filter((k) => k !== 'mkwEU'),
  lucas: ['mk8u', 'sm3dw', 'mk8', 'smash', 'mkwUS', 'melee', 'mhfu', 'sly', 'burnout', 'mkds', 'hollow'],
  // Gui has no Wii U games: those play on the host's screen.
  gui: ['mk8', 'smash', 'mkwUS', 'melee', 'mhfu', 'mkds'],
  // Carol has no Mario Kart 8 and has another region of Mario Kart Wii.
  carol: ['smash', 'mkwEU', 'melee', 'mkds', 'sly'],
};

export function makeGames(folder, set = 'all') {
  for (const key of SETS[set] || SETS.all) {
    const [name, make] = GAMES[key];
    const file = path.join(folder, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, make());
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  makeGames(path.resolve(process.argv[2]), process.argv[3]);
  console.log('ok');
}
