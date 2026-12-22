// Self-tests for the library: Title IDs of .nsp/.xci, GBA detection, cover sources, picked covers and the config
// migration. Uses tiny generated files in a temp folder; no network. Run: npm run test:library
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { metaXml, wiiUFolder, wua, wud, wux } from './fake-games.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-lib-'));
const userData = path.join(dir, 'userData');
const src = (f) => JSON.stringify(path.join(root, 'src/main/library', f));
fs.writeFileSync(
  path.join(dir, 'entry.ts'),
  [
    `export { scanFile, detectConsole } from ${src('scanner.ts')};`,
    `export { switchBaseTitleId, getSwitchCoverUrl } from ${src('embeddedIcons.ts')};`,
    `export { LibraryIndex } from ${src('libraryIndex.ts')};`,
    `export { Storage } from ${src('storage.ts')};`,
    `export { cemuController, configureCemu, cemuDataDir, cemuArgs } from ${src('../emulators/cemuConfig.ts')};`,
    `export { wiiUCode } from ${src('wiiu.ts')};`,
    `export { scanDirectory } from ${src('scanner.ts')};`,
    `export { addPcsx2Gamepad, pcsx2WindowsDataDir } from ${src('../emulators/pcsx2Config.ts')};`,
  ].join('\n')
);
// A stand-in for Electron's app: every path points inside the temp folder.
fs.writeFileSync(path.join(dir, 'electron.cjs'), `const p=${JSON.stringify({ userData, home: path.join(dir, 'home') })};module.exports={app:{getPath:(k)=>p[k]}}`);
await build({
  entryPoints: [path.join(dir, 'entry.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: path.join(dir, 'bundle.cjs'),
  alias: { electron: path.join(dir, 'electron.cjs') },
  logLevel: 'error',
});
const m = (await import(pathToFileURL(path.join(dir, 'bundle.cjs')).href)).default;

let failed = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
}

/** A PFS0 archive (what an .nsp is) with the given files. */
function pfs0(files) {
  const names = Object.keys(files);
  const strings = Buffer.from(names.map((n) => `${n}\0`).join(''));
  const head = Buffer.alloc(16 + names.length * 24);
  head.write('PFS0', 0);
  head.writeUInt32LE(names.length, 4);
  head.writeUInt32LE(strings.length, 8);
  let data = 0;
  let name = 0;
  names.forEach((n, i) => {
    const at = 16 + i * 24;
    head.writeBigUInt64LE(BigInt(data), at);
    head.writeBigUInt64LE(BigInt(files[n].length), at + 8);
    head.writeUInt32LE(name, at + 16);
    data += files[n].length;
    name += n.length + 1;
  });
  return Buffer.concat([head, strings, ...names.map((n) => files[n])]);
}
const roms = path.join(dir, 'roms [0100AAAAAAAA0000]');
fs.mkdirSync(roms, { recursive: true });
const put = (name, data) => {
  const file = path.join(roms, name);
  fs.writeFileSync(file, data);
  return file;
};
const ticket = (id) => `${id}${'0'.repeat(14)}05.tik`;
const body = Buffer.from('x');

// --- Wii U ---
{
  const pick = (r) => r && [r.console, r.displayName, r.titleId ?? null, r.productCode ?? null];
  const mk8 = metaXml('AMKE01', '000500001010EC00', 'MARIO KART 8');
  const one = await m.scanFile(put('Mario Kart 8 (USA).wua', wua([['0005000e1010ec00_v64', metaXml('AMKE01', '0005000E1010EC00', 'UPDATE')], ['000500001010ec00_v0', mk8]])));
  check('.wua: the game, not its update', pick(one), ['WiiU', 'Mario Kart 8', '000500001010EC00', 'AMKE01']);
  check('its cover comes from GameTDB', one.artworkUrl, 'https://art.gametdb.com/wiiu/coverHQ/US/AMKE01.jpg');
  check('.wua with a zeroed folder name', pick(await m.scanFile(put('Zero.wua', wua([['0000000000000000_v0', mk8]])))), ['WiiU', 'Zero', '000500001010EC00', 'AMKE01']);
  check('.wua with nothing but an update is not a game', await m.scanFile(put('Update.wua', wua([['0005000e1010ec00_v64', mk8]]))), null);
  check('.wud: product code, publisher filled in', pick(await m.scanFile(put('A.wud', wud('AMKP')))), ['WiiU', 'A', null, 'AMKP01']);
  check('.wux', pick(await m.scanFile(put('B.wux', wux('ARDE')))), ['WiiU', 'B', null, 'ARDE01']);
  check('a publisher that is not Nintendo', m.wiiUCode('WUP-P-ALBE'), `ALBE${m.wiiUCode('ALBE').slice(4)}`);
  check('and its real code', /^ALBE(?!01)/.test(m.wiiUCode('ALBE')), true);
  check('.iso of a Wii U disc is not a Wii game', pick(await m.scanFile(put('wii u game.iso', wud('AMKE')))), ['WiiU', 'wii u game', null, 'AMKE01']);
  check('damaged .wua: still listed', pick(await m.scanFile(put('Broken.wua', Buffer.alloc(500)))), ['WiiU', 'Broken', null, null]);
  const lib = path.join(dir, 'wiiu');
  wiiUFolder(path.join(lib, 'Mario Kart 8 [AMKE01]'), 'AMKE01', '000500001010EC00', 'MARIO KART 8');
  wiiUFolder(path.join(lib, 'New Game (EUR)'), 'ARPP01', '0005000010101E00', 'New SUPER MARIO BROS. U');
  wiiUFolder(path.join(lib, 'Mario Kart 8 update'), 'AMKE01', '0005000E1010EC00', 'MARIO KART 8');
  fs.writeFileSync(path.join(lib, 'homebrew.rpx'), 'x');
  const found = (await m.scanDirectory(lib)).map(pick).sort();
  check('folders: one entry per game, updates and loose .rpx left out', found, [['WiiU', 'Mario Kart 8', '000500001010EC00', 'AMKE01'], ['WiiU', 'New SUPER MARIO BROS. U', '0005000010101E00', 'ARPP01']]);
  const self = await m.scanDirectory(path.join(lib, 'Mario Kart 8 [AMKE01]'));
  check("the game's own folder can be the library folder", self.map((r) => path.basename(r.filePath)), ['Turbo.rpx']);
  check('size of a folder game: the whole folder', self[0].fileSizeBytes > 1000, true);

  // Cemu's files
  const entries = (xml) => Object.fromEntries([...xml.matchAll(/<mapping>(\d+)<\/mapping>\s*<button>(\d+)</g)].map((x) => [x[1], Number(x[2])]));
  const [p1, p2] = [entries(m.cemuController(0)), entries(m.cemuController(1))];
  check('player 1: GamePad on controller 0', [/<type>Wii U GamePad</.test(m.cemuController(0)), /<uuid>0</.test(m.cemuController(0)), p1[1], p1[11], p1[17]], [true, true, 13, 0, 39]);
  check('player 2: Pro Controller on controller 1, Home left alone', [/Pro Controller</.test(m.cemuController(1)), /<uuid>1</.test(m.cemuController(1)), p2[1], p2[11] ?? null, p2[12], p2[18]], [true, true, 13, null, 0, 39]);
  if (process.platform === 'win32') {
    const exe = path.join(dir, 'cemu', 'Cemu_2.6', 'Cemu.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    m.configureCemu(exe, true);
    const data = m.cemuDataDir(exe);
    check('our Cemu keeps its data in its own folder', data, path.join(path.dirname(exe), 'portable'));
    check('settings and four controllers', [fs.existsSync(path.join(data, 'settings.xml')), fs.readdirSync(path.join(data, 'controllerProfiles')).length], [true, 4]);
    fs.writeFileSync(path.join(data, 'settings.xml'), 'mine');
    fs.rmSync(path.join(data, 'controllerProfiles', 'controller2.xml'));
    fs.writeFileSync(path.join(data, 'controllerProfiles', 'controller0.xml'), 'mine');
    m.configureCemu(exe, true);
    check('what the user set stays', [fs.readFileSync(path.join(data, 'settings.xml'), 'utf8'), fs.readFileSync(path.join(data, 'controllerProfiles', 'controller0.xml'), 'utf8'), fs.existsSync(path.join(data, 'controllerProfiles', 'controller2.xml'))], ['mine', 'mine', false]);
  }
}

// --- Switch Title IDs ---
const id = async (name, data) => (await m.scanFile(put(name, data)))?.titleId ?? null;
check('nsp: ID in the file name', await id('Jogo [0100000000010000][v0].nsp', body), '0100000000010000');
check('nsp: ID from the ticket', await id('Jogo.nsp', pfs0({ 'a.nca': body, [ticket('0100152000022000').toLowerCase()]: body })), '0100152000022000');
check(
  'nsp: base game wins over update and DLC',
  await id('Tudo.nsp', pfs0({ [ticket('0100152000022800')]: body, [ticket('0100152000023001')]: body, [ticket('0100152000022000')]: body })),
  '0100152000022000'
);
const xml = Buffer.from('<?xml version="1.0"?><ContentMeta><Type>Application</Type><Id>0x01006f8002326000</Id></ContentMeta>');
check('nsp: ID from .cnmt.xml when there is no ticket', await id('SemTicket.nsp', pfs0({ 'a.nca': body, 'b.cnmt.xml': xml })), '01006F8002326000');
check('nsp: no readable ID (the folder name is not used)', await id('Nada.nsp', pfs0({ 'a.nca': body })), null);
check('nsp: broken file', await id('Quebrado.nsp', Buffer.from('PFS0\xff\xff\xff\xff\xff\xff\xff\xff', 'latin1')), null);
check('xci: ID in the file name', await id('Jogo 0100000000010000.xci', body), '0100000000010000');
check('update ID gives the base game cover', m.getSwitchCoverUrl('0100152000022800'), 'https://api.nlib.cc/nx/0100152000022000/icon/512/512');
check('DLC ID gives the base game', m.switchBaseTitleId('0100152000023001'), '0100152000022000');
check('not a Switch ID', m.getSwitchCoverUrl('ABCD'), null);

// --- GBA ---
const cart = Buffer.alloc(0x200);
cart.write('ADVANCEWARS', 0xa0);
cart.write('AWRE', 0xac);
cart[0xb2] = 0x96;
const gba = await m.scanFile(put('Advance Wars (USA).gba', cart));
check('.gba is GBA', [gba.console, gba.titleId], ['GBA', 'AWRE']);
check('.gba cover comes from libretro', gba.artworkUrl, 'https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/Named_Boxarts/Advance%20Wars%20(USA).png');
check('.agb is GBA', m.detectConsole('x.agb'), 'GBA');
check('.nds is still DS', m.detectConsole('x.nds'), 'DS');
fs.mkdirSync(path.join(roms, 'ds'));
check('a plain .bin in a DS folder is not GBA', (await m.scanFile(put('ds/dados.bin', Buffer.alloc(0x200, 0x41)))).console, 'DS');
check('a cartridge .bin is GBA', (await m.scanFile(put('ds/cart.bin', cart))).console, 'GBA');

// --- Index: first seen, picked covers ---
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const index = new m.LibraryIndex(userData);
const old = { ...gba, addedAt: 1000 };
check('games already there keep their date', index.apply([old])[0].addedAt, 1000);
check('a game that shows up later is dated now', index.apply([{ ...old, filePath: 'C:/novo.gba' }], 5000)[0].addedAt, 5000);
check('the date survives a restart', new m.LibraryIndex(userData).apply([{ ...old, filePath: 'C:/novo.gba' }], 9000)[0].addedAt, 5000);
check('not an image', index.setCover(gba.filePath, put('falsa.png', 'oi'.repeat(40))), { ok: false, code: 'not-image' });
check('too big', index.setCover(gba.filePath, put('grande.png', Buffer.concat([png, Buffer.alloc(8 * 1024 * 1024)]))), { ok: false, code: 'too-big' });
check('missing file', index.setCover(gba.filePath, path.join(roms, 'nao-existe.png')), { ok: false, code: 'unreadable' });
check('cover saved', index.setCover(gba.filePath, put('capa.jpg', png)), { ok: true });
const covers = () => fs.readdirSync(path.join(userData, 'covers'));
const withCover = index.apply([old])[0];
check('custom cover first, automatic as fallback', [withCover.customCover, withCover.artworkUrl, withCover.fallbackArtworkUrl], [
  true,
  pathToFileURL(path.join(userData, 'covers', covers()[0])).href,
  gba.artworkUrl,
]);
check('typed by content, not by name', path.extname(covers()[0]), '.png');
index.setCover(gba.filePath, put('capa2.png', Buffer.concat([png, body])));
check('a new cover has a new URL and replaces the old file', [index.apply([old])[0].artworkUrl !== withCover.artworkUrl, covers().length], [true, 1]);
index.removeCover(gba.filePath);
check('cover removed', [index.apply([old])[0].artworkUrl, covers().length], [gba.artworkUrl, 0]);
index.markRefreshed(gba.filePath, 77);
check('searching again changes the URL', index.apply([old])[0].artworkUrl, `${gba.artworkUrl}?r=77`);

// --- Config v3 -> v4 ---
fs.mkdirSync(userData, { recursive: true });
const config = (settings, version = 3) => {
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ version, settings }));
  return new m.Storage().getConfig();
};
const migrated = config({ hiddenConsoles: ['DS'], customEmulatorPaths: { DS: 'C:\\emu\\mGBA.exe' }, librarySort: 'console' });
check('DS hidden: GBA stays hidden too', migrated.settings.hiddenConsoles, ['DS', 'GBA']);
check('mGBA set for DS moves to GBA', migrated.settings.customEmulatorPaths, { GBA: 'C:\\emu\\mGBA.exe' });
check('sort by console becomes A-Z', migrated.settings.librarySort, 'az');
check('a DS emulator stays with DS', config({ customEmulatorPaths: { DS: 'C:\\emu\\melonDS.exe' } }).settings.customEmulatorPaths, { DS: 'C:\\emu\\melonDS.exe' });
check('v4 is not migrated again', config({ hiddenConsoles: ['DS'] }, 4).settings.hiddenConsoles, ['DS']);

// --- PCSX2 controller ---
const keyboardIni = ['[UI]', 'SettingsVersion = 1', '', '[InputSources]', 'Keyboard = true', 'SDL = false', '', '[Pad1]', 'Type = DualShock2', 'Up = Keyboard/Up', 'Cross = Keyboard/K', '', '', '[Pad2]', 'Type = None', ''].join('\r\n');
const mapped = m.addPcsx2Gamepad(keyboardIni);
const padOne = mapped.slice(mapped.indexOf('[Pad1]'), mapped.indexOf('[Pad2]'));
check('PCSX2: controller added to player 1', ['Cross = SDL-0/FaceSouth', 'L2 = SDL-0/+LeftTrigger', 'LUp = SDL-0/-LeftY'].every((l) => padOne.includes(l)), true);
check('PCSX2: keyboard kept', padOne.includes('Cross = Keyboard/K'), true);
check('PCSX2: controller input turned on', mapped.includes('SDL = true') && !mapped.includes('SDL = false'), true);
check('PCSX2: player 2 and the rest untouched', mapped.endsWith('[Pad2]\r\nType = None\r\n') && mapped.startsWith('[UI]\r\nSettingsVersion = 1\r\n') && !/[^\r]\n/.test(mapped), true);
check('PCSX2: running again changes nothing', m.addPcsx2Gamepad(mapped) === mapped, true);
const own = keyboardIni.replace('Cross = Keyboard/K', 'Cross = XInput-0/B');
check('PCSX2: a mapping made by the user is kept', m.addPcsx2Gamepad(own) === own, true);
fs.mkdirSync(path.join(dir, 'pcsx2'));
const exe = path.join(dir, 'pcsx2', 'pcsx2-qt.exe');
check('PCSX2: settings in Documents', m.pcsx2WindowsDataDir(exe, dir), path.join(dir, 'PCSX2'));
fs.writeFileSync(path.join(dir, 'pcsx2', 'portable.ini'), '');
check('PCSX2: portable settings next to the .exe', m.pcsx2WindowsDataDir(exe, dir), path.dirname(exe));

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
