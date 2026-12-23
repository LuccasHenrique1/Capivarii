// The squad's state and rules, with no I/O: one app (the "authority", always a network member) runs these and sends
// whole snapshots; everyone else shows the last one they got. Guests can open connections to members but nobody can
// open one to a guest, so the authority, and whoever hosts a game, is never a guest.
import { capabilityOf, foldTitle, playsOnHost, sourceKey, squadMax, type PlayersInfo } from './players.js';

/** 3: games on the host's screen (Wii U through Steam). */
export const SQUAD_PROTO = 3;
export const SQUAD_LIMIT = 8;
export const INVITE_MS = 2 * 60 * 1000;
export const COUNT_FROM = 3;
const MAX_SUGGESTIONS = 12;

export interface SquadGame {
  /** gameKey() of the game: the same on every PC. */
  key: string;
  title: string;
  console: string;
  titleId: string | null;
}

export interface SquadMember {
  id: string;
  name: string;
  /** Reached through a shared machine: plays and leads, never hosts. */
  guest: boolean;
}

export interface Suggestion {
  game: SquadGame;
  players: PlayersInfo;
  by: string;
  votes: string[];
}

export type EmulatorState = 'ready' | 'missing' | 'downloading' | 'failed';
/** Steam on that PC, for a game that opens through it. 'setup': installed, but something has to be prepared first. */
export type SteamState = 'none' | 'setup' | 'ready';

/** One person's copy of a game. */
export interface CopyReport {
  have: boolean;
  /** Game code with region (RMCE01, SLUS-20312…) and header revision, when the file says them. */
  code: string | null;
  revision: number | null;
  emulator: EmulatorState;
  percent: number;
  /** null when the game does not need Steam. */
  steam?: SteamState | null;
}

export interface MemberReport {
  /** Squad ids this person's PC has an open connection to. */
  reach: string[];
  games: Record<string, CopyReport>;
  /** The Steam account linked in the profile, for the host to invite. */
  steamId?: string | null;
}

/** A game on the host's screen: who is coming in, and how. */
export interface StreamState {
  /** 'manual': Capivarii could not invite; the host does it by hand. */
  stage: 'inviting' | 'ready' | 'manual';
  /** One invitation link per person. Each link lets one person in. */
  links: Record<string, string>;
  /** Invited in Steam itself. */
  sent: string[];
  joined: string[];
  /** People who came in and nobody knows which player they are. */
  others: number;
}

export type RoundPhase = 'waiting' | 'countdown' | 'launching' | 'playing' | 'closing';

export interface Round {
  id: string;
  phase: RoundPhase;
  game: SquadGame;
  by: string;
  without: string[];
  /** Who opens the room. Always a member. */
  host: string;
  players: string[];
  /** Countdown number on screen; 0 is "Já!". */
  left: number;
  /** The host's room, once it is open. */
  room: { id: string; port: number } | null;
  /** Players whose game is closed. */
  out: string[];
  /** Only for a game on the host's screen. */
  stream?: StreamState | null;
}

export type ProblemKind = 'missing' | 'steam' | 'version' | 'emulator' | 'guests' | 'too-many' | 'no-host' | 'solo' | 'launch' | 'canceled';

/** Why a game did not open. Everyone sees it. */
export interface Problem {
  id: string;
  kind: ProblemKind;
  game: SquadGame;
  who: string[];
  /** 'version': who has what. */
  groups?: VersionGroup[];
  max?: number;
  detail?: string;
}

export interface VersionGroup {
  who: string[];
  code: string | null;
  revision: number | null;
  region: Region | null;
}

export interface SquadState {
  v: typeof SQUAD_PROTO;
  id: string;
  /** Grows when another app takes over. A snapshot of a newer epoch always wins. */
  epoch: number;
  rev: number;
  authority: string;
  leader: string;
  members: SquadMember[];
  /** People invited and not answered yet. */
  invited: { id: string; name: string; at: number }[];
  /** People who asked to come in; the leader answers. */
  asking: { id: string; name: string; at: number }[];
  /** Members who dropped without leaving: they may come back without an invitation. */
  gone: string[];
  suggestions: Suggestion[];
  round: Round | null;
  problem: Problem | null;
  reports: Record<string, MemberReport>;
}

/** What people ask the authority for. */
export type SquadCommand =
  | { type: 'accept'; name: string; avatar: string | null }
  | { type: 'decline' }
  | { type: 'leave' }
  | { type: 'leader-transfer'; to: string }
  | { type: 'invite'; to: string; name: string }
  | { type: 'ask'; name: string; avatar: string | null }
  | { type: 'answer'; id: string; ok: boolean }
  | { type: 'suggest'; game: SquadGame; players: PlayersInfo }
  | { type: 'unsuggest'; key: string }
  | { type: 'vote'; key: string | null }
  | { type: 'countdown-start'; key: string; without: string[] }
  | { type: 'countdown-cancel' }
  | { type: 'dismiss-problem' }
  | { type: 'launch-ready'; round: string; room: { id: string; port: number } }
  | { type: 'launch-failed'; round: string; detail: string }
  | { type: 'out'; round: string }
  | { type: 'stream'; round: string; stream: StreamState }
  | { type: 'exit-all' }
  | { type: 'game-check'; report: MemberReport }
  | { type: 'label-correction'; game: SquadGame; correction: { label: string; max: number | null } };

// ------------------------------------------------------------------ versions

export type Region = 'usa' | 'europe' | 'japan' | 'korea' | 'china' | 'asia' | 'australia' | 'brazil' | 'world';

const LETTER: Record<string, Region> = {
  E: 'usa', P: 'europe', J: 'japan', K: 'korea', Q: 'korea', T: 'korea', W: 'china', C: 'china', A: 'world', O: 'world', V: 'europe',
  D: 'europe', F: 'europe', I: 'europe', S: 'europe', H: 'europe', X: 'europe', Y: 'europe', Z: 'europe', U: 'australia', N: 'usa', B: 'brazil', M: 'europe', L: 'europe', R: 'europe',
};
const SERIAL: Record<string, Region> = { U: 'usa', E: 'europe', P: 'japan', J: 'japan', K: 'korea', A: 'asia', C: 'china' };

/** Where a copy was sold, from its code. null when the code does not say (Switch: one game for the world). */
export function regionOf(console: string, code: string | null): Region | null {
  const key = sourceKey(console, code);
  if (!key) return null;
  if (console === 'PS2' || console === 'PSP') return SERIAL[key[2]] || null;
  if (console === 'Switch') return null;
  return LETTER[key[3]] || null;
}

/**
 * The same game, maybe from another region: that is "a different version", not "does not have it". Nintendo codes
 * change only the region letter; PlayStation serials change completely, so there the title decides.
 */
export function sameGame(a: { console: string; title: string; titleId?: string | null }, b: { console: string; title: string; titleId?: string | null }): boolean {
  if (a.console !== b.console) return false;
  const ka = sourceKey(a.console, a.titleId);
  const kb = sourceKey(b.console, b.titleId);
  if (ka && ka === kb) return true;
  if (ka && kb) {
    if (a.console === 'Switch') return false;
    if (a.console !== 'PS2' && a.console !== 'PSP') return ka.length === kb.length && ka.slice(0, 3) + ka.slice(4) === kb.slice(0, 3) + kb.slice(4);
  }
  const ta = foldTitle(a.title);
  return !!ta && ta === foldTitle(b.title);
}

/** 'same', 'different', or 'unknown' when one of the files does not say what it is (that is not a difference). */
export function compareCopies(console: string, a: CopyReport, b: CopyReport): 'same' | 'different' | 'unknown' {
  const ka = sourceKey(console, a.code);
  const kb = sourceKey(console, b.code);
  if (!ka || !kb) return 'unknown';
  if (ka !== kb) return 'different';
  // A disc or cartridge can be sold twice with the same code and other contents (revision 1, 2…).
  if (a.revision !== null && b.revision !== null && a.revision !== b.revision) return 'different';
  return 'same';
}

/** People grouped by the copy they have, the biggest group first (the leader's breaks a tie). One group: all equal. */
export function versionGroups(state: SquadState, game: SquadGame, players: string[]): VersionGroup[] {
  const groups: (VersionGroup & { copy: CopyReport })[] = [];
  for (const id of players) {
    const copy = state.reports[id]?.games[game.key];
    if (!copy?.have || !sourceKey(game.console, copy.code)) continue; // nothing to compare
    const same = groups.find((g) => compareCopies(game.console, g.copy, copy) === 'same');
    if (same) same.who.push(id);
    else groups.push({ who: [id], code: copy.code, revision: copy.revision, region: regionOf(game.console, copy.code), copy });
  }
  const lead = (g: VersionGroup) => (g.who.includes(state.leader) ? 1 : 0);
  return groups.sort((a, b) => b.who.length - a.who.length || lead(b) - lead(a)).map(({ copy: _, ...g }) => g);
}

// ------------------------------------------------------------------ checks

export interface GameCheck {
  /** No copy of the game. */
  missing: string[];
  /** Their PC has not answered yet. */
  waiting: string[];
  groups: VersionGroup[];
  /** People whose emulator is not there yet. */
  emulator: { id: string; state: EmulatorState; percent: number }[];
  host: string | null;
  /** Guests this emulator cannot take. */
  guests: string[];
  /** The most people the game takes; 0 when it is not for a squad. */
  max: number;
  /** Members who could host if they had Steam. Only when nobody else can. */
  steam: string[];
}

/** Who can open the room: a member with the game, reached by everyone else who plays (or, when they play on the host's screen, with Steam). */
export function pickHost(state: SquadState, game: SquadGame, players: string[]): string | null {
  const able = state.members.filter((m) => {
    const copy = state.reports[m.id]?.games[game.key];
    if (m.guest || !players.includes(m.id) || !copy?.have) return false;
    if (playsOnHost(game.console)) return copy.steam === 'setup' || copy.steam === 'ready';
    return players.every((p) => p === m.id || state.reports[p]?.reach.includes(m.id));
  });
  // The authority first (it is the squad's host on screen), then the leader, then by order of arrival.
  const rank = (m: SquadMember) => (m.id === state.authority ? 0 : m.id === state.leader ? 1 : 2);
  return able.sort((a, b) => rank(a) - rank(b))[0]?.id || null;
}

export function checkGame(state: SquadState, game: SquadGame, info: PlayersInfo, without: string[] = []): GameCheck {
  const players = state.members.map((m) => m.id).filter((id) => !without.includes(id));
  const copy = (id: string) => state.reports[id]?.games[game.key];
  const cap = capabilityOf(game.console);
  const guests = state.members.filter((m) => m.guest && players.includes(m.id)).map((m) => m.id);
  const host = pickHost(state, game, players);
  const slow = (ids: string[]) =>
    ids.flatMap((id) => {
      const c = copy(id);
      return c?.have && c.emulator !== 'ready' ? [{ id, state: c.emulator, percent: c.percent }] : [];
    });
  if (playsOnHost(game.console)) {
    // One PC runs the game: what the others have does not matter.
    const members = players.filter((id) => !guests.includes(id));
    return {
      missing: [], groups: [], guests: [], host, max: squadMax(game.console, info),
      waiting: host ? [] : members.filter((id) => !copy(id)),
      emulator: host ? slow([host]) : [],
      steam: host ? [] : members.filter((id) => copy(id)?.have),
    };
  }
  return {
    steam: [],
    missing: players.filter((id) => copy(id) && !copy(id)!.have),
    waiting: players.filter((id) => !copy(id)),
    groups: versionGroups(state, game, players),
    emulator: slow(players),
    host,
    guests: cap.guests === 'all' || !guests.length ? [] : cap.guests === 'duo' && players.length <= 2 ? [] : guests,
    max: squadMax(game.console, info),
  };
}

// ------------------------------------------------------------------ changes

export type Result = { ok: true; state: SquadState | null } | { ok: false; code: string };
const no = (code: string): Result => ({ ok: false, code });

function bump(state: SquadState, change: Partial<SquadState>): Result {
  return { ok: true, state: { ...state, ...change, rev: state.rev + 1 } };
}

export function newSquad(id: string, authority: SquadMember, leader: SquadMember = authority): SquadState {
  const members = authority.id === leader.id ? [authority] : [leader];
  return {
    v: SQUAD_PROTO, id, epoch: 1, rev: 1, authority: authority.id, leader: leader.id, members,
    invited: [], asking: [], gone: [], suggestions: [], round: null, problem: null, reports: {},
  };
}

export const memberOf = (state: SquadState | null, id: string) => state?.members.find((m) => m.id === id) || null;

/** The next app to run the squad: a member, the one most people reach. */
export function nextAuthority(state: SquadState, without: string[]): string | null {
  const reached = (id: string) => state.members.filter((m) => state.reports[m.id]?.reach.includes(id)).length;
  const able = state.members.filter((m) => !m.guest && !without.includes(m.id));
  return able.sort((a, b) => reached(b.id) - reached(a.id))[0]?.id || null;
}

/**
 * Someone is out of the squad. null state: nobody left. The squad goes on without its authority only through
 * nextAuthority; when just guests remain it is over, because none of them can host it.
 */
export function removeMember(state: SquadState, id: string, dropped = false): Result {
  if (!memberOf(state, id)) return no('not-in-squad');
  const members = state.members.filter((m) => m.id !== id);
  if (!members.some((m) => !m.guest)) return { ok: true, state: null };
  let { authority, epoch, leader, round } = state;
  if (id === authority) {
    authority = nextAuthority(state, [id])!;
    epoch++;
  }
  if (id === leader) leader = authority;
  if (round) {
    const playing = round.phase === 'playing' || round.phase === 'closing' || round.phase === 'launching';
    const out = [...new Set([...round.out, id])];
    // Before the game opens the plan changed: count again. After, the others keep playing.
    round = playing && !(round.phase === 'launching' && round.host === id) ? settle({ ...round, out }) : null;
  }
  const { [id]: _, ...reports } = state.reports;
  return bump(state, {
    members, authority, epoch, leader, round, reports,
    gone: dropped ? [...state.gone.filter((g) => g !== id), id].slice(-8) : state.gone.filter((g) => g !== id),
    suggestions: state.suggestions.filter((s) => s.by !== id).map((s) => ({ ...s, votes: s.votes.filter((v) => v !== id) })),
  });
}

/** A round nobody is playing any more is over. On the host's screen, it is over when the host closes the game. */
function settle(round: Round): Round | null {
  const needed = playsOnHost(round.game.console) ? [round.host] : round.players;
  return needed.every((p) => round.out.includes(p)) ? null : round;
}

function addMember(state: SquadState, member: SquadMember): Result {
  if (memberOf(state, member.id)) return no('already-in');
  if (state.members.length >= SQUAD_LIMIT) return no('full');
  return bump(state, {
    members: [...state.members, member],
    invited: state.invited.filter((i) => i.id !== member.id),
    asking: state.asking.filter((a) => a.id !== member.id),
    gone: state.gone.filter((g) => g !== member.id),
  });
}

/**
 * Applies one request. `from` was checked against the network (it is who sent it), `guest` is how the authority
 * reaches that person. Rules live here so that no app, modified or buggy, can lead a squad it does not lead.
 */
export function applyCommand(state: SquadState, from: string, guest: boolean, cmd: SquadCommand, now: number, newId: () => string): Result {
  const inside = !!memberOf(state, from);
  const leads = from === state.leader;
  const outsiders = ['accept', 'decline', 'ask'];
  if (!inside && !outsiders.includes(cmd.type)) return no('not-in-squad');
  const { round } = state;

  switch (cmd.type) {
    case 'accept': {
      const invited = state.invited.some((i) => i.id === from && now - i.at < INVITE_MS);
      if (!invited && !state.gone.includes(from)) return no('no-invite');
      return addMember(state, { id: from, name: cmd.name, guest });
    }
    case 'decline':
      return bump(state, { invited: state.invited.filter((i) => i.id !== from) });
    case 'ask':
      if (inside) return no('already-in');
      if (state.members.length >= SQUAD_LIMIT) return no('full');
      return bump(state, { asking: [...state.asking.filter((a) => a.id !== from), { id: from, name: cmd.name, at: now }].slice(-8) });
    case 'answer': {
      const ask = state.asking.find((a) => a.id === cmd.id);
      if (!leads) return no('not-leader');
      if (!ask) return no('gone');
      const asking = state.asking.filter((a) => a.id !== cmd.id);
      // A yes is an open invitation: that person's app is waiting for it and accepts by itself.
      return bump(state, cmd.ok ? { asking, invited: [...state.invited.filter((i) => i.id !== ask.id), { id: ask.id, name: ask.name, at: now }] } : { asking });
    }
    case 'leave':
      return removeMember(state, from);
    case 'leader-transfer':
      if (!leads) return no('not-leader');
      if (!memberOf(state, cmd.to)) return no('not-in-squad');
      return bump(state, { leader: cmd.to });
    case 'invite':
      if (memberOf(state, cmd.to)) return no('already-in');
      if (state.members.length >= SQUAD_LIMIT) return no('full');
      return bump(state, { invited: [...state.invited.filter((i) => i.id !== cmd.to), { id: cmd.to, name: cmd.name, at: now }].slice(-16) });

    case 'suggest': {
      const suggestions = state.suggestions.filter((s) => s.by !== from || s.votes.some((v) => v !== from) || s.game.key === cmd.game.key);
      if (suggestions.some((s) => s.game.key === cmd.game.key)) return no('already-suggested');
      if (suggestions.length >= MAX_SUGGESTIONS) return no('too-many');
      const votable = cmd.players.squad;
      // Suggesting is voting for it.
      const others = votable ? suggestions.map((s) => ({ ...s, votes: s.votes.filter((v) => v !== from) })) : suggestions;
      return bump(state, { suggestions: [...others, { game: cmd.game, players: cmd.players, by: from, votes: votable ? [from] : [] }], problem: null });
    }
    case 'unsuggest': {
      const s = state.suggestions.find((x) => x.game.key === cmd.key);
      if (!s) return no('gone');
      if (s.by !== from && !leads) return no('not-leader');
      return bump(state, { suggestions: state.suggestions.filter((x) => x !== s) });
    }
    case 'vote': {
      if (cmd.key !== null) {
        const s = state.suggestions.find((x) => x.game.key === cmd.key);
        if (!s) return no('gone');
        if (!s.players.squad) return no('solo');
      }
      return bump(state, {
        suggestions: state.suggestions.map((s) => {
          const votes = s.votes.filter((v) => v !== from);
          return { ...s, votes: s.game.key === cmd.key ? [...votes, from] : votes };
        }),
      });
    }

    case 'countdown-start': {
      if (!leads) return no('not-leader');
      if (round) return no('busy');
      const s = state.suggestions.find((x) => x.game.key === cmd.key);
      if (!s) return no('gone');
      const without = cmd.without.filter((id) => memberOf(state, id) && id !== from);
      const problem = problemWith(state, s, without, newId());
      if (problem) return bump(state, { problem });
      const players = state.members.map((m) => m.id).filter((id) => !without.includes(id));
      return bump(state, {
        problem: null,
        round: {
          id: newId(), phase: 'waiting', game: s.game, by: from, without,
          host: pickHost(state, s.game, players)!, players, left: COUNT_FROM, room: null, out: [], stream: null,
        },
      });
    }
    case 'countdown-cancel':
      if (!round || (round.phase !== 'waiting' && round.phase !== 'countdown')) return no('too-late');
      return bump(state, { round: null, problem: { id: newId(), kind: 'canceled', game: round.game, who: [from] } });
    case 'dismiss-problem':
      if (!leads) return no('not-leader');
      return bump(state, { problem: null });

    case 'launch-ready':
      if (!round || round.id !== cmd.round || round.host !== from || round.phase !== 'launching') return no('gone');
      return bump(state, { round: { ...round, phase: 'playing', room: cmd.room, stream: playsOnHost(round.game.console) ? { stage: 'inviting', links: {}, sent: [], joined: [], others: 0 } : null } });
    case 'stream': {
      if (!round?.stream || round.id !== cmd.round || round.host !== from || round.phase !== 'playing') return no('gone');
      if (JSON.stringify(round.stream) === JSON.stringify(cmd.stream)) return { ok: true, state };
      return bump(state, { round: { ...round, stream: cmd.stream } });
    }
    case 'launch-failed':
      if (!round || round.id !== cmd.round || !round.players.includes(from)) return no('gone');
      // While waiting: the host's PC could not be prepared.
      if (from === round.host && (round.phase === 'launching' || round.phase === 'waiting')) {
        return bump(state, { round: null, problem: { id: newId(), kind: 'launch', game: round.game, who: [from], detail: cmd.detail } });
      }
      return bump(state, {
        round: settle({ ...round, out: [...new Set([...round.out, from])] }),
        problem: { id: newId(), kind: 'launch', game: round.game, who: [from], detail: cmd.detail },
      });
    case 'out':
      if (!round || round.id !== cmd.round || !round.players.includes(from)) return no('gone');
      return bump(state, { round: settle({ ...round, out: [...new Set([...round.out, from])] }) });
    case 'exit-all':
      if (!leads) return no('not-leader');
      if (!round || (round.phase !== 'playing' && round.phase !== 'launching')) return no('gone');
      return bump(state, { round: { ...round, phase: 'closing' } });

    case 'game-check': {
      if (JSON.stringify(state.reports[from]) === JSON.stringify(cmd.report)) return { ok: true, state };
      return bump(state, { reports: { ...state.reports, [from]: cmd.report } });
    }
    case 'label-correction':
      return { ok: true, state }; // passed on to everyone, not part of the state
  }
}

/** What stops a game from opening now, the most important first. Missing emulators do not: the countdown waits. */
export function problemWith(state: SquadState, s: Suggestion, without: string[], id: string): Problem | null {
  const check = checkGame(state, s.game, s.players, without);
  const players = state.members.filter((m) => !without.includes(m.id)).map((m) => m.id);
  const as = (kind: ProblemKind, who: string[] = [], more: Partial<Problem> = {}): Problem => ({ id, kind, game: s.game, who, ...more });
  if (!s.players.squad || check.max < 2) return as('solo');
  if (playsOnHost(s.game.console) && !check.host && !check.waiting.length) return check.steam.length ? as('steam', check.steam) : as('no-host');
  if (check.missing.length) return as('missing', check.missing);
  if (check.groups.length > 1) return as('version', check.groups.slice(1).flatMap((g) => g.who), { groups: check.groups });
  if (players.length > check.max) return as('too-many', [], { max: check.max });
  if (check.guests.length) return as('guests', check.guests);
  const broken = check.emulator.filter((e) => e.state === 'failed').map((e) => e.id);
  if (broken.length) return as('emulator', broken);
  if (check.waiting.length) return as('emulator', check.waiting, { detail: 'no-answer' });
  if (!check.host) return as('no-host');
  return null;
}

/** One second went by: the countdown moves only here, in the authority, so everyone sees the same number. */
export function tick(state: SquadState, now: number, newId: () => string): SquadState {
  const invited = state.invited.filter((i) => now - i.at < INVITE_MS);
  const asking = state.asking.filter((a) => now - a.at < INVITE_MS);
  let next = state;
  if (invited.length !== state.invited.length || asking.length !== state.asking.length) next = { ...next, invited, asking, rev: next.rev + 1 };
  const round = next.round;
  if (!round) return next;
  const step = (r: Round | null, problem = next.problem): SquadState => ({ ...next, round: r, problem, rev: next.rev + 1 });
  if (round.phase === 'waiting') {
    const onHost = playsOnHost(round.game.console);
    const copies = (onHost ? [round.host] : round.players).map((id) => ({ id, e: next.reports[id]?.games[round.game.key]?.emulator, steam: next.reports[id]?.games[round.game.key]?.steam }));
    const failed = copies.filter((c) => c.e === 'failed').map((c) => c.id);
    if (failed.length) return step(null, { id: newId(), kind: 'emulator', game: round.game, who: failed });
    if (copies.every((c) => c.e === 'ready' && (!onHost || c.steam === 'ready'))) return step({ ...round, phase: 'countdown', left: COUNT_FROM });
  } else if (round.phase === 'countdown') {
    return step(round.left > 0 ? { ...round, left: round.left - 1 } : { ...round, phase: 'launching' });
  }
  return next;
}

/** The most voted game that can be opened; the first suggested wins a tie. */
export function topSuggestion(state: SquadState): Suggestion | null {
  const able = state.suggestions.filter((s) => s.players.squad && s.players.label !== 'solo');
  return able.reduce<Suggestion | null>((best, s) => (!best || s.votes.length > best.votes.length ? s : best), null);
}

/**
 * Should a snapshot from `sender` replace mine? Only the authority speaks for the squad; a newer epoch means someone
 * took over, and then the sender must be that new authority and a member (not a guest) I already knew.
 */
export function acceptsSnapshot(mine: SquadState, next: SquadState, sender: string): boolean {
  if (mine.id !== next.id) return false;
  if (next.epoch === mine.epoch) return sender === mine.authority && next.authority === sender && next.rev > mine.rev;
  if (next.epoch < mine.epoch) return false;
  const known = memberOf(mine, next.authority);
  if (!known || known.guest) return false;
  // The old authority may hand the squad over on its way out.
  return sender === next.authority || (sender === mine.authority && next.epoch === mine.epoch + 1);
}
