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

const GAMES = {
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
  lucas: ['mk8', 'smash', 'mkwUS', 'melee', 'mhfu', 'sly', 'burnout', 'mkds', 'hollow'],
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
