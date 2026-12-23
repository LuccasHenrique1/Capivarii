// The squad as one app lives it: who runs it, what this app says and does, and what happens when someone vanishes.
// No network, files or Electron here (see SquadDeps), so three of these can play against each other in a test.
import {
  acceptsSnapshot, applyCommand, INVITE_MS, memberOf, newSquad, nextAuthority, removeMember, tick,
  type EmulatorState, type MemberReport, type Round, type SquadCommand, type SquadGame, type SquadState,
} from '../../shared/squad.js';
import { playsOnHost } from '../../shared/players.js';
import type { Down, InviteInfo, OverReason, Up } from './wire.js';

export type Reply = { ok: true } | { ok: false; code: string };

export interface SquadDeps {
  now(): number;
  newId(): string;
  me(): { id: string; name: string; avatar: string | null };
  /** People this app has a stream open to (it can reach them). */
  reach(): string[];
  /** This app cannot connect to that person: they are a guest of this PC. */
  isGuest(id: string): boolean;
  /** The other way round: I am a guest of that person's PC. */
  guestOf(id: string): boolean;
  /** Down the stream that person opened to this app. false when there is none. */
  push(id: string, msg: Down): boolean;
  post(id: string, msg: Up): Promise<Reply>;
  /** What this PC has of each game. */
  copies(games: SquadGame[]): MemberReport['games'];
  /** The emulator is missing: download it. */
  prepare(game: SquadGame): void;
  /** Open the room (host) or enter it (the others). */
  open(round: Round, asHost: boolean): Promise<{ ok: true; room: { id: string; port: number } } | { ok: false; code: string }>;
  /** This PC has to get Steam ready before the countdown. An error code when it could not, 'canceled' when the person said no. */
  setup(round: Round): Promise<{ ok: true } | { ok: false; code: string }>;
  /** The game is on this PC's screen for everyone: invite, and see who left. Called at every change. */
  stream(round: Round): void;
  /** The Steam account of this person's profile. */
  steamId(): string | null;
  /** Save and close this PC's game. */
  close(): Promise<void>;
  label(game: SquadGame, correction: { label: string; max: number | null }, by: string): void;
  changed(): void;
}

export type SquadNotice = { id: string; kind: 'over'; reason: OverReason } | { id: string; kind: 'declined' | 'joined' | 'left' | 'leader'; name: string };

export interface PendingInvite extends InviteInfo {
  from: string;
  /** When it arrived, by this PC's clock: other clocks may be wrong. */
  since: number;
}

/** Someone is gone when nothing was heard from them for this long. */
const LOST_MS = 20_000;
/** Without the app that runs the squad, the next one takes over after this. */
const TAKEOVER_MS = 12_000;

export class SquadEngine {
  state: SquadState | null = null;
  invites: PendingInvite[] = [];
  notice: SquadNotice | null = null;
  faces: Record<string, string> = {};
  /** The squad being entered: its first snapshot is welcome. */
  private joining: { squad: string; authority: string; at: number } | null = null;
  /** A squad this app asked to enter: the leader's yes comes as an invitation. */
  private asked: { squad: string; at: number } | null = null;
  private heard = new Map<string, number>();
  private toldInvites = new Map<string, number>();
  private lastReport = '';
  private handled = '';
  private closing = '';
  private preparing = '';
  private settingUp = '';

  constructor(private readonly deps: SquadDeps) {}

  get id(): string {
    return this.deps.me().id;
  }

  /** The squad I am in. While somebody else's squad waits here for my yes, it is not mine yet. */
  get mine(): SquadState | null {
    return memberOf(this.state, this.id) ? this.state : null;
  }

  private get runsIt(): boolean {
    return this.state?.authority === this.id;
  }

  private say(notice: SquadNotice extends infer N ? (N extends { id: string } ? Omit<N, 'id'> : never) : never) {
    this.notice = { ...notice, id: this.deps.newId() } as SquadNotice;
  }

  // ------------------------------------------------------------------ what the person does

  /** A squad of one, to choose a game before calling people. */
  start(): Reply {
    if (this.mine) return { ok: true };
    if (this.state) this.giveUp();
    const me = this.deps.me();
    this.setState(newSquad(this.deps.newId(), { id: me.id, name: me.name, guest: false }));
    return { ok: true };
  }

  async invite(to: string, name: string): Promise<Reply> {
    if (!this.state || !this.mine) {
      const me = this.deps.me();
      if (this.state) this.giveUp(); // a guest's squad waiting here for my yes: calling people into my own is a no
      if (this.deps.guestOf(to)) return this.createAt(to);
      this.setState(newSquad(this.deps.newId(), { id: me.id, name: me.name, guest: false }));
    }
    const res = await this.command({ type: 'invite', to, name });
    if (!res.ok && this.mine && this.mine.members.length === 1 && !this.mine.invited.length) this.setState(null);
    return res;
  }

  /** I am that person's guest: nobody could connect to a squad of mine, so it lives on their PC and I lead it. */
  private async createAt(member: string): Promise<Reply> {
    const me = this.deps.me();
    this.joining = { squad: '*', authority: member, at: this.deps.now() };
    const res = await this.deps.post(member, { t: 'create', name: me.name, avatar: me.avatar });
    if (!res.ok) this.joining = null;
    return res;
  }

  async accept(squad: string): Promise<Reply> {
    const inv = this.invites.find((i) => i.squad === squad);
    if (!inv) return { ok: false, code: 'gone' };
    if (this.mine) await this.leave();
    const me = this.deps.me();
    const cmd: SquadCommand = { type: 'accept', name: me.name, avatar: me.avatar };
    if (this.state?.id === squad && this.runsIt) {
      const res = this.apply(this.id, cmd);
      if (res.ok) this.forgetInvite(squad);
      return res;
    }
    this.joining = { squad, authority: inv.authority, at: this.deps.now() };
    const res = await this.deps.post(inv.authority, { t: 'cmd', squad, cmd });
    if (!res.ok) this.joining = null;
    if (res.ok || res.code !== 'unreachable') this.forgetInvite(squad);
    this.deps.changed();
    return res;
  }

  async decline(squad: string): Promise<void> {
    const inv = this.invites.find((i) => i.squad === squad);
    this.forgetInvite(squad);
    this.deps.changed();
    if (!inv) return;
    if (this.state?.id === squad && this.runsIt) this.apply(this.id, { type: 'decline' });
    else await this.deps.post(inv.authority, { t: 'cmd', squad, cmd: { type: 'decline' } });
  }

  async ask(squad: string, authority: string): Promise<Reply> {
    if (this.mine) return { ok: false, code: 'already-in' };
    const me = this.deps.me();
    this.asked = { squad, at: this.deps.now() };
    const res = await this.deps.post(authority, { t: 'cmd', squad, cmd: { type: 'ask', name: me.name, avatar: me.avatar } });
    if (!res.ok) this.asked = null;
    this.deps.changed();
    return res;
  }

  get askedSquad(): string | null {
    return this.asked?.squad || null;
  }

  async leave(): Promise<Reply> {
    const state = this.mine;
    if (!state) return { ok: true };
    if (state.authority === this.id) {
      const res = removeMember(state, this.id);
      if (!res.ok) return res;
      if (res.state) this.tell(res.state, state);
      else for (const m of state.members) if (m.id !== this.id) this.deps.push(m.id, { t: 'over', squad: state.id, reason: 'no-member' });
      this.withdrawInvites(state);
    } else void this.deps.post(state.authority, { t: 'cmd', squad: state.id, cmd: { type: 'leave' } });
    this.setState(null);
    return { ok: true };
  }

  /** A request from this app: applied here when it runs the squad, sent to whoever does otherwise. */
  async command(cmd: SquadCommand): Promise<Reply> {
    const state = this.mine;
    if (!state) return { ok: false, code: 'not-in-squad' };
    if (state.authority === this.id) return this.apply(this.id, cmd);
    return this.deps.post(state.authority, { t: 'cmd', squad: state.id, cmd });
  }

  // ------------------------------------------------------------------ what other apps say

  /** Any sign of life from that person. */
  hear(id: string) {
    this.heard.set(id, this.deps.now());
  }

  /** That person opened a stream to this app: tell them where things are. */
  connected(id: string) {
    this.hear(id);
    const state = this.state;
    if (!state) return;
    this.toldInvites.delete(id);
    if (this.runsIt && (memberOf(state, id) || state.gone.includes(id))) this.deps.push(id, { t: 'snapshot', state, faces: this.faces });
    this.relayInvites();
  }

  receive(from: string, msg: Up): Reply {
    this.hear(from);
    if (msg.t === 'presence') return { ok: true };
    if (msg.t === 'create') {
      if (this.state) return { ok: false, code: 'busy' };
      const me = this.deps.me();
      const now = this.deps.now();
      const state = newSquad(this.deps.newId(), { id: me.id, name: me.name, guest: false }, { id: from, name: msg.name, guest: this.deps.isGuest(from) });
      if (msg.avatar) this.faces[from] = msg.avatar;
      this.setState({ ...state, invited: [{ id: me.id, name: me.name, at: now }] });
      this.noteInvite(from, this.inviteFor(this.state!, now));
      this.tell(this.state!);
      return { ok: true };
    }
    if (!this.state || !this.runsIt || this.state.id !== msg.squad) return { ok: false, code: 'gone' };
    if ((msg.cmd.type === 'accept' || msg.cmd.type === 'ask') && msg.cmd.avatar) this.faces[from] = msg.cmd.avatar;
    return this.apply(from, msg.cmd);
  }

  /** A message down the stream this app opened to that person. */
  receiveDown(from: string, msg: Down) {
    this.hear(from);
    switch (msg.t) {
      case 'invite':
        if (this.asked?.squad === msg.invite.squad) {
          this.asked = null;
          this.noteInvite(from, msg.invite);
          void this.accept(msg.invite.squad);
        } else if (this.mine?.id !== msg.invite.squad) this.noteInvite(from, msg.invite);
        return;
      case 'uninvite':
        this.forgetInvite(msg.squad);
        this.deps.changed();
        return;
      case 'over':
        if (this.state?.id === msg.squad && this.state.authority === from) this.drop(msg.reason);
        else if (this.joining?.authority === from) {
          this.joining = null;
          this.say({ kind: 'over', reason: msg.reason });
          this.deps.changed();
        }
        return;
      case 'label': {
        const state = this.mine;
        if (state && state.authority === from) this.deps.label(msg.game, msg.correction, msg.by);
        return;
      }
      case 'snapshot':
        this.adopt(from, msg.state, msg.faces || {});
    }
  }

  private adopt(from: string, next: SquadState, faces: Record<string, string>) {
    const state = this.state;
    const entering = !!this.joining && next.authority === from && from === this.joining.authority && (this.joining.squad === next.id || this.joining.squad === '*');
    if (!state) {
      if (!entering || !memberOf(next, this.id)) return;
      this.joining = null;
    } else if (!acceptsSnapshot(state, next, from)) return;
    this.faces = { ...this.faces, ...faces };
    if (!memberOf(next, this.id)) {
      // Dropped while my connection was down: come back. Otherwise I am out.
      if (state && next.gone.includes(this.id)) {
        const me = this.deps.me();
        this.state = next;
        this.joining = { squad: next.id, authority: next.authority, at: this.deps.now() };
        void this.deps.post(next.authority, { t: 'cmd', squad: next.id, cmd: { type: 'accept', name: me.name, avatar: me.avatar } }).then((res) => {
          if (!res.ok && !this.mine) this.setState(null);
        });
      } else this.drop('removed');
      return;
    }
    const wasMine = state?.authority;
    this.setState(next);
    if (next.authority === this.id && wasMine !== this.id) {
      // Handed over to me: everyone hears it from me from now on.
      for (const m of next.members) this.hear(m.id);
      this.setState({ ...next, rev: next.rev + 1 });
      this.tell(this.state!);
    }
  }

  // ------------------------------------------------------------------ running the squad

  private apply(from: string, cmd: SquadCommand): Reply {
    const before = this.state!;
    const res = applyCommand(before, from, this.deps.isGuest(from), cmd, this.deps.now(), this.deps.newId);
    if (!res.ok) return res;
    if (cmd.type === 'invite' && cmd.to !== this.id) {
      const there = this.deps.push(cmd.to, { t: 'invite', invite: this.inviteFor(res.state!, this.deps.now()) });
      if (there) this.toldInvites.set(cmd.to, this.deps.now());
      else if (from === this.id) return { ok: false, code: 'offline' };
    }
    if (cmd.type === 'label-correction') {
      const by = memberOf(before, from)?.name || '?';
      if (from !== this.id) this.deps.label(cmd.game, cmd.correction, by);
      for (const m of before.members) if (m.id !== from && m.id !== this.id) this.deps.push(m.id, { t: 'label', game: cmd.game, correction: cmd.correction, by });
      return { ok: true };
    }
    if (cmd.type === 'decline') {
      const who = before.invited.find((i) => i.id === from);
      if (who && this.mine) this.say({ kind: 'declined', name: who.name });
    }
    if (!res.state) {
      for (const m of before.members) if (m.id !== from && m.id !== this.id) this.deps.push(m.id, { t: 'over', squad: before.id, reason: 'no-member' });
      this.withdrawInvites(before);
      this.drop('no-member');
      return { ok: true };
    }
    if (res.state !== before) this.advance(before, res.state);
    if (this.state && this.waitingForMe() === 'no') this.giveUp();
    return { ok: true };
  }

  /** A squad a guest opened here and I never entered: is it still waiting for me? */
  private waitingForMe(): 'yes' | 'no' | 'mine' {
    if (this.mine) return 'mine';
    return this.state!.invited.some((i) => i.id === this.id) ? 'yes' : 'no';
  }

  private giveUp() {
    const state = this.state!;
    for (const m of state.members) this.deps.push(m.id, { t: 'over', squad: state.id, reason: 'declined' });
    this.withdrawInvites(state);
    this.setState(null);
  }

  private advance(before: SquadState, next: SquadState) {
    this.setState(next);
    this.tell(next, before);
    if (next.authority !== this.id) this.setState(memberOf(next, this.id) ? next : null);
  }

  private tell(state: SquadState, before: SquadState | null = null) {
    const people = new Set([...state.members.map((m) => m.id), ...state.gone, ...(before?.members.map((m) => m.id) || [])]);
    const newcomer = before && state.members.some((m) => !memberOf(before, m.id));
    for (const id of people) if (id !== this.id) this.deps.push(id, { t: 'snapshot', state, faces: !before || newcomer ? this.faces : undefined });
    for (const i of before?.invited || []) {
      if (!state.invited.some((x) => x.id === i.id) && !memberOf(state, i.id)) this.deps.push(i.id, { t: 'uninvite', squad: state.id });
    }
    this.relayInvites();
  }

  private inviteFor(state: SquadState, at: number): InviteInfo {
    return {
      squad: state.id, authority: state.authority, leader: memberOf(state, state.leader)?.name || '?',
      names: state.members.filter((m) => m.id !== state.leader).map((m) => m.name), count: state.members.length, at,
    };
  }

  /** Whoever the invited person is connected to passes the invitation on; seeing it twice is harmless. */
  private relayInvites() {
    const state = this.mine || (this.runsIt ? this.state : null);
    if (!state) return;
    for (const i of state.invited) {
      if (i.id === this.id || this.toldInvites.get(i.id) === i.at) continue;
      if (this.deps.push(i.id, { t: 'invite', invite: this.inviteFor(state, i.at) })) this.toldInvites.set(i.id, i.at);
    }
  }

  private withdrawInvites(state: SquadState) {
    for (const i of state.invited) if (i.id !== this.id) this.deps.push(i.id, { t: 'uninvite', squad: state.id });
    this.forgetInvite(state.id);
  }

  private noteInvite(from: string, invite: InviteInfo) {
    const old = this.invites.find((i) => i.squad === invite.squad);
    if (old && old.at === invite.at) return;
    this.invites = [...this.invites.filter((i) => i.squad !== invite.squad), { ...invite, from, since: old?.since ?? this.deps.now() }].slice(-4);
    this.deps.changed();
  }

  private forgetInvite(squad: string) {
    this.invites = this.invites.filter((i) => i.squad !== squad);
  }

  // ------------------------------------------------------------------ consequences on this PC

  private setState(next: SquadState | null) {
    const before = this.state;
    const wasIn = !!memberOf(before, this.id);
    this.state = next;
    if (!next) {
      this.lastReport = '';
      this.toldInvites.clear();
      if (before) this.faces = {};
    } else if (before?.id !== next.id) for (const id of [next.authority, ...next.members.map((m) => m.id)]) this.hear(id);
    if (next && before && before.id === next.id && wasIn && memberOf(next, this.id)) {
      const came = next.members.find((m) => m.id !== this.id && !memberOf(before, m.id));
      const went = before.members.find((m) => !memberOf(next, m.id));
      if (before.leader !== next.leader) this.say({ kind: 'leader', name: memberOf(next, next.leader)?.name || '?' });
      else if (came) this.say({ kind: 'joined', name: came.name });
      else if (went) this.say({ kind: 'left', name: went.name });
    }
    if (next) this.forgetInviteIfIn(next);
    this.follow();
    this.deps.changed();
  }

  private forgetInviteIfIn(state: SquadState) {
    if (memberOf(state, this.id)) this.forgetInvite(state.id);
  }

  private drop(reason: OverReason) {
    if (!this.state) return;
    const wasIn = !!this.mine;
    if (this.runsIt) this.withdrawInvites(this.state);
    if (wasIn) this.say({ kind: 'over', reason });
    this.setState(null);
  }

  /** Do on this PC what the round says: open, enter or close the game. */
  private follow() {
    const round = this.mine?.round;
    if (!round || !round.players.includes(this.id)) return;
    const once = `${round.id}:${round.host}`;
    const mine = this.mine!.reports[this.id]?.games[round.game.key];
    const needed = round.host === this.id || !playsOnHost(round.game.console);
    if (round.phase === 'waiting' && this.preparing !== round.id && needed && mine?.emulator === 'missing') {
      this.preparing = round.id;
      this.deps.prepare(round.game);
    }
    const asHost = round.host === this.id;
    const onHost = playsOnHost(round.game.console);
    // The others play on the host's screen: nothing opens or closes on their PCs.
    if (onHost && !asHost) return;
    if (onHost && round.phase === 'waiting' && this.settingUp !== round.id && mine?.emulator === 'ready' && mine.steam === 'setup') {
      this.settingUp = round.id;
      void this.deps.setup(round).then((res) => {
        const now = this.mine?.round;
        if (now?.id !== round.id || now.phase !== 'waiting') return;
        if (res.ok) return this.report();
        return void this.command(res.code === 'canceled' ? { type: 'countdown-cancel' } : { type: 'launch-failed', round: round.id, detail: res.code });
      });
    }
    if (onHost && round.phase === 'playing') this.deps.stream(round);
    const go = asHost ? round.phase === 'launching' : round.phase === 'playing' && !!round.room;
    if (go && this.handled !== once && !round.out.includes(this.id)) {
      this.handled = once;
      void this.deps.open(round, asHost).then((res) => {
        if (!res.ok) return this.command({ type: 'launch-failed', round: round.id, detail: res.code });
        return asHost ? this.command({ type: 'launch-ready', round: round.id, room: res.room }) : undefined;
      });
    }
    if (round.phase === 'closing' && this.closing !== round.id && !round.out.includes(this.id)) {
      this.closing = round.id;
      void this.deps.close().then(() => this.command({ type: 'out', round: round.id }));
    }
  }

  /** This PC's game was closed, by whatever means. */
  gameClosed() {
    const round = this.mine?.round;
    if (round && this.handled.startsWith(round.id) && round.players.includes(this.id) && !round.out.includes(this.id)) void this.command({ type: 'out', round: round.id });
  }

  /** Tell the squad what this PC has. Cheap to call: it only talks when something changed. */
  report() {
    const state = this.mine;
    if (!state) return;
    const games = [...state.suggestions.map((s) => s.game), ...(state.round ? [state.round.game] : [])];
    const report: MemberReport = {
      reach: this.deps.reach().filter((id) => memberOf(state, id)).sort(),
      games: this.deps.copies(games.filter((g, i) => games.findIndex((x) => x.key === g.key) === i)),
      steamId: this.deps.steamId(),
    };
    const text = `${state.epoch}${JSON.stringify(report)}`;
    if (text === this.lastReport) return;
    this.lastReport = text;
    void this.command({ type: 'game-check', report }).then((res) => {
      if (!res.ok) this.lastReport = '';
    });
  }

  /** Once a second. */
  tick() {
    const now = this.deps.now();
    const alive = this.invites.filter((i) => now - i.since < INVITE_MS);
    if (alive.length !== this.invites.length) {
      this.invites = alive;
      this.deps.changed();
    }
    if (this.joining && now - this.joining.at > INVITE_MS) this.joining = null;
    if (this.state && !this.mine && !this.runsIt && !this.joining) this.setState(null);
    if (this.asked && now - this.asked.at > INVITE_MS) {
      this.asked = null;
      this.deps.changed();
    }
    if (!this.state) return;
    this.report();
    if (!this.state) return;
    if (this.runsIt) this.runTick(now);
    else if (this.mine) this.watchAuthority(now);
  }

  private runTick(now: number) {
    const before = this.state!;
    let state = tick(before, now, this.deps.newId);
    for (const m of state.members) {
      if (m.id === this.id || now - (this.heard.get(m.id) ?? now) < LOST_MS) continue;
      const res = removeMember(state, m.id, true);
      if (res.ok && !res.state) return this.drop('no-member');
      if (res.ok) state = res.state!;
    }
    if (state !== before) this.advance(before, state);
    else this.relayInvites();
    if (this.state && this.waitingForMe() === 'no') this.giveUp();
  }

  private watchAuthority(now: number) {
    const state = this.state!;
    const silent = now - (this.heard.get(state.authority) ?? now);
    if (silent < TAKEOVER_MS) return;
    // The first in line gets TAKEOVER_MS to speak up, then the next.
    const turns = Math.floor(silent / TAKEOVER_MS);
    const dead = [state.authority];
    let heir = nextAuthority(state, dead);
    for (let i = 1; i < turns && heir && heir !== this.id; i++) {
      dead.push(heir);
      heir = nextAuthority(state, dead);
    }
    if (!heir) return this.drop('lost');
    if (heir !== this.id) return;
    let next: SquadState | null = state;
    for (const id of dead) {
      const res: ReturnType<typeof removeMember> = removeMember(next!, id, true);
      if (res.ok) next = res.state;
      if (!next) return this.drop('lost');
    }
    for (const m of next!.members) this.hear(m.id);
    this.setState({ ...next!, authority: this.id });
    this.tell(this.state!, state);
  }
}

export type { EmulatorState };
