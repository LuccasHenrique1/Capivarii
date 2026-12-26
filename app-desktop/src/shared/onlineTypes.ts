// Types shared by the main process (online service) and the renderer (wizard, Friends, Sessions, Settings).
// Nothing here carries a file path or a secret: this is exactly what the renderer is allowed to see.

export type TailscaleStage =
  | 'checking'
  | 'not-installed'
  | 'downloading'
  | 'installing'
  | 'daemon-down'
  | 'stopped'
  | 'needs-login'
  | 'logging-in'
  | 'connected'
  | 'error';

export interface TailscaleView {
  stage: TailscaleStage;
  /** Error code for the renderer to explain (see i18n keys ts_err_*). */
  errorCode?: string | null;
  /** Technical detail shown under the explanation (never contains secrets or paths). */
  message?: string | null;
  /** Linux, while stage is 'not-installed': the command that installs it. */
  command?: string | null;
  /** Login link while stage is 'logging-in', so the user can open it again. */
  authUrl?: string | null;
  /** Download progress 0..100 while stage is 'downloading'. */
  progress?: number | null;
  selfIp?: string | null;
  deviceName?: string | null;
  /** The signed-in Tailscale account (shown to its owner only, never sent to peers). */
  account?: string | null;
  tailnet?: string | null;
  version?: string | null;
  peersOnline: number;
  /** Moving to another network: the previous one is remembered and can be restored. */
  canGoBack?: boolean;
}

/** A network (tailnet) this PC has already signed in to. */
export interface TailscaleNetwork {
  id: string;
  tailnet: string;
  account: string;
  selected: boolean;
}

/** Rede Capivarias: everyone in the same tailnet. Sala aberta: the host shares only this PC (node sharing). */
export type OnlineMode = 'rede' | 'sala';

export type OnlineConsole = 'Switch' | '3DS' | 'GameCube' | 'Wii' | 'PSP' | 'DS';

export interface ConsoleOnlineSupport {
  emulator: string;
  /** Works in the same tailnet. */
  rede: boolean;
  /** Works when only the host's PC is shared (guests can reach the host, the host cannot reach guests). */
  sala: boolean;
  experimental: boolean;
  /** Default port the room listens on (shown and copied in the guide). */
  port: number;
  protocol: 'UDP' | 'TCP' | 'TCP/UDP';
}

// PS2 is not here on purpose: official PCSX2 has no online play (docs/etapa-5-confirmado.md).
// Host-centric emulators (everyone connects to the host) work in Sala aberta. LAN-style ones need every PC
// to reach every other PC, which node sharing does not allow, so they stay Rede-only.
export const ONLINE_SUPPORT: Record<OnlineConsole, ConsoleOnlineSupport> = {
  Switch: { emulator: 'Eden', rede: true, sala: true, experimental: false, port: 24872, protocol: 'UDP' },
  '3DS': { emulator: 'Azahar', rede: true, sala: true, experimental: true, port: 24872, protocol: 'UDP' },
  GameCube: { emulator: 'Dolphin', rede: true, sala: true, experimental: true, port: 2626, protocol: 'TCP/UDP' },
  Wii: { emulator: 'Dolphin', rede: true, sala: true, experimental: true, port: 2626, protocol: 'TCP/UDP' },
  PSP: { emulator: 'PPSSPP', rede: true, sala: false, experimental: true, port: 27312, protocol: 'TCP/UDP' },
  DS: { emulator: 'melonDS', rede: true, sala: false, experimental: true, port: 7064, protocol: 'UDP' },
};

export function onlineSupportFor(consoleName: string | null | undefined): ConsoleOnlineSupport | null {
  return (ONLINE_SUPPORT as Record<string, ConsoleOnlineSupport>)[consoleName || ''] || null;
}

export interface GameRef {
  title: string;
  console: string;
  titleId?: string | null;
}

/** A room as other Capivarii see it through the presence endpoint. */
export interface PublicRoom {
  id: string;
  mode: OnlineMode;
  console: string;
  emulator: string;
  game: GameRef;
  port: number;
  members: string[];
  max: number;
  startedAt: number;
}

/** What GET /capivarii/v1/presence returns. Read-only, size-limited, no paths. */
export interface PresenceDoc {
  app: 'capivarii';
  v: 1;
  name: string;
  /** data:image/(png|jpeg|webp);base64,... up to PRESENCE_AVATAR_MAX characters, or null. */
  avatar: string | null;
  status: 'menu' | 'playing';
  game: GameRef | null;
  room: PublicRoom | null;
  /** Squad id of this app, new every time it opens. Absent in versions without the squad (before 0.4.0). */
  id?: string | null;
  /** Version of the squad's messages. Absent before the 0.4.0 that was released. Two different ones cannot be in one squad. */
  proto?: number | null;
  squad?: PublicSquad | null;
}

/** The squad someone is in, as their friends see it. */
export interface PublicSquad {
  id: string;
  /** Who runs it: requests to enter go there. */
  authority: string;
  leader: string;
  leads: boolean;
  count: number;
}

export const PRESENCE_PATH = '/capivarii/v1/presence';
export const PRESENCE_AVATAR_MAX = 48 * 1024;
export const PRESENCE_MAX_BYTES = 64 * 1024;

export interface FriendView {
  /** Stable id: the Tailscale node id, or "guest:<ip>" for a Sala aberta guest. */
  id: string;
  ip: string;
  device: string;
  /** Tailscale user's display name (or login) for that device. */
  owner: string;
  mine: boolean;
  tailscaleOnline: boolean;
  /** This device was shared with me (I am a Sala aberta guest of it). */
  sharedWithMe: boolean;
  /** Learned from its queries to my presence server (it is a guest of my shared PC). */
  guest: boolean;
  presence: PresenceDoc | null;
  lastSeen: number | null;
  /** This person is in another network: they came in through shared machines, or this PC did. */
  member: boolean;
  fake?: boolean;
}

/** One line of guidance, as an i18n key plus parameters (translated in the renderer). */
export interface GuideStep {
  key: string;
  params?: Record<string, string | number>;
  /** Values the user may need to type in the emulator, each with a copy button. labelKey is an i18n key. */
  copy?: { labelKey: string; value: string }[];
}

export interface RoomMemberView {
  name: string;
  host: boolean;
  self: boolean;
}

export interface MyRoomView {
  role: 'host' | 'guest';
  id: string;
  mode: OnlineMode;
  console: string;
  emulator: string;
  game: GameRef;
  hostName: string;
  hostIp: string;
  port: number;
  members: RoomMemberView[];
  max: number;
  startedAt: number;
  /** Host: the Eden room server process is running. */
  serverRunning: boolean;
  /** What was done automatically, one short line each. */
  automatic: GuideStep[];
  /** What the user still has to do in the emulator. */
  steps: GuideStep[];
  experimental: boolean;
}

export interface CredentialView {
  saved: boolean;
  /** ISO date the API access token expires, when known. */
  expires: string | null;
  encryptionAvailable: boolean;
}

export interface OnlineView {
  tailscale: TailscaleView;
  presence: { listening: boolean; address: string | null; error: string | null };
  friends: FriendView[];
  room: MyRoomView | null;
  credential: CredentialView;
  /** Dev builds only: a fake friend is injected. Always false in release builds. */
  fakePeer: boolean;
  /** The Windows Firewall may ask about Capivarii the first time the presence server listens. */
  firewallNoticePending: boolean;
  /** Places in the network. `exact`: Tailscale said so (the owner's PC); otherwise it is what this PC can see. */
  team: { members: number; limit: number; pending: number; exact: boolean };
  /** Invitations made on this PC and not used yet, newest first. */
  sent: { id: string; name: string; kind: 'member' | 'guest'; code: string; at: number }[];
  /** The invitation being used on this PC. */
  join: JoinView | null;
}

export interface JoinView {
  from: string;
  kind: 'member' | 'guest';
  links: number;
  accepted: number;
  /** A link is open in the browser, waiting for a click there. */
  opened: boolean;
  done: boolean;
}

/** Users in Tailscale's free plan (docs/etapa-5-confirmado.md). */
export const MEMBER_LIMIT = 6;

export interface RoomTestStep {
  key: string;
  ok: boolean;
  params?: Record<string, string | number>;
  detail?: string;
}

export interface RoomTestResult {
  ok: boolean;
  steps: RoomTestStep[];
}

export interface HostRequest {
  romPath: string;
  console: string;
  title: string;
  titleId?: string | null;
  discId?: string | null;
  ps2ElfCrc?: string | null;
  mode: OnlineMode;
}

export type OnlineResult<T = {}> = ({ ok: true } & T) | { ok: false; code: string; detail?: string };

export interface JoinRequest {
  friendId: string;
  romPath: string;
  console: string;
  title: string;
  titleId?: string | null;
  discId?: string | null;
  ps2ElfCrc?: string | null;
}
