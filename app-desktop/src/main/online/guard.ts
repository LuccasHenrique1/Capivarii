// Pure checks for the presence server and for data received from peers. No I/O here, so they can be tested alone
// (scripts/test-online-guard.mjs).
import {
  PRESENCE_AVATAR_MAX,
  type GameRef,
  type OnlineMode,
  type PresenceDoc,
  type PublicRoom,
} from '../../shared/onlineTypes.js';

/** True only for a dotted IPv4 inside Tailscale's CGNAT range 100.64.0.0/10. */
export function isTailscaleIPv4(ip: string): boolean {
  if (typeof ip !== 'string' || ip.length > 15) return false;
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n, i) => n > 255 || (m[i + 1].length > 1 && m[i + 1].startsWith('0')))) return false;
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

/** Socket remote address to plain IPv4 ("::ffff:100.1.2.3" -> "100.1.2.3"). */
export function normalizeRemote(address: string | undefined | null): string {
  if (!address) return '';
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

export interface CallerIdentity {
  nodeId: string;
  device: string;
  displayName: string;
  login: string;
}

export type CallerVerdict =
  | { ok: true; ip: string; who: CallerIdentity }
  | { ok: false; status: number; reason: string };

/**
 * Decide whether a connection may read my presence. The source must be a Tailscale IP, and my own tailscaled
 * must know who it is (tailscale whois). whois is the authority: it covers tailnet peers and the guests of a
 * shared PC alike, and it fails for anything that did not come through Tailscale.
 */
export async function evaluateCaller(
  remoteAddress: string | undefined | null,
  whois: (ip: string) => Promise<CallerIdentity | null>,
  allowed: (ip: string) => boolean = isTailscaleIPv4
): Promise<CallerVerdict> {
  const ip = normalizeRemote(remoteAddress);
  if (!allowed(ip)) return { ok: false, status: 403, reason: `source ${ip || '?'} is not a Tailscale address` };
  const who = await whois(ip);
  if (!who) return { ok: false, status: 403, reason: `source ${ip} is not known to Tailscale` };
  return { ok: true, ip, who };
}

/** Sliding one-minute window per key. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly perMinute: number) {}
  allow(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) || []).filter((t) => now - t < 60_000);
    if (list.length >= this.perMinute) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 1024) this.hits.clear();
    return true;
  }
}

// --- Sanitizers for anything that came over the network ---

/** Plain single-line text, no control characters, trimmed and capped. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanAvatar(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > PRESENCE_AVATAR_MAX) return null;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(v) ? v : null;
}

function cleanTitleId(v: unknown): string | null {
  return typeof v === 'string' && /^[0-9A-Za-z\-_.]{1,20}$/.test(v) ? v.toUpperCase() : null;
}

const CONSOLES = new Set(['Switch', '3DS', 'GameCube', 'Wii', 'PSP', 'PS2', 'DS', 'GBA', 'WiiU']);

function cleanGame(v: any): GameRef | null {
  if (!v || typeof v !== 'object') return null;
  const title = cleanText(v.title, 120);
  const consoleName = typeof v.console === 'string' && CONSOLES.has(v.console) ? v.console : '';
  if (!title || !consoleName) return null;
  return { title, console: consoleName, titleId: cleanTitleId(v.titleId) };
}

export function isRoomId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9]{6,32}$/.test(v);
}

function cleanRoom(v: any): PublicRoom | null {
  if (!v || typeof v !== 'object' || !isRoomId(v.id)) return null;
  const game = cleanGame(v.game);
  if (!game) return null;
  const mode: OnlineMode = v.mode === 'sala' ? 'sala' : 'rede';
  const port = Number(v.port);
  const max = Number(v.max);
  const startedAt = Number(v.startedAt);
  return {
    id: v.id,
    mode,
    console: game.console,
    emulator: cleanText(v.emulator, 40),
    game,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 0,
    members: Array.isArray(v.members) ? v.members.slice(0, 16).map((m: unknown) => cleanText(m, 32)).filter(Boolean) : [],
    max: Number.isInteger(max) && max >= 2 && max <= 16 ? max : 8,
    startedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : 0,
  };
}

const squadId = (v: unknown): string | null => (typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v) ? v : null);

/** Validate a presence document received from a peer. Returns null when it is not a Capivarii presence. */
export function parsePresence(raw: unknown): PresenceDoc | null {
  const v = raw as any;
  if (!v || typeof v !== 'object' || v.app !== 'capivarii' || v.v !== 1) return null;
  const name = cleanText(v.name, 32);
  if (!name) return null;
  return {
    app: 'capivarii',
    v: 1,
    name,
    avatar: cleanAvatar(v.avatar),
    status: v.status === 'playing' ? 'playing' : 'menu',
    game: cleanGame(v.game),
    room: cleanRoom(v.room),
    id: squadId(v.id),
    proto: Number.isInteger(v.proto) && v.proto > 0 && v.proto < 1000 ? v.proto : null,
    squad:
      squadId(v.squad?.id) && squadId(v.squad.authority)
        ? { id: v.squad.id, authority: v.squad.authority, leader: cleanText(v.squad.leader, 32), leads: v.squad.leads === true, count: Math.max(1, Math.min(8, Math.floor(Number(v.squad.count)) || 1)) }
        : null,
  };
}

/** Eden room nicknames: 4..20 characters of [A-Za-z0-9._- ]. Accents are folded, anything else dropped. */
export function edenNickname(name: string, fallback = 'Capivara'): string {
  let nick = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._\- ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20)
    .trim();
  if (nick.length < 4) nick = (nick + ' ' + fallback).trim().slice(0, 20);
  if (nick.length < 4) nick = fallback;
  return nick;
}
