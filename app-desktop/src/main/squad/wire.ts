// The squad's messages on the wire (docs/protocolo-squad.md). Two directions, and only one side ever connects: an app
// opens a stream to every Capivarii it can reach and gets messages down that stream; what it wants to say goes in a
// POST. So a guest, whom nobody can connect to, takes part like anyone else.
//
// Everything here came from another PC: it is rebuilt field by field, never passed on as it arrived.
import { cleanAvatar, cleanText, parsePresence } from '../online/guard.js';
import { cleanCorrection, PLAYER_LABELS, type PlayersInfo } from '../../shared/players.js';
import { SQUAD_LIMIT, SQUAD_PROTO, type CopyReport, type EmulatorState, type MemberReport, type Problem, type ProblemKind, type Round, type RoundPhase, type SquadCommand, type SquadGame, type SquadState, type SteamState, type StreamState } from '../../shared/squad.js';
import { isInviteLink, isSteamId } from '../../shared/steam.js';
import type { PresenceDoc } from '../../shared/onlineTypes.js';

export const STREAM_PATH = '/capivarii/v2/stream';
export const COMMAND_PATH = '/capivarii/v2/squad';
export const COMMAND_MAX_BYTES = 96 * 1024;
export const LINE_MAX_BYTES = 512 * 1024;

export interface InviteInfo {
  squad: string;
  /** Who runs the squad: the answer goes there. */
  authority: string;
  leader: string;
  names: string[];
  count: number;
  at: number;
}

export type Down =
  | { t: 'ping' }
  | { t: 'invite'; invite: InviteInfo }
  | { t: 'uninvite'; squad: string }
  | { t: 'snapshot'; state: SquadState; faces?: Record<string, string> }
  | { t: 'over'; squad: string; reason: OverReason }
  | { t: 'label'; game: SquadGame; correction: { label: string; max: number | null }; by: string };

export type OverReason = 'no-member' | 'removed' | 'lost' | 'declined';

export type Up =
  | { t: 'presence'; doc: PresenceDoc }
  /** A guest with no squad calls a member: the member's app runs the squad, the guest leads it. */
  | { t: 'create'; name: string; avatar: string | null }
  | { t: 'cmd'; squad: string; cmd: SquadCommand };

const CONSOLES = new Set(['Switch', '3DS', 'GameCube', 'Wii', 'PSP', 'PS2', 'DS', 'GBA', 'WiiU']);
const PHASES: RoundPhase[] = ['waiting', 'countdown', 'launching', 'playing', 'closing'];
const KINDS: ProblemKind[] = ['missing', 'steam', 'version', 'emulator', 'guests', 'too-many', 'no-host', 'solo', 'launch', 'canceled'];
const EMU: EmulatorState[] = ['ready', 'missing', 'downloading', 'failed'];
const STEAM: SteamState[] = ['none', 'setup', 'ready'];

export const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v);
const ids = (v: unknown, max = SQUAD_LIMIT): string[] => (Array.isArray(v) ? [...new Set(v.filter(isId))].slice(0, max) : []);
const int = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
const code = (v: unknown): string | null => (typeof v === 'string' && /^[0-9A-Za-z\-_. ]{1,24}$/.test(v) ? v : null);

export function cleanGameRef(v: any): SquadGame | null {
  if (!v || typeof v !== 'object' || !CONSOLES.has(v.console)) return null;
  const title = cleanText(v.title, 120);
  const key = typeof v.key === 'string' && v.key.length <= 120 && v.key.startsWith(`${v.console}:`) ? cleanText(v.key, 120) : '';
  return title && key ? { key, title, console: v.console, titleId: code(v.titleId) } : null;
}

export function cleanPlayers(v: any): PlayersInfo | null {
  if (!v || typeof v !== 'object' || !PLAYER_LABELS.includes(v.label)) return null;
  return { label: v.label, max: int(v.max, 1, 64), squad: v.squad === true, source: null, by: null };
}

function cleanCopy(v: any): CopyReport {
  return {
    have: v?.have === true,
    code: code(v?.code),
    revision: int(v?.revision, 0, 255),
    emulator: EMU.includes(v?.emulator) ? v.emulator : 'missing',
    percent: int(v?.percent, 0, 100) ?? 0,
    steam: STEAM.includes(v?.steam) ? v.steam : null,
  };
}

function cleanStream(v: any): StreamState | null {
  if (!v || typeof v !== 'object' || !['inviting', 'ready', 'manual'].includes(v.stage)) return null;
  const links: Record<string, string> = {};
  // The only links that travel here are Steam's own invitations.
  if (v.links && typeof v.links === 'object') for (const [id, link] of Object.entries(v.links).slice(0, SQUAD_LIMIT)) if (isId(id) && isInviteLink(link)) links[id] = link;
  return { stage: v.stage, links, sent: ids(v.sent), joined: ids(v.joined), others: int(v.others, 0, 16) ?? 0 };
}

export function cleanReport(v: any): MemberReport {
  const games: Record<string, CopyReport> = {};
  if (v?.games && typeof v.games === 'object') {
    for (const [k, copy] of Object.entries(v.games).slice(0, 16)) if (k.length <= 120 && k !== '__proto__') games[k] = cleanCopy(copy);
  }
  return { reach: ids(v?.reach, 32), games, steamId: isSteamId(v?.steamId) ? v.steamId : null };
}

export function parseCommand(v: any): SquadCommand | null {
  if (!v || typeof v !== 'object') return null;
  const key = typeof v.key === 'string' && v.key.length <= 120 ? v.key : null;
  switch (v.type) {
    case 'accept':
    case 'ask': {
      const name = cleanText(v.name, 32);
      return name ? { type: v.type, name, avatar: cleanAvatar(v.avatar) } : null;
    }
    case 'decline':
    case 'leave':
    case 'countdown-cancel':
    case 'dismiss-problem':
    case 'exit-all':
      return { type: v.type };
    case 'leader-transfer':
      return isId(v.to) ? { type: 'leader-transfer', to: v.to } : null;
    case 'invite': {
      const name = cleanText(v.name, 32);
      return isId(v.to) && name ? { type: 'invite', to: v.to, name } : null;
    }
    case 'answer':
      return isId(v.id) ? { type: 'answer', id: v.id, ok: v.ok === true } : null;
    case 'suggest': {
      const game = cleanGameRef(v.game);
      const players = cleanPlayers(v.players);
      return game && players ? { type: 'suggest', game, players } : null;
    }
    case 'unsuggest':
      return key ? { type: 'unsuggest', key } : null;
    case 'vote':
      return v.key === null || key ? { type: 'vote', key } : null;
    case 'countdown-start':
      return key ? { type: 'countdown-start', key, without: ids(v.without) } : null;
    case 'launch-ready': {
      const port = int(v.room?.port, 0, 65535);
      return isId(v.round) && isId(v.room?.id) && port !== null ? { type: 'launch-ready', round: v.round, room: { id: v.room.id, port } } : null;
    }
    case 'launch-failed':
      return isId(v.round) ? { type: 'launch-failed', round: v.round, detail: cleanText(v.detail, 60) } : null;
    case 'out':
      return isId(v.round) ? { type: 'out', round: v.round } : null;
    case 'stream': {
      const stream = cleanStream(v.stream);
      return isId(v.round) && stream ? { type: 'stream', round: v.round, stream } : null;
    }
    case 'game-check':
      return { type: 'game-check', report: cleanReport(v.report) };
    case 'label-correction': {
      const game = cleanGameRef(v.game);
      const correction = game && cleanCorrection(game.console, v.correction);
      return game && correction ? { type: 'label-correction', game, correction } : null;
    }
    default:
      return null;
  }
}

function cleanRound(v: any): Round | null {
  const game = cleanGameRef(v?.game);
  if (!game || !isId(v.id) || !isId(v.host) || !isId(v.by) || !PHASES.includes(v.phase)) return null;
  const port = int(v.room?.port, 0, 65535);
  return {
    id: v.id, phase: v.phase, game, by: v.by, without: ids(v.without), host: v.host, players: ids(v.players),
    left: int(v.left, 0, 10) ?? 0, room: isId(v.room?.id) && port !== null ? { id: v.room.id, port } : null, out: ids(v.out),
    stream: cleanStream(v.stream),
  };
}

function cleanProblem(v: any): Problem | null {
  const game = cleanGameRef(v?.game);
  if (!game || !isId(v.id) || !KINDS.includes(v.kind)) return null;
  const groups = Array.isArray(v.groups)
    ? v.groups.slice(0, SQUAD_LIMIT).map((g: any) => ({ who: ids(g?.who), code: code(g?.code), revision: int(g?.revision, 0, 255), region: cleanText(g?.region, 12) || null }))
    : undefined;
  return { id: v.id, kind: v.kind, game, who: ids(v.who), groups, max: int(v.max, 0, 64) ?? undefined, detail: cleanText(v.detail, 60) || undefined };
}

export function parseState(v: any): SquadState | null {
  if (!v || typeof v !== 'object' || v.v !== SQUAD_PROTO || !isId(v.id) || !isId(v.authority) || !isId(v.leader)) return null;
  const epoch = int(v.epoch, 1, 1e9);
  const rev = int(v.rev, 1, 1e12);
  if (!epoch || !rev || !Array.isArray(v.members) || !v.members.length) return null;
  const members = v.members.slice(0, SQUAD_LIMIT).flatMap((m: any) => (isId(m?.id) ? [{ id: m.id, name: cleanText(m.name, 32) || '?', guest: m.guest === true }] : []));
  const calls = (list: any) =>
    Array.isArray(list) ? list.slice(0, 16).flatMap((i: any) => (isId(i?.id) ? [{ id: i.id, name: cleanText(i.name, 32) || '?', at: Number(i.at) || 0 }] : [])) : [];
  const suggestions = Array.isArray(v.suggestions)
    ? v.suggestions.slice(0, 16).flatMap((s: any) => {
        const game = cleanGameRef(s?.game);
        const players = cleanPlayers(s?.players);
        return game && players && isId(s.by) ? [{ game, players, by: s.by, votes: ids(s.votes) }] : [];
      })
    : [];
  const reports: Record<string, MemberReport> = {};
  if (v.reports && typeof v.reports === 'object') for (const [id, r] of Object.entries(v.reports).slice(0, SQUAD_LIMIT)) if (isId(id)) reports[id] = cleanReport(r);
  return {
    v: SQUAD_PROTO, id: v.id, epoch, rev, authority: v.authority, leader: v.leader, members,
    invited: calls(v.invited), asking: calls(v.asking), gone: ids(v.gone), suggestions,
    round: v.round ? cleanRound(v.round) : null, problem: v.problem ? cleanProblem(v.problem) : null, reports,
  };
}

export function parseDown(v: any): Down | null {
  if (!v || typeof v !== 'object' || v.v !== SQUAD_PROTO) return null;
  switch (v.t) {
    case 'ping':
      return { t: 'ping' };
    case 'invite': {
      const i = v.invite;
      if (!isId(i?.squad) || !isId(i.authority)) return null;
      const names = Array.isArray(i.names) ? i.names.slice(0, SQUAD_LIMIT).map((n: unknown) => cleanText(n, 32)).filter(Boolean) : [];
      return { t: 'invite', invite: { squad: i.squad, authority: i.authority, leader: cleanText(i.leader, 32) || '?', names, count: int(i.count, 0, SQUAD_LIMIT) ?? 0, at: Number(i.at) || 0 } };
    }
    case 'uninvite':
      return isId(v.squad) ? { t: 'uninvite', squad: v.squad } : null;
    case 'snapshot': {
      const state = parseState(v.state);
      if (!state) return null;
      const faces: Record<string, string> = {};
      if (v.faces && typeof v.faces === 'object') {
        for (const [id, face] of Object.entries(v.faces).slice(0, SQUAD_LIMIT)) {
          const clean = cleanAvatar(face);
          if (isId(id) && clean) faces[id] = clean;
        }
      }
      return { t: 'snapshot', state, faces };
    }
    case 'over':
      return isId(v.squad) ? { t: 'over', squad: v.squad, reason: ['no-member', 'removed', 'lost', 'declined'].includes(v.reason) ? v.reason : 'lost' } : null;
    case 'label': {
      const game = cleanGameRef(v.game);
      const correction = game && cleanCorrection(game.console, v.correction);
      return game && correction ? { t: 'label', game, correction, by: cleanText(v.by, 32) || '?' } : null;
    }
    default:
      return null;
  }
}

export function parseUp(v: any): Up | null {
  if (!v || typeof v !== 'object' || v.v !== SQUAD_PROTO) return null;
  if (v.t === 'presence') {
    const doc = parsePresence(v.doc);
    return doc ? { t: 'presence', doc } : null;
  }
  if (v.t === 'create') {
    const name = cleanText(v.name, 32);
    return name ? { t: 'create', name, avatar: cleanAvatar(v.avatar) } : null;
  }
  if (v.t === 'cmd' && isId(v.squad)) {
    const cmd = parseCommand(v.cmd);
    return cmd ? { t: 'cmd', squad: v.squad, cmd } : null;
  }
  return null;
}
