// The squad in the running app: the engine (engine.ts) wired to the network, the library, the emulators and the
// window. The renderer sees SquadView and sends SquadAction; both are defined in shared/squadView.ts.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { RomItem } from '../library/scanner.js';
import type { Storage } from '../library/storage.js';
import type { OnlineService } from '../online/service.js';
import { EmulatorManager } from '../emulators/manager.js';
import { EmulatorDownloader } from '../emulators/downloader.js';
import { cemuArgs } from '../emulators/cemuConfig.js';
import { WindowsSteam } from '../steam/client.js';
import { LinuxSteam } from '../steam/linuxClient.js';
import { FakeSteam, FakeTool } from '../steam/fakeSteam.js';
import { HostStream } from '../steam/hostStream.js';
import { SteamMode } from '../steam/mode.js';
import { DownloadedTool } from '../steam/remotePlay.js';
import type { SteamGame } from '../steam/shortcuts.js';
import { capabilityOf, codeOf, gameKey, playsOnHost, type PlayerCorrection } from '../../shared/players.js';
import { checkGame, memberOf, sameGame, SQUAD_PROTO, type CopyReport, type EmulatorState, type Round, type SquadGame } from '../../shared/squad.js';
import type { ExitAsk, RoundScreen, SquadView, SteamSetup } from '../../shared/squadView.js';
import { cleanAvatar } from '../online/guard.js';
import { SquadEngine, type Reply } from './engine.js';

export interface SquadServiceDeps {
  online: OnlineService;
  storage: Storage;
  library: () => RomItem[];
  receiveLabel: (game: SquadGame, correction: PlayerCorrection, by: string) => void;
  send: (channel: string, payload?: unknown) => void;
  /** Bring the window back in front of the emulator, or out of its way. */
  window: { front(): void; back(): void; hidden(): boolean };
  notify: (leader: string) => void;
}


export class SquadService {
  readonly engine: SquadEngine;
  private readonly id = randomBytes(8).toString('hex');
  private timer: NodeJS.Timeout;
  private emitTimer: NodeJS.Timeout | null = null;
  private emulators: { at: number; found: Record<string, boolean> } = { at: 0, found: {} };
  private downloads = new Map<string, { state: EmulatorState; percent: number; at: number }>();
  private screen: RoundScreen | null = null;
  private ask: { data: ExitAsk; answer: (ok: boolean) => void } | null = null;
  private told = new Set<string>();
  private leavingGame: Promise<boolean> | null = null;
  private setup: { round: string; data: SteamSetup; answer: ((ok: boolean) => void) | null } | null = null;
  /** The invitations of the game on this PC's screen. */
  private stream: { round: string; host: HostStream | null } | null = null;

  constructor(private readonly deps: SquadServiceDeps) {
    const { online } = deps;
    this.engine = new SquadEngine({
      now: () => Date.now(),
      newId: () => randomBytes(8).toString('hex'),
      me: () => {
        const p = deps.storage.getConfig().profile;
        return { id: this.id, name: (p.name || 'Jogador').slice(0, 32), avatar: cleanAvatar(p.avatarDataUrl) };
      },
      reach: () => online.net?.reach() || [],
      isGuest: (id) => {
        const f = online.friendBySquadId(id);
        return !!f && f.guest;
      },
      guestOf: (id) => online.isGuestOf(id),
      push: (id, msg) => online.net?.push(id, msg) ?? false,
      post: (id, msg) => online.net?.post(id, msg) ?? Promise.resolve({ ok: false, code: 'unreachable' }),
      copies: (games) => Object.fromEntries(games.flatMap((g) => (this.copyOf(g) ? [[g.key, this.copyOf(g)!]] : []))),
      prepare: (game) => void this.download(game.console),
      setup: (round) => this.setupSteam(round),
      stream: (round) => this.follow(round),
      steamId: () => deps.storage.getConfig().profile.steam?.id || null,
      open: (round, asHost) => (playsOnHost(round.game.console) ? this.openThroughSteam(round) : this.open(round, asHost)),
      close: () => this.exitGame().then(() => undefined),
      label: (game, correction, by) => deps.receiveLabel(game, correction as PlayerCorrection, by),
      changed: () => this.changed(),
    });
    online.attachSquad({
      me: this.id,
      publicSquad: () => {
        const s = this.engine.mine;
        return s ? { id: s.id, authority: s.authority, leader: memberOf(s, s.leader)?.name || '', leads: s.leader === this.id, count: s.members.length } : null;
      },
      onStream: (id) => this.engine.connected(id),
      onUp: (id, msg) => this.engine.receive(id, msg),
      onDown: (id, msg) => this.engine.receiveDown(id, msg),
    });
    this.timer = setInterval(() => this.engine.tick(), 1000);
  }

  async stop() {
    clearInterval(this.timer);
    if (this.engine.mine) await Promise.race([this.engine.leave(), new Promise((r) => setTimeout(r, 500))]);
  }

  // ------------------------------------------------------------------ view

  view(): SquadView {
    const { online } = this.deps;
    const s = this.engine.mine;
    const active = this.playing;
    const faces: Record<string, string> = { ...this.engine.faces };
    for (const m of s?.members || []) {
      const face = online.friendBySquadId(m.id)?.presence?.avatar;
      if (face) faces[m.id] = face;
    }
    return {
      me: this.id,
      state: s,
      faces,
      invites: this.engine.invites.map((i) => ({ squad: i.squad, leader: i.leader, names: i.names, count: i.count, left: Math.max(0, 120 - Math.floor((Date.now() - i.since) / 1000)) })),
      asked: this.engine.askedSquad,
      notice: this.engine.notice,
      checks: Object.fromEntries((s?.suggestions || []).map((g) => [g.game.key, checkGame(s!, g.game, g.players)])),
      screen: this.screen,
      playing: active ? { title: active.title, console: active.console, save: capabilityOf(active.console).save } : null,
      ask: this.ask?.data || null,
      steamSetup: this.setup?.data || null,
    };
  }

  private changed() {
    const round = this.engine.mine?.round;
    if (!round || round.id !== this.screen?.round) this.screen = null;
    // Someone canceled while this PC was asking.
    if (this.setup && round?.id !== this.setup.round) this.answerSetup(false);
    for (const i of this.engine.invites) {
      const key = `${i.squad}:${i.at}`;
      if (this.told.has(key)) continue;
      this.told.add(key);
      if (this.deps.window.hidden()) this.deps.notify(i.leader);
    }
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.deps.send('squad:update', this.view());
    }, 30);
  }

  // ------------------------------------------------------------------ games on this PC

  private find(game: SquadGame): RomItem | null {
    const same = this.deps.library().filter((r) => sameGame({ console: r.console, title: r.displayName, titleId: codeOf(r) }, game));
    return same.find((r) => this.gameOf(r).key === game.key) || same[0] || null;
  }

  private gameOf(rom: RomItem): SquadGame {
    const titleId = codeOf(rom);
    const title = this.deps.storage.getConfig().settings.customTitles?.[rom.id] || rom.displayName;
    return { key: gameKey({ console: rom.console, title: rom.displayName, titleId }), title: title.slice(0, 120), console: rom.console, titleId };
  }

  private emulatorState(console: string): { state: EmulatorState; percent: number } {
    const job = this.downloads.get(console === 'Wii' ? 'GameCube' : console);
    if (job?.state === 'downloading') return job;
    if (this.deps.online.testNet) return { state: 'ready', percent: 0 };
    if (Date.now() - this.emulators.at > 4000) {
      const all = EmulatorManager.detectAll(this.deps.storage.getConfig().settings.customEmulatorPaths);
      this.emulators = { at: Date.now(), found: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.isInstalled])) };
    }
    if (this.emulators.found[console]) return { state: 'ready', percent: 0 };
    // Without a download (Eden on Windows) there is nothing to wait for. A failed one may be tried again.
    if (!EmulatorDownloader.canDownload(console) || (job?.state === 'failed' && Date.now() - job.at < 30_000)) return { state: 'failed', percent: 0 };
    return { state: 'missing', percent: 0 };
  }

  /** null: this PC does not know yet. */
  private copyOf(game: SquadGame): CopyReport | null {
    const rom = this.find(game);
    const { state, percent } = this.emulatorState(game.console);
    const needsSteam = !!rom && playsOnHost(game.console);
    const steam = needsSteam ? this.steam.state(this.steamGame(rom)) : null;
    if (needsSteam && !steam) return null;
    return { have: !!rom, code: rom ? codeOf(rom) : null, revision: rom?.revision ?? null, emulator: state, percent, steam };
  }

  // ------------------------------------------------------------------ Modo Steam: the game on the host's screen

  private steamMode: SteamMode | null = null;
  private get steam(): SteamMode {
    if (this.steamMode) return this.steamMode;
    const deps = {
      games: () => this.deps.library().filter((r) => playsOnHost(r.console) && r.players?.label !== 'solo').flatMap((r) => this.steamGame(r) || []),
      changed: () => this.engine.report(),
    };
    if (__CAPIVARII_DEV__ && this.deps.online.testNet) {
      const dir = process.env.CAPIVARII_FAKE_STEAM || null;
      return (this.steamMode = new SteamMode(new FakeSteam(dir), new FakeTool(dir || '', process.env.CAPIVARII_FAKE_RPW || ''), deps));
    }
    return (this.steamMode = new SteamMode(process.platform === 'linux' ? new LinuxSteam() : new WindowsSteam(), new DownloadedTool(path.join(EmulatorDownloader.getBaseDir(), '..', 'tools')), deps));
  }

  steamAccounts() {
    return this.steam.accounts();
  }

  private steamGame(rom: RomItem): SteamGame | null {
    const exe = this.deps.online.testNet ? 'C:\\Cemu\\Cemu.exe' : EmulatorManager.detectCemu(this.deps.storage.getConfig().settings.customEmulatorPaths.WiiU).executablePath;
    const { key, title } = this.gameOf(rom);
    return exe ? { key, title, exe, args: cemuArgs(rom.filePath) } : null;
  }

  private async setupSteam(round: Round): Promise<{ ok: true } | { ok: false; code: string }> {
    const rom = this.find(round.game);
    const game = rom && this.steamGame(rom);
    if (!game) return { ok: false, code: 'rom-missing' };
    const needs = await this.steam.needs(game);
    const show = (stage: SteamSetup['stage'], answer: ((ok: boolean) => void) | null = null) => {
      this.setup = { round: round.id, data: { title: round.game.title, needs, stage }, answer };
      this.changed();
    };
    try {
      // Downloading a program and changing Steam's library are the person's to decide. Starting Steam is not news.
      if (needs.tool || needs.shortcuts) {
        this.deps.window.front();
        if (!(await new Promise<boolean>((answer) => show(null, answer)))) return { ok: false, code: 'canceled' };
      }
      return await this.steam.prepare(game, (stage) => show(stage));
    } finally {
      this.setup = null;
      this.changed();
    }
  }

  private answerSetup(ok: boolean) {
    const answer = this.setup?.answer;
    if (this.setup) this.setup.answer = null;
    answer?.(ok);
  }

  private async openThroughSteam(round: Round): Promise<{ ok: true; room: { id: string; port: number } } | { ok: false; code: string }> {
    const rom = this.find(round.game);
    const game = rom && this.steamGame(rom);
    if (!rom || !game) return { ok: false, code: 'rom-missing' };
    if (EmulatorManager.active) {
      const own = EmulatorManager.active;
      await this.exitGame();
      if (EmulatorManager.active === own) return { ok: false, code: 'busy' };
    }
    this.screen = { round: round.id, host: true, stage: 'opening', steps: [] };
    this.changed();
    const what = { title: round.game.title, console: round.game.console };
    if (this.deps.online.testNet) {
      this.steam.open(game);
      this.fakeGame = what;
    } else {
      EmulatorManager.configureCemu(game.exe);
      if (!(await EmulatorManager.openThrough({ ...what, exe: game.exe, romPath: rom.filePath }, () => this.steam.open(game)))) return { ok: false, code: 'steam-open' };
      this.deps.storage.recordPlayed(rom.filePath);
    }
    this.deps.online.setActivity('playing', { ...what, titleId: round.game.titleId });
    this.screen = { round: round.id, host: true, stage: 'open', steps: [] };
    this.changed();
    return { ok: true, room: { id: randomBytes(6).toString('hex'), port: 0 } };
  }

  /** The round goes on with the game on this PC's screen. */
  private follow(round: Round) {
    if (this.stream?.round === round.id) return this.stream.host?.sync(round);
    if (!EmulatorManager.active && !this.fakeGame) return;
    this.stream = {
      round: round.id,
      host: new HostStream(round, {
        command: this.steam.tool.command(),
        me: this.id,
        steamId: (id) => this.engine.mine?.reports[id]?.steamId || null,
        update: (stream) => void this.engine.command({ type: 'stream', round: round.id, stream }),
        trouble: (code) => {
          console.warn('Remote Play:', code);
          if (this.screen?.round === round.id) this.screen = { ...this.screen, code };
          this.changed();
        },
      }),
    };
  }

  private async endStream() {
    const host = this.stream?.host;
    if (this.stream) this.stream.host = null;
    await host?.end();
  }

  private async download(console: string) {
    const key = console === 'Wii' ? 'GameCube' : console;
    if (this.downloads.get(key)?.state === 'downloading') return;
    const set = (state: EmulatorState, percent: number) => {
      this.downloads.set(key, { state, percent, at: Date.now() });
      this.emulators.at = 0;
      this.engine.report();
    };
    set('downloading', 0);
    try {
      const res = await EmulatorDownloader.downloadEmulator(console, (percent) => set('downloading', Math.max(0, Math.min(100, Math.round(percent)))));
      set(res.success ? 'ready' : 'failed', 0);
    } catch {
      set('failed', 0);
    }
  }

  // ------------------------------------------------------------------ opening and closing

  private fakeGame: { title: string; console: string } | null = null;
  private get playing() {
    return EmulatorManager.active || this.fakeGame;
  }

  private async open(round: Round, asHost: boolean): Promise<{ ok: true; room: { id: string; port: number } } | { ok: false; code: string }> {
    const { online } = this.deps;
    const rom = this.find(round.game);
    if (!rom) return { ok: false, code: 'rom-missing' };
    const setScreen = (s: Omit<RoundScreen, 'round' | 'host'>) => {
      this.screen = { round: round.id, host: asHost, ...s };
      this.changed();
    };
    setScreen({ stage: 'opening', steps: [] });
    // Someone may still be in a game of their own: save it before the emulator is replaced.
    if (EmulatorManager.active) {
      const own = EmulatorManager.active;
      await this.exitGame();
      if (EmulatorManager.active === own) return { ok: false, code: 'busy' };
      setScreen({ stage: 'opening', steps: [] });
    }
    if (online.testNet) {
      // Two apps on one PC, no emulator: everything but the game itself is real (docs/teste-online.md).
      this.fakeGame = { title: round.game.title, console: round.game.console };
      online.setActivity('playing', { title: round.game.title, console: round.game.console, titleId: round.game.titleId });
      const eden = round.game.console === 'Switch';
      setScreen({ stage: 'open', steps: eden ? [{ key: asHost ? 'step_eden_direct_connect_host' : 'step_eden_direct_connect_guest', copy: [{ labelKey: 'copy_ip', value: '100.64.0.1' }, { labelKey: 'copy_port', value: '24872' }] }] : [] });
      return { ok: true, room: { id: randomBytes(6).toString('hex'), port: 24872 } };
    }
    const req = { romPath: rom.filePath, console: rom.console, title: round.game.title, titleId: codeOf(rom), discId: rom.discId || rom.titleId || null, ps2ElfCrc: null };
    let res;
    if (asHost) res = await online.host({ ...req, mode: 'rede' });
    else {
      const ip = online.net?.ipOf(round.host);
      if (!ip) return { ok: false, code: 'unreachable' };
      const hostName = memberOf(this.engine.mine, round.host)?.name || '';
      res = await online.enter(req, {
        hostIp: ip,
        hostName,
        hostFriendId: online.friendBySquadId(round.host)?.id || null,
        remote: {
          id: round.room!.id, mode: 'rede', console: rom.console, emulator: capabilityOf(rom.console).emulator, port: round.room!.port,
          game: { title: round.game.title, console: round.game.console, titleId: round.game.titleId }, members: [hostName], max: 8, startedAt: Date.now(),
        },
      });
    }
    if (!res.ok) {
      setScreen({ stage: 'failed', steps: [], code: res.code });
      return { ok: false, code: res.code };
    }
    setScreen({ stage: 'open', steps: res.room.steps.filter((s) => s.key !== 'step_same_version') });
    return { ok: true, room: { id: res.room.id, port: res.room.port } };
  }

  gameClosed() {
    this.fakeGame = null;
    void this.endStream();
    this.answerAsk(true); // it is closed: nothing left to save
    this.screen = null;
    this.engine.gameClosed();
    this.changed();
  }

  /**
   * Save, then close the game on this PC. Where the emulator cannot save by itself, or the save did not show up, the
   * person is asked to save in the game first; "Voltar ao jogo" keeps it open.
   */
  exitGame(): Promise<boolean> {
    return (this.leavingGame ??= this.leaveGame().finally(() => {
      this.leavingGame = null;
      this.changed();
    }));
  }

  private async leaveGame(): Promise<boolean> {
    const game = EmulatorManager.active;
    const what = game || this.fakeGame;
    if (!what) return true;
    const canSave = capabilityOf(what.console).save === 'state';
    let saved = false;
    if (canSave && game) {
      this.deps.window.back();
      saved = await EmulatorManager.saveActiveGame();
    } else if (canSave) saved = true;
    if (!saved && EmulatorManager.active === game) {
      this.deps.window.front();
      const ok = await this.askSave({ title: what.title, console: what.console, emulator: capabilityOf(what.console).emulator || 'emulador', why: canSave ? 'failed' : 'no-state' });
      if (!ok) {
        this.deps.window.back();
        return false;
      }
    }
    // First the guests stop seeing this screen, then the game closes.
    await this.endStream();
    if (game) await EmulatorManager.closeActiveGame();
    else {
      this.deps.online.setActivity('menu', null);
      this.gameClosed();
    }
    this.deps.window.front();
    return true;
  }

  private askSave(data: ExitAsk): Promise<boolean> {
    return new Promise((resolve) => {
      this.ask = { data, answer: resolve };
      this.changed();
    });
  }

  answerAsk(ok: boolean) {
    const ask = this.ask;
    this.ask = null;
    ask?.answer(ok);
    if (ask) this.changed();
  }

  // ------------------------------------------------------------------ what the renderer asks for

  async act(a: any): Promise<Reply> {
    const e = this.engine;
    const text = (v: unknown, max = 128) => (typeof v === 'string' ? v.slice(0, max) : '');
    switch (a?.type) {
      case 'invite': {
        const f = this.deps.online.friends().find((x) => x.id === a.friend);
        if (!f?.presence) return { ok: false, code: 'offline' };
        if (!f.presence.id || f.presence.proto !== SQUAD_PROTO) return { ok: false, code: (f.presence.proto || 0) > SQUAD_PROTO ? 'new-version' : 'old-version' };
        return e.invite(f.presence.id, f.presence.name);
      }
      case 'accept':
        return e.accept(text(a.squad));
      case 'decline':
        await e.decline(text(a.squad));
        return { ok: true };
      case 'ask': {
        const f = this.deps.online.friends().find((x) => x.id === a.friend);
        const s = f?.presence?.squad;
        return s ? e.ask(s.id, s.authority) : { ok: false, code: 'gone' };
      }
      case 'leave':
        return e.leave();
      case 'suggest': {
        const rom = this.deps.library().find((r) => r.filePath === a.romPath);
        if (!rom?.players) return { ok: false, code: 'rom-missing' };
        const players = { ...rom.players, source: null, by: null };
        if (!e.mine) {
          // Alone, "suggest" opens a squad of one: friends come in afterwards.
          const made = e.start();
          if (!made.ok) return made;
        }
        const res = await e.command({ type: 'suggest', game: this.gameOf(rom), players });
        e.report();
        return res;
      }
      case 'transfer':
        return e.command({ type: 'leader-transfer', to: text(a.to) });
      case 'answer':
        return e.command({ type: 'answer', id: text(a.id), ok: a.ok === true });
      case 'unsuggest':
        return e.command({ type: 'unsuggest', key: text(a.key) });
      case 'vote':
        return e.command({ type: 'vote', key: a.key === null ? null : text(a.key) });
      case 'open':
        return e.command({ type: 'countdown-start', key: text(a.key), without: Array.isArray(a.without) ? a.without.map((x: unknown) => text(x, 32)).slice(0, 8) : [] });
      case 'cancel':
        return e.command({ type: 'countdown-cancel' });
      case 'dismiss-problem':
        return e.command({ type: 'dismiss-problem' });
      case 'exit-all':
        return e.command({ type: 'exit-all' });
      case 'steam-setup':
        this.answerSetup(a.ok === true);
        return { ok: true };
      case 'exit-alone':
        if (e.mine?.round && playsOnHost(e.mine.round.game.console) && e.mine.round.host !== this.id && !this.playing) return e.command({ type: 'out', round: e.mine.round.id });
        return (await this.exitGame()) ? { ok: true } : { ok: false, code: 'kept' };
      case 'back-to-game':
        this.deps.window.back();
        return { ok: true };
      case 'answer-save':
        this.answerAsk(a.ok === true);
        return { ok: true };
      default:
        return { ok: false, code: 'bad-request' };
    }
  }

  /** "Mandar a correção para o grupo". */
  async shareLabel(rom: RomItem, correction: PlayerCorrection): Promise<boolean> {
    if (!this.engine.mine) return false;
    return (await this.engine.command({ type: 'label-correction', game: this.gameOf(rom), correction })).ok;
  }

  /** The library changed: the squad may be waiting for it. */
  libraryChanged() {
    this.engine.report();
  }
}
