// Player labels: the rule, the bundled data, GameTDB parsing, corrections and disc identity. Run: npm run test:players
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-players-'));
const entry = path.join(dir, 'entry.ts');
fs.writeFileSync(entry, ['src/shared/players.ts', 'src/main/players/service.ts', 'src/main/players/gametdb.ts', 'src/main/library/discIdentity.ts'].map((f) => `export * from ${JSON.stringify(path.join(root, f))};`).join('\n'));
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'b.mjs'), logLevel: 'error' });
const m = await import(pathToFileURL(path.join(dir, 'b.mjs')).href);
const db = JSON.parse(fs.readFileSync(path.join(root, 'src/main/players/players-db.json'), 'utf8'));

let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  if (!cond) failed++;
};
const is = (name, info, label, max, squad) =>
  check(name, info.label === label && info.max === max && info.squad === squad, JSON.stringify(info));
const known = (console, code, title = '') => m.labelFor(console, m.bundledFacts(db, console, m.sourceKey(console, code), null, title));

// --- The bug that started this: the label belongs to the game, never to the console ---
is('Sly Cooper (PS2) is a one-player game', known('PS2', 'SCUS-97198'), 'solo', 1, false);
is('Sly 2 (PS2), confirmed by Wikidata', known('PS2', 'SCUS-97316'), 'solo', 1, false);
const burnout = Object.entries(db.PS2).find(([, n]) => n > 1);
is('a PS2 game for several is local, Parsec only, and stays out of the squad', known('PS2', burnout[0]), 'parsec', burnout[1], false);
is('Burnout 3: several, number unknown', known('PS2', 'SLUS-21050'), 'parsec', null, false);
is('no data: unknown, not online', known('PS2', 'XXXX-00000'), 'unknown', null, false);
is('no data on a console with online: still unknown', known('Switch', '0100FFFFFFFFF000'), 'unknown', null, true);

// --- A default "1" is not a fact ---
is('Mario Kart 8 Deluxe: 8 over local wireless', known('Switch', '0100152000022000'), 'cap', 8, true);
is('Monster Hunter Rise is not "1 player" even though titledb says 1', known('Switch', '0100B04011742000'), 'cap', 4, true);
is('several on one Switch, wireless unknown: unknown, not "online"', m.labelFor('Switch', { local: 4, source: 'titledb' }), 'unknown', null, true);
is('several on one Switch and surely no wireless: Parsec', m.labelFor('Switch', { local: 4, lan: 0 }), 'parsec', 4, false);
is('Monster Hunter Freedom Unite (PSP)', known('PSP', 'ULUS-10391'), 'adhoc', 4, true);
is('PSP multiplayer of unknown size', m.labelFor('PSP', { lan: -1 }), 'adhoc', null, true);

// --- Wii U: on the host's screen, never "online" ---
is('Mario Kart 8 (Wii U): 4 on the host\'s screen', known('WiiU', 'AMKE01', 'Mario Kart 8 (USA)'), 'stream', 4, true);
is('never more than four controllers', m.labelFor('WiiU', { local: 5, wifi: 12 }), 'stream', 4, true);
is('Breath of the Wild', m.labelFor('WiiU', { solo: true }), 'solo', 1, false);
is('only its own online: no guess', m.labelFor('WiiU', { wifi: 8 }), 'unknown', null, true);
check('Wii U never gets ONLINE PELO CAPIVARII, not even by hand', !m.correctionChoices('WiiU').includes('cap') && m.cleanCorrection('WiiU', { label: 'cap', max: 4 }) === null
  && [0, 1, 2, 4, 8, -1].every((local) => m.labelFor('WiiU', { local, lan: 8, wifi: 8 }).label !== 'cap'));
is('fixed by hand', m.correctedInfo('WiiU', { label: 'stream', max: 8 }), 'stream', 4, true);
{
  const xml = `<x><game name="Mario Kart 8 (USA)"><id>AMKE01</id><type>WiiU</type><wi-fi players="12"/><input players="4"/></game>
    <game name="The Legend of Zelda: Breath of the Wild (USA)"><id>ALZE01</id><type>WiiU</type><wi-fi players="0"/><input players="1"/></game>
    <game name="Nobody Knows (USA)"><id>ZZZE01</id><type>WiiU</type><input players="1"/></game></x>`;
  const table = m.parseTdb('wiiu', xml, db);
  is('GameTDB: Mario Kart 8', m.labelFor('WiiU', m.tdbFacts(table.AMKE)), 'stream', 4, true);
  is('GameTDB says 1 and Wikidata agrees', m.labelFor('WiiU', m.tdbFacts(table.ALZE)), 'solo', 1, false);
  check('GameTDB says 1 and nobody confirms', !table.ZZZE);
}

// --- The number is the one of the mode the squad opens ---
is('Mario Kart Wii: 4 in netplay, not the 12 of its old Wi-Fi', m.labelFor('Wii', { local: 4, wifi: 12 }), 'cap', 4, true);
is('Wii game with only its own online: true label, not for the squad', m.labelFor('Wii', { local: 1, wifi: 8 }), 'wifi', 8, false);
is('Zelda (GameCube)', m.labelFor('GameCube', { local: 1, wifi: 0 }), 'solo', 1, false);
is('Mario Kart DS', m.labelFor('DS', { lan: 8, wifi: 8 }), 'wifi', 8, true);
is('New Super Mario Bros. (DS)', m.labelFor('DS', { lan: 4, wifi: 0 }), 'adhoc', 4, true);
is('nonsense numbers are ignored', m.labelFor('Wii', { local: 999, wifi: NaN }), 'unknown', null, true);
check('squad size follows the game', m.squadMax('Wii', m.labelFor('Wii', { local: 4 })) === 4 && m.squadMax('Switch', m.labelFor('Switch', { lan: 2 })) === 2);
check('unknown size: what the emulator takes', m.squadMax('Switch', m.labelFor('Switch', null)) === 8);
check('a one-player game has no squad', m.squadMax('PS2', m.labelFor('PS2', { local: 1 })) === 1);

// --- Codes ---
for (const [c, code, want] of [
  ['3DS', 'CTR-P-AMKE', 'AMKE'], ['3DS', '0004000000030800', null], ['PSP', 'ULUS10391', 'ULUS10391'], ['PSP', 'ULUS-10391', 'ULUS10391'],
  ['PS2', 'SCUS_971.98', 'SCUS97198'], ['Switch', '0100152000022800', '0100152000022000'], ['Wii', 'RMCP01', 'RMCP01'], ['DS', 'AMCE', 'AMCE'],
  ['WiiU', 'AMKE01', 'AMKE'], ['WiiU', 'WUP-P-AMKE', 'AMKE'], ['WiiU', '000500001010EC00', null],
]) check(`sourceKey(${c}, ${code})`, m.sourceKey(c, code) === want, String(m.sourceKey(c, code)));
check('titles fold the same', m.foldTitle('Legend of Zelda, The - Twilight Princess (USA)') === m.foldTitle('The Legend of Zelda: Twilight Princess'));

// --- GameTDB ---
const game = (name, id, type, wifi, input) => `<game name="${name}"><id>${id}</id><type>${type}</type><wi-fi players="${wifi}"/><input ${input}/></game>`;
const lists = { solo: { DS: [m.foldTitle('Lonely DS')], '3DS': [] }, multi: { Wii: [m.foldTitle('Contradicted')] } };
const wii = m.parseTdb('wii', game('Mario Kart Wii (USA)', 'RMCE01', '', 12, 'players="4"') + game('Melee', 'GALE01', 'GameCube', 0, 'players="4"') + game('Contradicted', 'RXXE01', '', 0, 'players="1"') + game('Hack', 'RMCEXX', 'CUSTOM', 0, 'players="9"'), lists);
is('GameTDB: Mario Kart Wii', m.labelFor('Wii', m.tdbFacts(wii.RMCE)), 'cap', 4, true);
is('GameTDB: GameCube game', m.labelFor('GameCube', m.tdbFacts(wii.GALE)), 'cap', 4, true);
is('GameTDB says 1, Wikidata says multiplayer: unknown', m.labelFor('Wii', m.tdbFacts(wii.RXXE)), 'unknown', null, true);
const ds = m.parseTdb('ds', game('Mario Kart DS', 'AMCE', 'DS', 8, 'players-multi-cart="8" players-single-cart="4"') + game('Pokemon X', 'APXE', 'DS', 0, 'players-multi-cart="1" players-single-cart="1"') + game('Lonely DS', 'ALOE', 'DS', 0, 'players-multi-cart="1" players-single-cart="1"'), lists);
is('GameTDB: DS counts carts', m.labelFor('DS', m.tdbFacts(ds.AMCE)), 'wifi', 8, true);
is('GameTDB: an undocumented "1" on DS says nothing', m.labelFor('DS', m.tdbFacts(ds.APXE)), 'unknown', null, true);
is('GameTDB: "1" confirmed by Wikidata', m.labelFor('DS', m.tdbFacts(ds.ALOE)), 'solo', 1, false);

const zip = (name, data) => {
  const body = zlib.deflateRawSync(data);
  const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(body.length, 18); head.writeUInt16LE(name.length, 26);
  const dirEntry = Buffer.alloc(46); dirEntry.writeUInt32LE(0x02014b50, 0); dirEntry.writeUInt16LE(8, 10); dirEntry.writeUInt32LE(body.length, 20); dirEntry.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(30 + name.length + body.length, 16);
  return Buffer.concat([head, Buffer.from(name), body, dirEntry, Buffer.from(name), end]);
};
check('unzipFirst', m.unzipFirst(zip('a.xml', Buffer.from('<x/>'))).toString() === '<x/>');

// --- The service: download once, cache, corrections ---
const many = Array.from({ length: 120 }, (_, i) => game(`G${i}`, `Z${String(i).padStart(3, '0')}01`, '', 0, 'players="2"')).join('') + game('Mario Kart Wii', 'RMCE01', '', 12, 'players="4"');
let downloads = 0;
const fetcher = async () => { downloads++; return new Response(zip('wiitdb.xml', Buffer.from(many))); };
const rom = (o) => ({ id: o.filePath, fileName: '', fileSizeBytes: 1, addedAt: 0, ...o });
const mkw = rom({ filePath: 'C:\\mkw.rvz', displayName: 'Mario Kart Wii', console: 'Wii', titleId: 'RMCE01' });
const svcDir = path.join(dir, 'svc');
let ready;
const arrived = new Promise((r) => (ready = r));
const svc = new m.PlayersService(svcDir, db, fetcher, ready);
is('before the download: unknown', (await svc.apply([mkw]))[0].players, 'unknown', null, true);
await arrived;
is('after the download', (await svc.apply([mkw]))[0].players, 'cap', 4, true);
const later = new m.PlayersService(svcDir, db, fetcher, () => {});
is('next start: from the cache', (await later.apply([mkw]))[0].players, 'cap', 4, true);
check('downloaded once', downloads === 1, String(downloads));

const sly = rom({ filePath: 'C:\\sly.iso', displayName: 'Sly Cooper', console: 'PS2', titleId: 'SCUS-97198' });
check('"online" is not a valid correction on PS2', later.correct(sly, { label: 'cap', max: 4 }) === null);
later.receive({ console: 'Wii', title: 'Mario Kart Wii', titleId: 'RMCE01' }, { label: 'solo', max: 9 }, 'Carol');
const group = (await later.apply([mkw]))[0].players;
check('a friend’s correction is used, with the name', group.label === 'solo' && group.by === 'Carol' && group.source === 'group', JSON.stringify(group));
later.correct(mkw, { label: 'cap', max: 3 });
is('my own correction wins', (await later.apply([mkw]))[0].players, 'cap', 3, true);
is('and survives a restart', (await new m.PlayersService(svcDir, db, fetcher, () => {}).apply([mkw]))[0].players, 'cap', 3, true);
later.correct(mkw, null);
is('back to automatic', (await later.apply([mkw]))[0].players, 'cap', 4, true);
check('junk from a peer is refused', !later.receive({ console: 'Wii', title: 'x' }, { label: '<img>' }, 'x') && !later.receive({ console: '__proto__', title: 'x' }, { label: 'cap' }, 'x'));

const [crc, users] = Object.entries(db.GBA)[0];
check('GBA by CRC32', m.bundledFacts(db, 'GBA', null, crc, '').local === users);

// --- Disc headers inside containers ---
const disc = (id, rev, title, wii) => { const b = Buffer.alloc(0x80); b.write(id); b[7] = rev; if (wii) b.writeUInt32BE(0x5d1c9ea3, 0x18); else b.writeUInt32BE(0xc2339f3d, 0x1c); b.write(title, 0x20); return b; };
const write = (name, at, magic, data, type) => { const b = Buffer.alloc(0x20000); b.write(magic); if (type) b.writeUInt32BE(type, 0x48); data.copy(b, at); const f = path.join(dir, name); fs.writeFileSync(f, b); return f; };
const rvz = await m.identifyRom(write('a.rvz', 0x58, 'RVZ\x01', disc('RMCP01', 1, 'Mario Kart Wii', true), 2), '.rvz');
check('RVZ: the game code comes from the disc header', rvz.titleId === 'RMCP01' && rvz.revision === 1 && rvz.detectedConsole === 'Wii', JSON.stringify(rvz));
const gc = await m.identifyRom(write('b.rvz', 0x58, 'RVZ\x01', disc('GALE01', 2, 'Melee', false), 1), '.rvz');
check('RVZ: GameCube is told apart', gc.detectedConsole === 'GameCube' && gc.titleId === 'GALE01', JSON.stringify(gc));
const wbfs = await m.identifyRom(write('c.wbfs', 0x200, 'WBFS', disc('RSBE01', 0, 'Brawl', true)), '.wbfs');
check('WBFS: the game code comes from the disc header', wbfs.titleId === 'RSBE01', JSON.stringify(wbfs));

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nAll player label checks passed.');
process.exit(failed ? 1 : 0);
