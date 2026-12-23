// Modo Steam: Steam's shortcut file, what is asked before a game opens, and the invitations, with a pretend Steam and
// a pretend RemotePlayWhatever (fake-rpw.cjs). The Steam of this PC is not read. Run: npm run test:steam
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-steam-'));
const entry = path.join(dir, 'entry.ts');
fs.writeFileSync(entry, ['main/steam/shortcuts.ts', 'main/steam/client.ts', 'main/steam/remotePlay.ts', 'main/steam/hostStream.ts', 'main/steam/mode.ts', 'shared/steam.ts'].map((f) => `export * from ${JSON.stringify(path.join(root, 'src', f))};`).join('\n'));
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'b.mjs'), logLevel: 'error' });
const m = await import(pathToFileURL(path.join(dir, 'b.mjs')).href);

let failed = 0;
const check = (name, got, want = true) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const throws = (f) => {
  try {
    f();
    return false;
  } catch {
    return true;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => {
  for (let i = 0; i < ms / 20 && !f(); i++) await sleep(20);
  return !!f();
};

// ------------------------------------------------------------------ the shortcut file
const EXE = 'C:\\Users\\João\\Cemu 2.6\\Cemu.exe';
const MK8 = { key: 'WiiU:AMKE', title: 'Mario Kart 8 – Corrida', exe: EXE, args: ['-f', '-g', 'D:\\Meus jogos\\Mario Kart 8 (USA).wua'] };
const SM3 = { key: 'WiiU:ARDE', title: 'Super Mario 3D World', exe: EXE, args: ['-f', '-g', 'D:\\SM3DW.wux'] };
const EMPTY = Buffer.from('\0shortcuts\0\b\b', 'latin1');
{
  const one = m.addShortcuts(EMPTY, [MK8]);
  const [s] = m.listShortcuts(one);
  check('an empty list gets the game', [s.name, s.exe, s.options], ['Mario Kart 8 – Corrida', `"${EXE}"`, '-f -g "D:\\Meus jogos\\Mario Kart 8 (USA).wua"']);
  check('no file at all is an empty list', m.addShortcuts(null, [MK8]).equals(one));
  check('the bytes Steam expects', one.subarray(0, 21).toString('latin1'), '\0shortcuts\0\x000\0\x02appid\0');
  check('and two ends', one.subarray(-4).toString('latin1'), '\b\b\b\b');
  check('adding it again changes nothing', m.addShortcuts(one, [MK8]).equals(one));
  check('it is found', [m.hasShortcut(one, MK8), m.hasShortcut(one, SM3), m.hasShortcut(null, MK8)], [true, false, false]);
  const moved = { ...MK8, args: ['-f', '-g', 'E:\\MK8.wua'] };
  check('the file moved: the shortcut is out of date', m.hasShortcut(one, moved), false);
  const two = m.addShortcuts(one, [moved, SM3]);
  check('it is corrected in place, and the other one added', m.listShortcuts(two).map((x) => [x.appid === s.appid, x.options]), [[true, '-f -g E:\\MK8.wua'], [false, '-f -g D:\\SM3DW.wux']]);
  // Someone else's shortcuts, with a field this does not know and text that is not valid UTF-8.
  const theirs = Buffer.concat([Buffer.from('\0shortcuts\0\x000\0\x02appid\0\x01\x02\x03\x04\x01AppName\0Caf\xe9\0\x01Exe\0"C:\\a.exe"\0\x02NewThing\0\x07\0\0\0\0tags\0\x010\0fav\0\b\b\x005\0\x01appname\0Other\0\b\b\b', 'latin1')]);
  const mixed = m.addShortcuts(theirs, [MK8]);
  check('what was there stays, byte for byte', mixed.subarray(0, theirs.length - 2).equals(theirs.subarray(0, -2)));
  check('the new one gets a free number', mixed.toString('latin1').includes('\x006\0\x02appid\0'));
  check('a damaged file is not touched', [throws(() => m.addShortcuts(theirs.subarray(0, 40), [MK8])), throws(() => m.addShortcuts(Buffer.concat([theirs, Buffer.from('x')]), [MK8])), throws(() => m.addShortcuts(Buffer.from('\0shortcuts\0\x07a\0\b\b', 'latin1'), [MK8]))], [true, true, true]);
}
{
  const id = m.shortcutId(MK8.key);
  check('the number has the highest bit on and does not change', id >= 0x80000000 && id <= 0xffffffff && id === m.shortcutId(MK8.key));
  check('steam://rungameid takes the number and the shortcut mark', m.runGameId(0x80000001), ((0x80000001n << 32n) | 0x02000000n).toString());
}

// ------------------------------------------------------------------ what Steam says about itself
{
  const vdf = '"users"\n{\n\t"76561190000000001"\n\t{\n\t\t"AccountName"\t\t"one"\n\t\t"PersonaName"\t\t"O \\"Um\\""\n\t\t"Timestamp"\t\t"10"\n\t}\n\t"76561190000000002"\n\t{\n\t\t"AccountName"\t\t"two"\n\t\t"PersonaName"\t\t"Dois"\n\t\t"Timestamp"\t\t"20"\n\t}\n}\n';
  check('accounts, the last used first', m.parseLoginUsers(vdf).map((u) => [u.id, u.name]), [['76561190000000002', 'Dois'], ['76561190000000001', 'O "Um"']]);
  check('its folder under userdata', m.accountOf('76561197960265729'), '1');
  check('registry values', m.parseReg('\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    c:/program files (x86)/steam\r\n    RunningAppID    REG_DWORD    0x1f\r\n'), { steampath: 'c:/program files (x86)/steam', runningappid: '31' });
  check('invitation links', ['https://s.team/remoteplay/connect/123?a=b', 'https://s.team.evil.com/x', 'http://s.team/x', 'https://s.team/"><script>', 'steam://run/1', null].map(m.isInviteLink), [true, false, false, false, false, false]);
  check('account numbers', ['76561190000000001', '7656119000000000', '86561190000000001', 76561190000000001].map(m.isSteamId), [true, false, false, false]);
}

// ------------------------------------------------------------------ getting ready
class PretendSteam {
  constructor(over = {}) {
    Object.assign(this, { dir: path.join(dir, `steam${Math.random()}`), running: true, user: '1000', signedIn: true, game: 0, calls: [] }, over);
    if (this.dir) fs.mkdirSync(path.join(this.dir, 'userdata'), { recursive: true });
  }
  get file() {
    return m.shortcutsFile(this.dir, this.user);
  }
  async info() {
    return { dir: this.dir, running: this.running, user: this.user, signedIn: this.running && this.signedIn, game: this.game, accounts: [] };
  }
  async close() {
    this.calls.push('close');
    if (!this.stuck) this.running = false;
  }
  start() {
    this.calls.push(`start:${fs.existsSync(this.file)}`);
    this.running = true;
    if (this.nextUser) this.user = this.nextUser;
  }
  run(id) {
    this.calls.push(`run:${id}`);
  }
}
const pretendTool = (ready = false) => ({ ready: () => ready, install: async () => { ready = true; }, command: () => ({ file: '', args: [] }) });
const mode = (steam, tool = pretendTool(), games = [MK8, SM3]) => new m.SteamMode(steam, tool, { games: () => games, changed: () => {}, stepMs: 1 });
{
  const steam = new PretendSteam();
  const mm = mode(steam);
  check('not known yet is not "no Steam"', mm.state(MK8), null);
  await sleep(10);
  check('installed, not prepared', mm.state(MK8), 'setup');
  check('what is missing', await mm.needs(MK8), { tool: true, shortcuts: true, restart: true });
  const stages = [];
  check('it gets ready', await mm.prepare(MK8, (s) => stages.push(s)), { ok: true });
  check('in order: program, close, list, open', stages, ['tool', 'closing', 'shortcuts', 'starting']);
  check('Steam was closed while the list was written', steam.calls, ['close', 'start:true']);
  check('every Wii U game went in at once', m.listShortcuts(fs.readFileSync(steam.file)).length, 2);
  check('ready', mm.state(MK8), 'ready');
  check('the second game needs nothing', await mm.needs(SM3), { tool: false, shortcuts: false, restart: false });
  mm.open(MK8);
  check('opened through Steam', steam.calls.at(-1), `run:${m.runGameId(m.shortcutId(MK8.key))}`);
}
{
  const none = mode(new PretendSteam({ dir: null }));
  none.state(MK8);
  await sleep(10);
  check('no Steam', none.state(MK8), 'none');
  const busy = new PretendSteam({ game: 440 });
  check('Steam is running another game: left alone', [await mode(busy).prepare(MK8, () => {}), busy.calls], [{ ok: false, code: 'steam-in-game' }, []]);
  const stuck = new PretendSteam({ stuck: true });
  check('Steam does not close: the list is not written', [await mode(stuck).prepare(MK8, () => {}), fs.existsSync(stuck.file)], [{ ok: false, code: 'steam-wont-close' }, false]);
  const odd = new PretendSteam();
  fs.mkdirSync(path.dirname(odd.file), { recursive: true });
  fs.writeFileSync(odd.file, 'not a vdf');
  check('a list it cannot read: Steam is not even closed', [await mode(odd).prepare(MK8, () => {}), odd.calls, fs.readFileSync(odd.file, 'utf8')], [{ ok: false, code: 'steam-setup' }, [], 'not a vdf']);
  const other = new PretendSteam({ nextUser: '2000' });
  const om = mode(other);
  check('another account signed in', await om.prepare(MK8, () => {}), { ok: false, code: 'steam-account' });
  check('trying again uses that one', [await om.prepare(MK8, () => {}), other.user], [{ ok: true }, '2000']);
  const had = new PretendSteam({ running: false });
  fs.mkdirSync(path.dirname(had.file), { recursive: true });
  fs.writeFileSync(had.file, EMPTY);
  await mode(had).prepare(MK8, () => {});
  check('the old list is kept beside it', fs.readFileSync(`${had.file}.capivarii-backup`).equals(EMPTY));
  check('Steam was closed: it is not asked to close', had.calls, ['start:true']);
  const bad = { ...pretendTool(), install: async () => { throw new Error('hash'); } };
  const bs = new PretendSteam();
  check('the program could not be downloaded: Steam is left alone', [await mode(bs, bad).prepare(MK8, () => {}), bs.calls], [{ ok: false, code: 'steam-tool' }, []]);
}

// ------------------------------------------------------------------ the download
{
  const body = Buffer.from('this is not the program');
  const server = http.createServer((_, res) => res.end(body)).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/x.zip`;
  const base = path.join(dir, 'tools');
  const message = (tool) => tool.install().then(() => 'ok', (e) => e.message);
  check('another file is refused', await message(new m.DownloadedTool(base, { build: '1', url, sha256: 'f'.repeat(64), bytes: 1000 })), 'not the build that was checked (SHA-256)');
  check('and never written', fs.existsSync(base), false);
  check('a bigger one is not even read', await message(new m.DownloadedTool(base, { build: '1', url, sha256: '', bytes: 5 })), 'bigger than the build that was checked');
  check('the right hash, but no program in it', (await message(new m.DownloadedTool(base, { build: '1', url, sha256: createHash('sha256').update(body).digest('hex'), bytes: 1000 }))) !== 'ok' && fs.readdirSync(base).length === 0);
  server.close();
}

// ------------------------------------------------------------------ invitations
const LUCAS = 'lucas000';
const GUI = 'gui00000';
const CAROL = 'carol000';
const S1 = '76561190000000011';
const S2 = '76561190000000012';
const stream = async (flags, linked = {}, players = [LUCAS, GUI, CAROL]) => {
  const log = path.join(dir, `log${Math.random()}`);
  fs.writeFileSync(log, '');
  const seen = { state: null, stages: [], trouble: [], log: () => fs.readFileSync(log, 'utf8').trim().split('\n') };
  const round = { id: 'round0001', host: LUCAS, players, out: [], game: { console: 'WiiU' } };
  seen.round = round;
  seen.host = new m.HostStream(round, {
    command: { file: process.execPath, args: [path.join(root, 'scripts', 'fake-rpw.cjs')], env: { ...process.env, FAKE_RPW: flags, FAKE_RPW_LOG: log } },
    me: LUCAS, steamId: (id) => linked[id] || null, retryMs: 20,
    update: (s) => { seen.state = s; seen.stages.push(s.stage); }, trouble: (c) => seen.trouble.push(c),
  });
  await until(() => seen.state && seen.state.stage !== 'inviting', 8000);
  return seen;
};
{
  const s = await stream('late');
  check('nobody linked an account: one link each', [Object.keys(s.state.links).sort(), new Set(Object.values(s.state.links)).size, s.state.stage], [[CAROL, GUI], 2, 'ready']);
  check('it waits for Steam to see the game', s.log(), ['friends', 'link', 'link', 'link', 'link']);
  await s.host.end();
  check('at the end the session is closed for everyone', s.log().slice(-2), ['end', 'quit']);
}
{
  const s = await stream(`join=40 friends=${S1},${S2}`, { [GUI]: S1, [CAROL]: S2 });
  check('everyone linked: invited in Steam', [s.state.sent.sort(), s.log().slice(1)], [[CAROL, GUI], [`invite ${S1}`, `invite ${S2}`]]);
  check('who came in is known', await until(() => s.state.joined.length === 2));
  s.host.sync({ ...s.round, out: [GUI] });
  check('leaving alone takes that person out', (await until(() => s.log().includes(`remove ${S1}`))) && (await until(() => s.state.joined.join() === CAROL)));
  await sleep(80);
  check('and does not invite them back', s.log().filter((l) => l === `invite ${S1}`).length, 1);
  await s.host.end();
}
{
  const s = await stream(`join=40 friends=${S2}`, { [GUI]: S1 });
  check('linked, but not a friend in Steam: a link', [s.state.sent, Object.keys(s.state.links).length], [[], 2]);
  check('guests without an account are told apart by their link', await until(() => s.state.joined.length === 2 && s.state.others === 0));
  await s.host.end();
  const r = await stream(`refuse-friends friends=${S1}`, { [GUI]: S1 }, [LUCAS, GUI]);
  check('Steam refuses the friend: a link instead', [r.state.stage, Object.keys(r.state.links)], ['ready', [GUI]]);
  await r.host.end();
  const u = await stream(`join=40 account=${S2}`, {});
  check('an account nobody linked, two people missing: counted, not guessed', await until(() => u.state.others >= 1 && !u.state.joined.length));
  await u.host.end();
  const w = await stream(`join=40 account=${S2}`, {}, [LUCAS, GUI]);
  check('one person missing: it is them', await until(() => w.state.joined.join() === GUI));
  await w.host.end();
  const q = await stream('', {});
  q.host.sync({ ...q.round, out: [CAROL] });
  check('an invitation nobody used is withdrawn', (await until(() => q.log().some((l) => l.startsWith('cancel 0 ')))) && !q.state.links[CAROL]);
  await q.host.end();
}
for (const [flag, code] of [['no-steam', 'steam-not-running'], ['methods-missing', 'methods-missing'], ['no-invites', 'refused']]) {
  const s = await stream(flag);
  check(`${flag}: the host does it by hand`, [s.state.stage, s.trouble[0]], ['manual', code]);
  await s.host.end();
}
{
  const p = new m.RemotePlay({ file: path.join(dir, 'nothing.exe'), args: [] }, {});
  check('the program is gone: an answer, not a crash', await p.start(), 'no-answer');
  const q = new m.RemotePlay({ file: process.execPath, args: [path.join(root, 'scripts', 'fake-rpw.cjs')], env: { ...process.env, FAKE_RPW: 'silent' } }, {});
  check('it says nothing: the wait ends', [await q.start(400), q.running], ['no-answer', false]);
}

fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(failed ? `\n${failed} FAILED` : '\nAll Steam checks passed.');
process.exit(failed ? 1 : 0);
