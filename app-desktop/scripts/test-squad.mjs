// The squad: its rules, the version comparison, and several apps playing against each other over a fake network that
// refuses what Tailscale refuses (nobody connects to a guest). Run: npm run test:squad
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-squad-'));
const entry = path.join(dir, 'entry.ts');
fs.writeFileSync(entry, ['src/shared/squad.ts', 'src/shared/players.ts', 'src/main/squad/engine.ts', 'src/main/squad/wire.ts'].map((f) => `export * from ${JSON.stringify(path.join(root, f))};`).join('\n'));
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'b.mjs'), logLevel: 'error' });
const m = await import(pathToFileURL(path.join(dir, 'b.mjs')).href);

let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && extra ? `  (${extra})` : ''}`);
  if (!cond) failed++;
};

// ------------------------------------------------------------------ a small world
const NAMES = { lucas: 'lucas000', heitor: 'heitor00', carol: 'carol000', gui: 'gui00000' };
const game = (console, title, titleId) => ({ key: m.gameKey({ console, title, titleId }), title, console, titleId });
const cap8 = { label: 'cap', max: 8, squad: true, source: null, by: null };
const cap4 = { ...cap8, max: 4 };
const solo = { label: 'solo', max: 1, squad: false, source: null, by: null };
const MK8 = game('Switch', 'Mario Kart 8 Deluxe', '0100152000022000');
const MKW = game('Wii', 'Mario Kart Wii', 'RMCE01');
const SLY = game('PS2', 'Sly Cooper and the Thievius Raccoonus', 'SCUS-97198');
const MK8U = game('WiiU', 'Mario Kart 8', 'AMKE01');
const stream4 = { label: 'stream', max: 4, squad: true, source: null, by: null };
const DSK = game('DS', 'Mario Kart DS', 'AMCE');

class World {
  now = 1_000_000;
  apps = {};
  cut = new Set();
  serial = 0;
  constructor(guests = ['gui']) {
    this.guests = guests;
  }
  isGuest(name) {
    return this.guests.includes(name);
  }
  /** a may open a connection to b. */
  reaches(a, b) {
    return a !== b && !this.isGuest(b) && !this.cut.has(a) && !this.cut.has(b) && !this.cut.has(`${a}>${b}`) && !!this.apps[a] && !!this.apps[b];
  }
  name(id) {
    return Object.keys(NAMES).find((n) => NAMES[n] === id);
  }
  add(name, library = [MK8, MKW, DSK], over = {}) {
    const world = this;
    const app = { name, library, emulator: 'ready', prepared: [], opened: [], closed: 0, labels: [], steam: 'none', steamId: null, setups: 0, streams: 0, ...over };
    // Everything goes through JSON and the parsers, as it does on the network.
    const wire = (parse, msg) => parse(JSON.parse(JSON.stringify({ v: m.SQUAD_PROTO, ...msg })));
    app.engine = new m.SquadEngine({
      now: () => world.now,
      newId: () => `id${String(++world.serial).padStart(8, '0')}`,
      me: () => ({ id: NAMES[name], name: name[0].toUpperCase() + name.slice(1), avatar: null }),
      reach: () => Object.keys(world.apps).filter((o) => world.reaches(name, o)).map((o) => NAMES[o]),
      isGuest: (id) => world.isGuest(world.name(id)),
      guestOf: () => world.isGuest(name),
      push: (id, msg) => {
        const to = world.name(id);
        if (!world.reaches(to, name)) return false; // down the stream *they* opened
        world.queue.push(() => world.apps[to]?.engine.receiveDown(NAMES[name], wire(m.parseDown, msg)));
        return true;
      },
      post: async (id, msg) => {
        const to = world.name(id);
        if (world.isGuest(to)) throw new Error(`${name} tried to connect to a guest`);
        if (!world.reaches(name, to)) return { ok: false, code: 'unreachable' };
        return world.apps[to].engine.receive(NAMES[name], wire(m.parseUp, msg));
      },
      copies: (games) => Object.fromEntries(games.map((g) => {
        const mine = app.library.find((x) => m.sameGame(x, g));
        return [g.key, { have: !!mine, code: mine?.titleId ?? null, revision: null, emulator: app.emulator, percent: app.emulator === 'downloading' ? 64 : 0, steam: mine && g.console === 'WiiU' ? app.steam : null }];
      })),
      prepare: () => { app.prepared.push(1); app.emulator = 'downloading'; },
      open: async (round, asHost) => { app.opened.push(asHost ? 'host' : 'join'); return app.openFails ? { ok: false, code: 'eden-open' } : { ok: true, room: { id: 'room000001', port: 24872 } }; },
      setup: async () => { app.setups++; if (app.setupCode) return { ok: false, code: app.setupCode }; app.steam = 'ready'; return { ok: true }; },
      stream: () => { app.streams++; },
      steamId: () => app.steamId,
      close: async () => { app.closed++; },
      label: (g, c, by) => app.labels.push({ g, c, by }),
      changed: () => {},
    });
    world.apps[name] = app;
    return app.engine;
  }
  queue = [];
  async flush() {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setImmediate(r));
      const todo = this.queue.splice(0);
      if (!todo.length && i > 3) return;
      todo.forEach((f) => f());
    }
  }
  /** Time goes by; open connections keep pinging. */
  async pass(seconds) {
    for (let s = 0; s < seconds; s++) {
      this.now += 1000;
      for (const a of Object.keys(this.apps)) for (const b of Object.keys(this.apps)) if (this.reaches(a, b)) { this.apps[a].engine.hear(NAMES[b]); this.apps[b].engine.hear(NAMES[a]); }
      for (const [n, a] of Object.entries(this.apps)) if (!this.cut.has(n)) a.engine.tick();
      await this.flush();
    }
  }
  async bring(host, ...others) {
    for (const o of others) {
      const r = await this.apps[host].engine.invite(NAMES[o], o);
      if (!r.ok) throw new Error(`invite ${o}: ${r.code}`);
      await this.flush();
      const inv = this.apps[o].engine.invites[0];
      const a = await this.apps[o].engine.accept(inv.squad);
      if (!a.ok) throw new Error(`accept ${o}: ${a.code}`);
      await this.flush();
    }
    await this.pass(2);
  }
}
const full = async (guests) => {
  const w = new World(guests);
  for (const n of ['lucas', 'heitor', 'carol', 'gui']) w.add(n);
  await w.bring('lucas', 'heitor', 'carol', 'gui');
  return w;
};
const same = (w, names) => new Set(names.map((n) => JSON.stringify({ ...w.apps[n].engine.mine, reports: 0 }))).size === 1;
const ALL = ['lucas', 'heitor', 'carol', 'gui'];

// ------------------------------------------------------------------ invitations
{
  const w = new World();
  const lucas = w.add('lucas');
  const heitor = w.add('heitor');
  const gui = w.add('gui');
  await lucas.invite(NAMES.heitor, 'Heitor');
  await w.flush();
  check('an invitation puts nobody in the squad', heitor.mine === null && heitor.invites.length === 1 && lucas.mine.members.length === 1);
  check('the invitation says who called', heitor.invites[0].leader === 'Lucas' && heitor.invites[0].count === 1);
  await heitor.accept(heitor.invites[0].squad);
  await w.flush();
  check('accepting enters', heitor.mine?.members.length === 2 && lucas.mine.members.length === 2 && heitor.invites.length === 0);
  check('whoever made it leads and runs it', heitor.mine.leader === NAMES.lucas && heitor.mine.authority === NAMES.lucas);
  await lucas.invite(NAMES.gui, 'Gui');
  await w.flush();
  await gui.decline(gui.invites[0].squad);
  await w.flush();
  check('declining is told to the squad', lucas.notice?.kind === 'declined' && !lucas.mine.invited.length && gui.mine === null);
  await heitor.invite(NAMES.gui, 'Gui');
  await w.flush();
  check('anyone in the squad can call, guests too', gui.invites.length === 1);
  await w.pass(121);
  check('an invitation is gone after 2 minutes', gui.invites.length === 0 && !lucas.mine.invited.length);
  const late = lucas.receive(NAMES.gui, { t: 'cmd', squad: lucas.mine.id, cmd: { type: 'accept', name: 'Gui', avatar: null } });
  check('and cannot be accepted any more', !late.ok && late.code === 'no-invite');
  check('nobody enters uninvited', !lucas.receive('stranger0', { t: 'cmd', squad: lucas.mine.id, cmd: { type: 'accept', name: 'X', avatar: null } }).ok);
  w.cut.add('gui');
  const off = await lucas.invite(NAMES.gui, 'Gui');
  check('calling someone who is offline says so', !off.ok && off.code === 'offline');
}
{
  const w = new World();
  const lucas = w.add('lucas');
  const heitor = w.add('heitor');
  const carol = w.add('carol');
  await w.bring('lucas', 'heitor');
  await carol.ask(lucas.mine.id, NAMES.lucas);
  await w.flush();
  check('asking to come in reaches the leader', lucas.mine.asking[0]?.id === NAMES.carol);
  check('only the leader answers', !(await heitor.command({ type: 'answer', id: NAMES.carol, ok: true })).ok);
  await lucas.command({ type: 'answer', id: NAMES.carol, ok: true });
  await w.pass(1);
  check('a yes brings them in without another question', carol.mine?.members.length === 3);
}

// ------------------------------------------------------------------ leadership
{
  const w = await full();
  const { lucas, heitor, gui } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  check('four people see the same squad', same(w, ALL) && lucas.mine.members.length === 4);
  check('the guest is marked', gui.mine.members.find((x) => x.id === NAMES.gui).guest && !gui.mine.members.find((x) => x.id === NAMES.heitor).guest);
  check('who does not lead cannot pass the crown', !(await heitor.command({ type: 'leader-transfer', to: NAMES.heitor })).ok);
  await lucas.command({ type: 'leader-transfer', to: NAMES.gui });
  await w.flush();
  check('a guest can lead', gui.mine.leader === NAMES.gui && gui.notice?.kind === 'leader');
  check('and the squad is still run by a member', gui.mine.authority === NAMES.lucas);
  await gui.command({ type: 'suggest', game: MK8, players: cap8 });
  await w.pass(2);
  check('the host is a member everybody reaches', m.pickHost(gui.mine, MK8, gui.mine.members.map((x) => x.id)) === NAMES.lucas);
  w.apps.lucas.library = [];
  await w.pass(2);
  const host = m.pickHost(gui.mine, MK8, [NAMES.heitor, NAMES.carol, NAMES.gui]);
  check('another member hosts when the first cannot', host === NAMES.heitor || host === NAMES.carol);
  w.cut.add('gui>heitor');
  w.cut.add('gui>carol');
  await w.pass(2);
  check('a member the guest cannot reach does not host', m.pickHost(gui.mine, MK8, [NAMES.heitor, NAMES.carol, NAMES.gui]) === null);
}
{
  const w = await full();
  const { lucas, heitor, carol, gui } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  await lucas.leave();
  await w.pass(2);
  check('the one who ran it left: another member runs and leads', lucas.mine === null && same(w, ['heitor', 'carol', 'gui']) && !gui.mine.members.find((x) => x.id === gui.mine.authority).guest && gui.mine.leader === gui.mine.authority);
  const heir = w.name(gui.mine.authority);
  const other = heir === 'heitor' ? 'carol' : 'heitor';
  w.cut.add(heir);
  await w.pass(16);
  check('the one who ran it vanished: the next member takes over', w.apps[other].engine.mine?.authority === NAMES[other] && gui.mine?.authority === NAMES[other], JSON.stringify(gui.mine?.members));
  w.cut.delete(heir);
  w.apps[other].engine.connected(NAMES[heir]);
  await w.pass(3);
  check('coming back does not need an invitation', w.apps[heir].engine.mine?.members.length === 3 && same(w, [heir, other, 'gui']));
  await w.apps[heir].engine.leave();
  await w.flush();
  await w.apps[other].engine.leave();
  await w.flush();
  check('only guests left: the squad ends and says why', gui.mine === null && gui.notice?.reason === 'no-member');
  void heitor; void carol;
}
{
  const w = await full();
  w.cut.add('carol');
  await w.pass(22);
  check('someone who dropped leaves the list', w.apps.lucas.engine.mine.members.length === 3);
}
{
  const w = new World();
  const lucas = w.add('lucas');
  w.add('heitor');
  const gui = w.add('gui');
  await gui.invite(NAMES.lucas, 'Lucas');
  await w.flush();
  check('a guest calls: the member gets a normal invitation', lucas.invites[0]?.leader === 'Gui' && lucas.mine === null);
  check('and the guest already leads the squad', gui.mine?.leader === NAMES.gui && gui.mine.authority === NAMES.lucas);
  await lucas.accept(lucas.invites[0].squad);
  await w.pass(1);
  check('the member enters a squad led by the guest', lucas.mine?.leader === NAMES.gui && same(w, ['lucas', 'gui']));
  const w2 = new World();
  const l2 = w2.add('lucas');
  const g2 = w2.add('gui');
  await g2.invite(NAMES.lucas, 'Lucas');
  await w2.flush();
  await l2.decline(l2.invites[0].squad);
  await w2.flush();
  check('the member says no: the guest is told', g2.mine === null && g2.notice?.reason === 'declined');
}

// ------------------------------------------------------------------ voting
{
  const w = await full();
  const { lucas, heitor, carol, gui } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  await lucas.command({ type: 'suggest', game: MK8, players: cap8 });
  await heitor.command({ type: 'suggest', game: MKW, players: cap4 });
  await gui.command({ type: 'suggest', game: SLY, players: solo });
  await w.flush();
  check('suggesting is voting', carol.mine.suggestions.find((s) => s.game.key === MK8.key).votes[0] === NAMES.lucas);
  check('the same game is not suggested twice', !(await carol.command({ type: 'suggest', game: MK8, players: cap8 })).ok);
  check('a one-player game takes no vote', !(await carol.command({ type: 'vote', key: SLY.key })).ok && carol.mine.suggestions.find((s) => s.game.key === SLY.key).votes.length === 0);
  await carol.command({ type: 'vote', key: MK8.key });
  await gui.command({ type: 'vote', key: MK8.key });
  await gui.command({ type: 'vote', key: MKW.key });
  await w.flush();
  const votes = (k) => lucas.mine.suggestions.find((s) => s.game.key === k).votes.length;
  check('one vote each: voting again moves it', votes(MK8.key) === 2 && votes(MKW.key) === 2 && same(w, ALL));
  check('a tie goes to the first suggested', m.topSuggestion(lucas.mine).game.key === MK8.key);
  await carol.command({ type: 'vote', key: MKW.key });
  await w.flush();
  check('the most voted', m.topSuggestion(gui.mine).game.key === MKW.key);
  check('only the leader opens', (await heitor.command({ type: 'countdown-start', key: MK8.key, without: [] })).code === 'not-leader');
  await gui.command({ type: 'label-correction', game: SLY, correction: { label: 'solo', max: 1 } });
  await w.flush();
  check('a label correction reaches everyone else', w.apps.lucas.labels[0]?.by === 'Gui' && w.apps.carol.labels.length === 1 && w.apps.gui.labels.length === 0);
}

// ------------------------------------------------------------------ opening a game
{
  const w = await full();
  const { lucas, heitor, carol, gui } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  await lucas.command({ type: 'suggest', game: MK8, players: cap8 });
  await lucas.command({ type: 'leader-transfer', to: NAMES.gui });
  await w.pass(2);
  await gui.command({ type: 'countdown-start', key: MK8.key, without: [] });
  await w.pass(1);
  const seen = [];
  for (let i = 0; i < 4; i++) {
    seen.push(ALL.map((n) => w.apps[n].engine.mine.round.left).join(''));
    if (i < 3) await w.pass(1);
  }
  check('3, 2, 1, 0 on every screen', seen.join(' ') === '3333 2222 1111 0000', seen.join(' '));
  check('nothing opens during the countdown', ALL.every((n) => !w.apps[n].opened.length));
  await w.pass(3);
  check('a member hosts, the others join, once', w.apps.lucas.opened.join() === 'host' && ['heitor', 'carol', 'gui'].every((n) => w.apps[n].opened.join() === 'join'));
  check('everyone is playing', gui.mine.round.phase === 'playing' && gui.mine.round.host === NAMES.lucas);
  check('only the leader closes for everyone', !(await lucas.command({ type: 'exit-all' })).ok);
  carol.gameClosed();
  await w.pass(1);
  check('one leaves the game: the others go on', gui.mine.round.out.join() === NAMES.carol && !w.apps.heitor.closed);
  await gui.command({ type: 'exit-all' });
  await w.pass(2);
  check('"Sair com todos" saves and closes on each PC still playing', w.apps.lucas.closed === 1 && w.apps.heitor.closed === 1 && w.apps.gui.closed === 1 && w.apps.carol.closed === 0);
  check('then the squad is back, whole', heitor.mine.round === null && heitor.mine.members.length === 4);
}
{
  const w = await full();
  const { lucas, heitor, carol } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  await lucas.command({ type: 'suggest', game: MK8, players: cap8 });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: MK8.key, without: [] });
  await w.pass(2);
  await carol.command({ type: 'countdown-cancel' });
  await w.pass(5);
  check('anyone cancels the countdown', heitor.mine.round === null && heitor.mine.problem?.kind === 'canceled' && heitor.mine.problem.who[0] === NAMES.carol && !w.apps.heitor.opened.length);
  await lucas.command({ type: 'countdown-start', key: MK8.key, without: [] });
  await w.pass(3);
  w.apps.lucas.openFails = true;
  await w.pass(4);
  check('the host could not open: nobody is left waiting', carol.mine.round === null && carol.mine.problem?.kind === 'launch' && !w.apps.carol.opened.length);
}

// ------------------------------------------------------------------ checks before the countdown
{
  const w = await full();
  const { lucas, heitor } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  w.apps.carol.library = [MKW];
  await lucas.command({ type: 'suggest', game: MK8, players: cap8 });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: MK8.key, without: [] });
  await w.flush();
  check('someone does not have the game: everyone sees who', heitor.mine.problem?.kind === 'missing' && heitor.mine.problem.who.join() === NAMES.carol && !heitor.mine.round);
  await lucas.command({ type: 'countdown-start', key: MK8.key, without: [NAMES.carol] });
  await w.pass(7);
  check('"Abrir sem a Carol" opens for the rest', w.apps.heitor.opened.length === 1 && !w.apps.carol.opened.length && heitor.mine.members.length === 4);
}
{
  const w = await full();
  const { lucas, gui } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  w.apps.heitor.library = [game('Wii', 'Mario Kart Wii', 'RMCP01')];
  await lucas.command({ type: 'suggest', game: MKW, players: cap4 });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: MKW.key, without: [] });
  await w.flush();
  const p = gui.mine.problem;
  check('another region is a different version, not a missing game', p?.kind === 'version' && p.who.join() === NAMES.heitor);
  check('grouped by region, the odd one last', p.groups.map((g) => `${g.region}${g.who.length}`).join() === 'usa3,europe1');
}
{
  const w = await full();
  const { lucas, heitor } = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  w.apps.carol.emulator = 'missing';
  await lucas.command({ type: 'suggest', game: MKW, players: cap4 });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: MKW.key, without: [] });
  await w.pass(4);
  check('a missing emulator downloads by itself, once', w.apps.carol.prepared.length === 1);
  check('the countdown waits and shows how far it is', heitor.mine.round.phase === 'waiting' && heitor.mine.reports[NAMES.carol].games[MKW.key].percent === 64);
  w.apps.carol.emulator = 'ready';
  await w.pass(2);
  check('then it starts', heitor.mine.round.phase === 'countdown');
}
{
  const w = await full();
  const lucas = w.apps.lucas.engine;
  await lucas.command({ type: 'suggest', game: DSK, players: { label: 'wifi', max: 8, squad: true, source: null, by: null } });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: DSK.key, without: [] });
  check('DS with a guest and more people: said before the countdown', lucas.mine.problem?.kind === 'guests' && lucas.mine.problem.who.join() === NAMES.gui);
  await lucas.command({ type: 'countdown-start', key: DSK.key, without: [NAMES.heitor, NAMES.carol] });
  check('a guest and the host alone can', lucas.mine.round?.phase === 'waiting');
  await lucas.command({ type: 'countdown-cancel' });
  await lucas.command({ type: 'suggest', game: MKW, players: { ...cap4, max: 2 } });
  await w.pass(2);
  await lucas.command({ type: 'countdown-start', key: MKW.key, without: [] });
  check('more people than the game takes', lucas.mine.problem?.kind === 'too-many' && lucas.mine.problem.max === 2);
}

// ------------------------------------------------------------------ Wii U: everyone on the host's screen
const wiiu = async (over) => {
  const w = await full();
  for (const n of ALL) Object.assign(w.apps[n], { library: [], emulator: 'missing', ...over[n] });
  const e = Object.fromEntries(ALL.map((n) => [n, w.apps[n].engine]));
  const by = ALL.find((n) => over[n]?.library?.length);
  await e[by].command({ type: 'suggest', game: MK8U, players: stream4 });
  await w.pass(2);
  return { w, e, look: () => m.checkGame(e.gui.mine, MK8U, stream4), open: (without = []) => e.lucas.command({ type: 'countdown-start', key: MK8U.key, without }) };
};
{
  const { w, e, look, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'ready', steam: 'ready' } });
  const c = look();
  check('Wii U: only the host needs the game and Cemu', c.host === NAMES.heitor && !c.missing.length && !c.emulator.length && !c.guests.length && !c.groups.length && !c.steam.length);
  check('four at most', c.max === 4);
  await open();
  await w.pass(7);
  check('only the host opens the game', w.apps.heitor.opened.join() === 'host' && ['lucas', 'carol', 'gui'].every((n) => !w.apps[n].opened.length && !w.apps[n].prepared.length));
  check('the others are waiting for an invitation', e.gui.mine.round.phase === 'playing' && e.gui.mine.round.stream.stage === 'inviting' && w.apps.heitor.streams > 0 && !w.apps.gui.streams);
  const link = 'https://s.team/remoteplay/connect/1';
  const news = { stage: 'ready', links: { [NAMES.gui]: link, [NAMES.carol]: 'https://evil.example/x' }, sent: [NAMES.lucas], joined: [NAMES.lucas], others: 0 };
  check('only the host says who came in', !(await e.gui.command({ type: 'stream', round: e.gui.mine.round.id, stream: news })).ok);
  await e.heitor.command({ type: 'stream', round: e.heitor.mine.round.id, stream: news });
  await w.flush();
  check('the link reaches the guest, and only a link of Steam does', e.gui.mine.round.stream.links[NAMES.gui] === link && !e.gui.mine.round.stream.links[NAMES.carol] && e.carol.mine.round.stream.joined.join() === NAMES.lucas);
  await e.gui.command({ type: 'out', round: e.gui.mine.round.id });
  await w.pass(1);
  check('"Sair sozinho" takes only that person out', e.heitor.mine.round.phase === 'playing' && e.heitor.mine.round.out.join() === NAMES.gui && !w.apps.heitor.closed);
  await e.lucas.command({ type: 'exit-all' });
  await w.pass(2);
  check('"Sair com todos" closes the game on the host only', w.apps.heitor.closed === 1 && ['lucas', 'carol', 'gui'].every((n) => !w.apps[n].closed) && ALL.every((n) => e[n].mine.round === null && e[n].mine.members.length === 4));
}
{
  const { w, e, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'ready', steam: 'ready' } });
  await open();
  await w.pass(7);
  e.heitor.gameClosed();
  await w.pass(1);
  check('the host closed the game: it is over for everyone', ALL.every((n) => e[n].mine.round === null));
}
{
  const { w, e, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'ready', steam: 'ready' } });
  await open();
  await w.pass(7);
  w.cut.add('heitor');
  await w.pass(22);
  check('the host vanished: nobody is left watching nothing', e.gui.mine.round === null && e.gui.mine.members.length === 3);
}
{
  const { w, e, look, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'ready', steam: 'none' } });
  check('the host has no Steam: known before the vote ends', look().host === null && look().steam.join() === NAMES.heitor);
  await open();
  check('and it does not open', e.lucas.mine.problem?.kind === 'steam' && e.lucas.mine.problem.who.join() === NAMES.heitor && !e.lucas.mine.round);
  Object.assign(w.apps.carol, { library: [MK8U], emulator: 'ready', steam: 'setup' });
  await w.pass(2);
  check('another member with Steam hosts instead', look().host === NAMES.carol && !look().steam.length);
}
{
  const { e, look, open } = await wiiu({ gui: { library: [MK8U], emulator: 'ready', steam: 'ready' } });
  check('a guest never hosts, not even with the game and Steam', look().host === null && !look().steam.length);
  await open();
  check('and everyone hears why', e.lucas.mine.problem?.kind === 'no-host');
}
{
  const { w, e, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'missing', steam: 'setup' } });
  await open();
  await w.pass(3);
  check('first Cemu, and only on the host', w.apps.heitor.prepared.length === 1 && !w.apps.heitor.setups && !w.apps.gui.prepared.length && e.gui.mine.round.phase === 'waiting');
  w.apps.heitor.emulator = 'ready';
  await w.pass(3);
  check('then Steam, once, and the countdown starts', w.apps.heitor.setups === 1 && e.gui.mine.round.phase === 'countdown');
}
for (const [code, kind] of [['canceled', 'canceled'], ['steam-login', 'launch']]) {
  const { w, e, open } = await wiiu({ heitor: { library: [MK8U], emulator: 'ready', steam: 'setup', setupCode: code } });
  await open();
  await w.pass(3);
  check(`Steam was not prepared (${code}): nobody waits`, e.gui.mine.round === null && e.gui.mine.problem?.kind === kind && !w.apps.heitor.opened.length);
}
{
  const { e } = await wiiu({ lucas: { library: [MK8U], emulator: 'ready', steam: 'ready' }, gui: { steamId: '76561190000000011' }, carol: { steamId: 'hello' } });
  check('a linked Steam account reaches the host, nonsense does not', e.lucas.mine.reports[NAMES.gui].steamId === '76561190000000011' && e.lucas.mine.reports[NAMES.carol].steamId === null);
}

// ------------------------------------------------------------------ versions
const copy = (code, revision = null) => ({ have: true, code, revision, emulator: 'ready', percent: 0 });
check('same disc', m.compareCopies('Wii', copy('RMCE01', 0), copy('RMCE01', 0)) === 'same');
check('another revision is another version', m.compareCopies('Wii', copy('RMCE01', 0), copy('RMCE01', 1)) === 'different');
check('another region', m.compareCopies('Wii', copy('RMCE01'), copy('RMCP01')) === 'different');
check('a serial written in two ways is the same', m.compareCopies('PS2', copy('SLUS-20312'), copy('SLUS_203.12')) === 'same');
check('a file that does not say is not "different"', m.compareCopies('PSP', copy(null), copy('ULUS10391')) === 'unknown');
check('regions', ['RMCE01', 'RMCP01', 'RMCJ01'].map((c) => m.regionOf('Wii', c)).join() === 'usa,europe,japan' && m.regionOf('PSP', 'ULES00001') === 'europe' && m.regionOf('Switch', '0100152000022000') === null);
check('same game, two regions', m.sameGame({ console: 'PS2', title: 'Sly Cooper', titleId: 'SCUS-97198' }, { console: 'PS2', title: 'Sly Cooper (Europe)', titleId: 'SCES-50917' }));
check('two games are not one', !m.sameGame(MKW, game('Wii', 'Super Smash Bros. Brawl', 'RSBE01')) && !m.sameGame(MKW, { ...MKW, console: 'GameCube' }));

// ------------------------------------------------------------------ hostile messages
{
  const st = m.newSquad('squad0001', { id: NAMES.lucas, name: 'Lucas', guest: false });
  check('a snapshot survives the trip', JSON.stringify(m.parseState(JSON.parse(JSON.stringify(st)))) === JSON.stringify(st));
  check('another protocol version is refused', m.parseUp({ v: 1, t: 'cmd', squad: 'squad0001', cmd: { type: 'leave' } }) === null);
  check('a game with a path is only its title', JSON.stringify(m.parseCommand({ type: 'suggest', game: { ...MK8, romPath: 'C:\\x.exe', args: ['-x'] }, players: cap8 })).includes('x.exe') === false);
  check('nonsense is refused', [null, 1, {}, { type: 'vote' }, { type: 'countdown-start' }, { type: 'boom' }].every((x) => m.parseCommand(x) === null));
  const two = { ...st, members: [...st.members, { id: NAMES.gui, name: 'Gui', guest: true }] };
  check('a guest cannot take the squad over', !m.acceptsSnapshot(two, { ...two, epoch: 2, authority: NAMES.gui }, NAMES.gui));
  check('nobody speaks for the one who runs it', !m.acceptsSnapshot(two, { ...two, rev: 99 }, NAMES.gui));
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nAll squad tests passed.');
process.exit(failed ? 1 : 0);
