// Player labels: how many people can play a game, and how. Always decided per GAME, never per console, and never
// "online" on a guess: without data the label is 'unknown' (NÃO SABEMOS).

export type PlayerLabel =
  | 'cap' // ONLINE PELO CAPIVARII: the emulator keeps everyone in sync over the network
  | 'wifi' // WI-FI ORIGINAL: the game had its own online mode
  | 'adhoc' // AD HOC · SALA LOCAL: "play nearby" turned into online
  | 'stream' // PELA TELA DO HOST: couch multiplayer on one PC, the others play on its screen through Steam
  | 'parsec' // N LOCAIS · SÓ PELO PARSEC: multiplayer the emulator cannot take online
  | 'solo' // 1 JOGADOR
  | 'unknown'; // NÃO SABEMOS

export const PLAYER_LABELS: PlayerLabel[] = ['cap', 'wifi', 'adhoc', 'stream', 'parsec', 'solo', 'unknown'];

export type PlayerSource = 'gametdb' | 'libretro' | 'titledb' | 'wikidata' | 'curated' | 'manual' | 'group';

/** What the sources say about one game. `undefined` means "no source says"; 0 means "a source says there is none". */
export interface PlayerFacts {
  /** People on one machine (couch); -1: several, number unknown. Only 1 when a source documents it; a default value is not a fact. */
  local?: number;
  /** People each on their own machine, side by side (local wireless, ad hoc). -1: there is such a mode, size unknown. */
  lan?: number;
  /** People in the game's own online mode. */
  wifi?: number;
  /** Two sources agree that it is a single-player game. */
  solo?: boolean;
  source?: PlayerSource;
}

export interface PlayersInfo {
  label: PlayerLabel;
  /** How many people the mode the squad would open takes. null when nobody knows. */
  max: number | null;
  /** The squad may open this game together. */
  squad: boolean;
  source: PlayerSource | null;
  /** A correction by this friend ('group') is in use. */
  by?: string | null;
}

/** How an emulator plays online, and what it can do for the squad. */
export interface OnlineCapability {
  emulator: string;
  /**
   * netplay: couch multiplayer kept in sync. room: a room server on the host carries local wireless.
   * lan: local wireless between PCs. adhoc: PSP ad hoc through a server on the host. stream: only the
   * host opens the game, the others play on its screen (Steam Remote Play Together). none: nothing.
   */
  kind: 'netplay' | 'room' | 'lan' | 'adhoc' | 'stream' | 'none';
  /** The most people the emulator takes. */
  max: number;
  /**
   * Guests (shared machines) can reach the host but nobody else. 'all': everything goes through the host.
   * 'duo': only host + one guest, because players also talk to each other. 'none': the host must reach the guest.
   */
  guests: 'all' | 'duo' | 'none';
  /** 'auto': Capivarii opens it already connected. 'click': everything is filled in, one click is left. */
  connect: 'auto' | 'click';
  /** 'state': a save state before closing. 'in-game': the player has to save inside the game. */
  save: 'state' | 'in-game';
}

// Checked in the emulators' sources (docs/etapa-5-confirmado.md). Official PCSX2 has no netplay at all.
export const ONLINE_CAPABILITY: Record<string, OnlineCapability> = {
  Switch: { emulator: 'Eden', kind: 'room', max: 8, guests: 'all', connect: 'click', save: 'in-game' },
  '3DS': { emulator: 'Azahar', kind: 'room', max: 8, guests: 'all', connect: 'click', save: 'state' },
  GameCube: { emulator: 'Dolphin', kind: 'netplay', max: 4, guests: 'all', connect: 'click', save: 'state' },
  Wii: { emulator: 'Dolphin', kind: 'netplay', max: 4, guests: 'all', connect: 'click', save: 'state' },
  // PPSSPP refuses save states while the ad hoc network is on.
  PSP: { emulator: 'PPSSPP', kind: 'adhoc', max: 8, guests: 'none', connect: 'auto', save: 'in-game' },
  DS: { emulator: 'melonDS', kind: 'lan', max: 8, guests: 'duo', connect: 'click', save: 'state' },
  PS2: { emulator: 'PCSX2', kind: 'none', max: 0, guests: 'none', connect: 'auto', save: 'state' },
  GBA: { emulator: 'mGBA', kind: 'none', max: 0, guests: 'none', connect: 'auto', save: 'state' },
  // Its online (Pretendo) needs files out of a real console. Four: the Xbox controllers Windows takes.
  WiiU: { emulator: 'Cemu', kind: 'stream', max: 4, guests: 'all', connect: 'auto', save: 'in-game' },
};

const NONE: OnlineCapability = { emulator: '', kind: 'none', max: 0, guests: 'none', connect: 'auto', save: 'in-game' };

export function capabilityOf(console: string | null | undefined): OnlineCapability {
  return (Object.hasOwn(ONLINE_CAPABILITY, console || '') && ONLINE_CAPABILITY[console || '']) || NONE;
}

const count = (n: unknown): number | undefined =>
  typeof n === 'number' && Number.isInteger(n) && n >= -1 && n <= 64 ? n : undefined;

/** The label of a game from what the sources say. */
export function labelFor(console: string, facts: PlayerFacts | null | undefined): PlayersInfo {
  const cap = capabilityOf(console);
  const local = count(facts?.local);
  const lan = count(facts?.lan);
  const wifi = count(facts?.wifi) || 0;
  const source = facts?.source || null;
  const limit = (n: number) => Math.min(n, cap.max);
  const as = (label: PlayerLabel, max: number | null, squad: boolean): PlayersInfo => ({ label, max, squad, source });
  const unknown: PlayersInfo = { label: 'unknown', max: null, squad: cap.kind !== 'none', source: null };
  const solo = () => (facts?.solo || (local === 1 && lan === undefined && wifi <= 1) ? as('solo', 1, false) : null);
  const nearby = lan !== undefined && (lan > 1 || lan === -1);
  const nearbyMax = lan !== undefined && lan > 1 ? limit(lan) : null;

  if (facts?.solo) return as('solo', 1, false);
  switch (cap.kind) {
    case 'netplay':
      if (local !== undefined && local > 1) return as('cap', limit(local), true);
      // Its own online ran on servers the squad's network does not have: a true label, but not a squad game.
      if (wifi > 1) return as('wifi', wifi, false);
      return solo() || unknown;
    case 'room':
    case 'lan':
      if (nearby) {
        if (console === 'Switch') return as('cap', nearbyMax, true);
        return as(wifi > 1 ? 'wifi' : 'adhoc', nearbyMax, true);
      }
      if (wifi > 1) return as('wifi', wifi, false);
      if (local !== undefined && local > 1 && lan === 0) return as('parsec', local, false);
      // Several players on one console, but nobody says whether it has local wireless: not a reason to say "online".
      if (local !== undefined && local > 1) return unknown;
      return solo() || unknown;
    case 'adhoc':
      if (nearby) return as('adhoc', nearbyMax, true);
      return solo() || unknown;
    case 'stream':
      if (local !== undefined && (local > 1 || local === -1)) return as('stream', local > 1 ? limit(local) : null, true);
      return solo() || unknown;
    default:
      if (local !== undefined && (local > 1 || local === -1)) return as('parsec', local > 1 ? local : null, false);
      if (nearby) return as('parsec', lan! > 1 ? lan! : null, false);
      return solo() || unknown;
  }
}

/** Labels a person may pick by hand for a console: only what its emulator can really do. */
export function correctionChoices(console: string): PlayerLabel[] {
  switch (capabilityOf(console).kind) {
    case 'netplay':
      return ['solo', 'cap', 'wifi', 'parsec'];
    case 'room':
      return console === 'Switch' ? ['solo', 'cap', 'parsec'] : ['solo', 'adhoc', 'wifi', 'parsec'];
    case 'lan':
      return ['solo', 'wifi', 'adhoc', 'parsec'];
    case 'adhoc':
      return ['solo', 'adhoc', 'parsec'];
    case 'stream':
      return ['solo', 'stream'];
    default:
      return ['solo', 'parsec'];
  }
}

export interface PlayerCorrection {
  label: PlayerLabel;
  max: number | null;
}

/** A correction, from this PC's form or from a friend's message, or null when it makes no sense for the console. */
export function cleanCorrection(console: string, raw: unknown): PlayerCorrection | null {
  const r = raw as PlayerCorrection | null;
  if (!r || typeof r !== 'object' || !correctionChoices(console).includes(r.label)) return null;
  if (r.label === 'solo') return { label: 'solo', max: 1 };
  const max = count(r.max);
  return { label: r.label, max: max !== undefined && max >= 2 && max <= 16 ? max : null };
}

/** A manual correction beats every automatic source. */
export function correctedInfo(console: string, c: PlayerCorrection, by: string | null = null): PlayersInfo {
  const cap = capabilityOf(console);
  const squad = c.label === 'cap' || c.label === 'adhoc' || c.label === 'stream' || (c.label === 'wifi' && cap.kind === 'lan') || (c.label === 'wifi' && console === '3DS');
  return {
    label: c.label,
    max: c.label === 'solo' ? 1 : c.max && squad ? Math.min(c.max, cap.max) : c.max,
    squad,
    source: by ? 'group' : 'manual',
    by,
  };
}

/** The biggest squad for a game: what the game takes, or what its emulator takes when nobody knows. */
export function squadMax(console: string, info: PlayersInfo | null | undefined): number {
  if (!info || !info.squad) return info?.label === 'solo' ? 1 : 0;
  return info.max || capabilityOf(console).max;
}

/** Title folded for comparing: no accents, case, articles moved to the end, tags or punctuation. */
export function foldTitle(s: string): string {
  return s
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .replace(/^(.*), (the|a|an|o|os|as)\b/i, '$2 $1')
    .normalize('NFD')
    .replace(/[\u0300-\u036f™®©]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '');
}

/** The part of a game code that sources agree on: AMKE out of CTR-P-AMKE, ULUS10336 out of ULUS-10336. */
export function sourceKey(console: string, code: string | null | undefined): string | null {
  const c = (code || '').trim().toUpperCase();
  switch (console) {
    case 'Switch': {
      const m = c.match(/^(0100[0-9A-F]{9})[0-9A-F]{3}$/);
      // Updates and DLC sit next to the base game: …000.
      return m ? `${m[1]}000` : null;
    }
    case '3DS':
      return c.match(/^(?:CTR|KTR)-[A-Z0-9]-([A-Z0-9]{4})/)?.[1] || (/^[A-Z0-9]{4}$/.test(c) ? c : null);
    case 'PS2':
    case 'PSP': {
      const m = c.match(/^([A-Z]{4})[-_ ]?(\d{3})\.?(\d{2})$/);
      return m ? `${m[1]}${m[2]}${m[3]}` : null;
    }
    case 'WiiU':
      // The last two characters are the publisher, which discs do not say.
      return c.match(/^(?:WUP-[A-Z]-)?([A-Z0-9]{4})(?:[A-Z0-9]{2})?$/)?.[1] || null;
    case 'DS':
    case 'GBA':
      return /^[A-Z0-9]{4}$/.test(c) ? c : null;
    default:
      return /^[A-Z0-9]{4,6}$/.test(c) ? c : null;
  }
}

/** The code a game is looked up by. On Wii U it is the product code: disc images do not tell the Title ID. */
export function codeOf(rom: { console: string; titleId?: string | null; productCode?: string | null; discId?: string | null }): string | null {
  return (rom.console === 'WiiU' ? rom.productCode : null) || rom.titleId || rom.productCode || rom.discId || null;
}

/** Everybody plays on the host's screen: only the host opens the game. */
export const playsOnHost = (console: string) => capabilityOf(console).kind === 'stream';

/** One key per game (not per file) for corrections, the same on every PC. */
export function gameKey(game: { console: string; title: string; titleId?: string | null }): string {
  const code = sourceKey(game.console, game.titleId);
  return `${game.console}:${code || `~${foldTitle(game.title).slice(0, 80)}`}`;
}
