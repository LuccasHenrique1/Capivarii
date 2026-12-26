// Capivarii online: Tailscale state, presence, friends, rooms and invites. All state the renderer sees goes
// through view() and the 'online:update' event.
import { app, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { Storage } from '../library/storage.js';
import { EmulatorManager } from '../emulators/manager.js';
import { EDEN_ROOM_PORT } from '../../shared/online.js';
import {
  onlineSupportFor,
  PRESENCE_AVATAR_MAX,
  type FriendView,
  type GameRef,
  type GuideStep,
  type HostRequest,
  type JoinRequest,
  type MyRoomView,
  type OnlineMode,
  type OnlineResult,
  type OnlineView,
  MEMBER_LIMIT,
  type JoinView,
  type PublicRoom,
  type TailscaleNetwork,
  type PresenceDoc,
  type RoomTestResult,
  type RoomTestStep,
  type TailscaleView,
} from '../../shared/onlineTypes.js';
import { packInvite, readInvite } from '../../shared/inviteCode.js';
import { joinProgress, SecretFile, type Joining, type SentInvite } from './joining.js';
import { SquadNet } from '../squad/net.js';
import type { Up } from '../squad/wire.js';
import { TailscaleCli, TailscaleDaemonDownError, TailscaleNotInstalledError, TailscaleOperatorError, type TsPeer, type TsStatus } from './tailscale.js';
import { allowUser, RootError, startService, thisInstallCommand } from './linuxSetup.js';
import { downloadInstaller, InstallError, verifyAndInstall } from './installer.js';
import { PresenceServer, fetchPresence, type Visitor } from './presence.js';
import { cleanAvatar, edenNickname, isTailscaleIPv4 } from './guard.js';
import { SQUAD_PROTO } from '../../shared/squad.js';
import { CredentialStore, InviteError } from './invites.js';
import {
  EdenRoomServer,
  azaharConfigPath,
  edenConfigPath,
  isEdenExe,
  isProcessRunning,
  probeEnetRoom,
  roomCommandFor,
  writeEdenMultiplayer,
} from './eden.js';

type FakeModule = typeof import('./fakePeer.js');
type TestNet = import('./testNet.js').TestNetCli;

/** What the squad needs from here, and what it is told. */
export interface SquadHooks {
  me: string;
  publicSquad: () => PresenceDoc['squad'];
  onStream: (id: string) => void;
  onUp: (id: string, msg: Up) => { ok: true } | { ok: false; code: string };
  onDown: (id: string, msg: any) => void;
}

interface RoomState {
  role: 'host' | 'guest';
  id: string;
  mode: OnlineMode;
  console: string;
  emulator: string;
  game: GameRef;
  hostName: string;
  hostIp: string;
  hostFriendId: string | null;
  port: number;
  max: number;
  startedAt: number;
  serverRunning: boolean;
  automatic: GuideStep[];
  steps: GuideStep[];
  experimental: boolean;
  launchedEmulator: boolean;
  hostMembers: string[];
}

class OnlineFailure extends Error {
  constructor(public readonly code: string, detail?: string) {
    super(detail || code);
  }
}

const HOST_MEMBER_TTL = 15_000;
const GUEST_TTL = 20_000;

export class OnlineService {
  private cli = new TailscaleCli();
  private ts: TailscaleView = { stage: 'checking', peersOnline: 0 };
  private status: TsStatus | null = null;
  private busy: 'install' | 'login' | null = null;
  /** While moving to another network: where to go back to, and how to tell the old connection from the new one. */
  private moving: { fromId: string | null; nodeId: string; done: boolean } | null = null;
  private presenceCache = new Map<string, { doc: PresenceDoc | null; reachable: boolean; at: number; misses: number }>();
  private visitors = new Map<string, Visitor>();
  private room: RoomState | null = null;
  private activity: { status: 'menu' | 'playing'; game: GameRef | null } = { status: 'menu', game: null };
  private statusTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private emitTimer: NodeJS.Timeout | null = null;
  private pollCycle = 0;
  private fake: FakeModule | null = null;
  private fakeHostJoinAt = 0;
  private presence: PresenceServer;
  private roomServer: EdenRoomServer;
  private credentials: CredentialStore;
  /** Dev builds only: several apps on one PC (docs/teste-online.md). */
  testNet: TestNet | null = null;
  net: SquadNet | null = null;
  private hooks: SquadHooks | null = null;
  private sentFile: SecretFile<SentInvite[]>;
  private joinFile: SecretFile<Joining>;
  private sent: SentInvite[] = [];
  private joining: Joining | null = null;
  private team: { members: number; pending: number } | null = null;
  private teamAt = 0;

  constructor(
    private readonly storage: Storage,
    private readonly send: (channel: string, payload: unknown) => void
  ) {
    this.credentials = CredentialStore.forUserData(app.getPath('userData'));
    this.sentFile = new SecretFile(path.join(app.getPath('userData'), 'convites.bin'));
    this.joinFile = new SecretFile(path.join(app.getPath('userData'), 'convite-em-uso.bin'));
    this.sent = this.sentFile.read() || [];
    this.joining = this.joinFile.read();
    this.presence = new PresenceServer({
      whois: async (ip) => {
        const w = await this.cli.whois(ip);
        return w ? { nodeId: w.nodeId, device: w.device, displayName: w.displayName, login: w.login } : null;
      },
      presence: () => this.myPresence(),
      currentRoomId: () => (this.room?.role === 'host' ? this.room.id : null),
      onVisitor: (v) => this.noteVisitor(v),
      squad: (req, res, who, ip) => this.net?.handle(req, res, who, ip) ?? false,
      allowed: (ip) => (this.testNet ? ip.startsWith('127.0.47.') : isTailscaleIPv4(ip)),
    });
    this.roomServer = new EdenRoomServer(() => {
      if (this.room?.role === 'host') {
        this.room.serverRunning = false;
        this.emit();
      }
    });
  }

  async start() {
    if (__CAPIVARII_DEV__ && process.env.CAPIVARII_FAKE_PEER === '1') {
      this.fake = await import('./fakePeer.js');
    }
    if (__CAPIVARII_DEV__ && process.env.CAPIVARII_TEST_NET) {
      const { TestNetCli } = await import('./testNet.js');
      this.cli = this.testNet = new TestNetCli(process.env.CAPIVARII_TEST_NET);
      if (!this.testNet.me.fresh && !this.testNet.me.guest) this.sent = [{ id: 'test', name: 'Rafa', kind: 'guest', code: 'CAPI-teste', at: Date.now() - 86_400_000, links: [] }];
    }
    await this.refreshStatus();
    this.schedule();
  }

  /** The squad rides on this service's server, whois check and friend list. */
  attachSquad(hooks: SquadHooks) {
    this.hooks = hooks;
    this.net = new SquadNet({
      me: () => hooks.me,
      onStream: (id) => hooks.onStream(id),
      onDown: (id, msg) => hooks.onDown(id, msg),
      onUp: (id, msg, who, ip) => {
        if (msg.t === 'presence') {
          const key = who.nodeId || ip;
          const v = this.visitors.get(key);
          this.noteVisitor({ ip, who, name: msg.doc.name, roomId: v?.roomId || null, lastSeen: Date.now(), presence: { ...msg.doc, id } });
        }
        return hooks.onUp(id, msg);
      },
      localAddress: () => this.localAddress(),
    });
  }

  private localAddress(): string | undefined {
    return this.testNet?.me.ip;
  }

  /** The person behind a squad id, as this PC sees them. */
  friendBySquadId(id: string): FriendView | null {
    return this.friends().find((f) => f.presence?.id === id) || null;
  }

  stop() {
    this.net?.close();
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.roomServer.stop();
    this.cli.cancelLogin();
    void this.presence.close();
  }

  // ---------------------------------------------------------------- view

  view(): OnlineView {
    const settings = this.storage.getConfig().settings as any;
    return {
      tailscale: { ...this.ts, canGoBack: !!this.moving?.fromId },
      presence: { listening: this.presence.listening, address: this.presence.address, error: this.presence.error },
      friends: this.friends(),
      room: this.roomView(),
      credential: { ...this.credentials.view(), encryptionAvailable: this.credentials.encryptionAvailable() },
      fakePeer: !!this.fake,
      firewallNoticePending: !settings.onlineFirewallNoticeSeen,
      team: this.team ? { ...this.team, limit: MEMBER_LIMIT, exact: true } : { members: this.membersSeen(), pending: 0, limit: MEMBER_LIMIT, exact: false },
      sent: this.sent.map(({ id, name, kind, code, at }) => ({ id, name, kind, code, at })),
      join: this.joinView(),
    };
  }

  /** Accounts with a machine here, me included. On a guest's PC: the people who shared theirs. */
  private membersSeen(): number {
    const st = this.status;
    if (this.ts.stage !== 'connected' || !st) return 0;
    const shared = st.peers.filter((p) => p.sharedWithMe);
    const own = st.peers.filter((p) => !p.sharedWithMe && !p.guest);
    if (shared.length && !own.length) return new Set(shared.map((p) => p.userId)).size;
    return new Set([st.self?.userId, ...own.map((p) => p.userId)].filter(Boolean)).size;
  }

  private joinView(): JoinView | null {
    const j = this.joining;
    if (!j) return null;
    const p = joinProgress(j, this.joinFacts());
    return { from: j.code.from, kind: j.code.kind, links: j.code.links.length, accepted: p.accepted, opened: j.opened >= 0 && j.opened === p.next, done: p.done };
  }

  private joinFacts() {
    const shared = (this.status?.peers || []).filter((p) => p.sharedWithMe).flatMap((p) => [p.hostName, p.dnsName.split('.')[0]]);
    return { connected: this.ts.stage === 'connected', net: this.status?.suffix || null, shared };
  }

  private emit() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.send('online:update', this.view());
    }, 80);
  }

  dismissFirewallNotice() {
    this.storage.updateSettings({ onlineFirewallNoticeSeen: true } as any);
    this.emit();
  }

  // ---------------------------------------------------------------- Tailscale state

  private schedule() {
    if (this.statusTimer) clearTimeout(this.statusTimer);
    const connected = this.ts.stage === 'connected';
    this.statusTimer = setTimeout(async () => {
      await this.refreshStatus();
      this.schedule();
    }, connected ? 5000 : this.busy ? 2000 : 3000);
    if (!this.pollTimer) this.pollLoop();
  }

  /** When the Tailscale tray app was last started from here. */
  private trayStartedAt = 0;

  /**
   * On Windows tailscaled only leaves "NoState" while its tray app runs: without it, neither a saved login nor a new
   * one ever connects. Our silent install does not open the app, so Capivarii has to.
   */
  private startTray(): boolean {
    if (process.platform !== 'win32') return false;
    this.trayStartedAt = Date.now();
    return this.openTailscaleApp().ok;
  }

  private setTs(next: Partial<TailscaleView>) {
    this.ts = { ...this.ts, ...next };
    this.emit();
  }

  async refreshStatus(): Promise<OnlineView> {
    if (this.busy === 'install') return this.view();
    try {
      const st = await this.cli.status();
      this.status = st;
      const asleep = st.backendState === 'NoState';
      // Once per run by itself: someone who closes the tray app on purpose keeps it closed until they press the button.
      if (asleep && !this.trayStartedAt) this.startTray();
      const peersOnline = st.peers.filter((p) => p.online).length;
      const account = st.self ? st.users.get(st.self.userId)?.login || null : null;
      const base = {
        selfIp: st.self?.ip || null,
        deviceName: st.self?.hostName || null,
        account,
        tailnet: st.tailnet,
        command: null,
        version: st.version,
        peersOnline,
        errorCode: null,
        message: null,
        progress: null,
      };
      const stillOld = this.busy === 'login' && !!this.moving && !this.moving.done && st.self?.nodeId === this.moving.nodeId;
      if (st.backendState === 'Running' && st.self?.ip && !stillOld) {
        if (this.moving) {
          this.moving = null;
          this.forgetPeers();
        }
        if (this.busy === 'login') {
          this.busy = null;
          this.cli.cancelLogin();
        }
        this.setTs({ ...base, stage: 'connected', authUrl: null });
        await this.presence.bind(st.self.ip);
        void this.advanceJoin();
        void this.refreshTeam();
      } else {
        await this.presence.bind(null);
        if (st.backendState === 'NeedsMachineAuth') {
          this.busy = null;
          this.setTs({ ...base, stage: 'needs-login', errorCode: 'machine-auth' });
        } else if (this.busy === 'login') this.setTs({ ...base, stage: 'logging-in', authUrl: st.authUrl || this.ts.authUrl || null });
        else if (st.backendState === 'Stopped') this.setTs({ ...base, stage: 'stopped' });
        else if (st.backendState === 'Starting' || (asleep && Date.now() - this.trayStartedAt < 20_000)) this.setTs({ ...base, stage: 'checking' });
        else this.setTs({ ...base, stage: 'needs-login' });
      }
    } catch (err: any) {
      this.status = null;
      await this.presence.bind(null);
      if (err instanceof TailscaleNotInstalledError) this.setTs({ stage: 'not-installed', selfIp: null, peersOnline: 0, errorCode: null, message: null, command: process.platform === 'linux' ? thisInstallCommand() : null });
      else if (err instanceof TailscaleDaemonDownError) this.setTs({ stage: 'daemon-down', selfIp: null, peersOnline: 0, errorCode: 'daemon-down', message: null });
      else this.setTs({ stage: 'error', selfIp: null, peersOnline: 0, errorCode: 'status', message: String(err?.message || err).slice(0, 200) });
    }
    return this.view();
  }

  async install(): Promise<OnlineResult> {
    if (this.busy) return { ok: false, code: 'busy' };
    if (this.ts.stage !== 'not-installed' && this.ts.stage !== 'error') return { ok: false, code: 'already-installed' };
    this.busy = 'install';
    try {
      this.setTs({ stage: 'downloading', progress: 0, errorCode: null, message: null });
      const file = await downloadInstaller((percent) => this.setTs({ progress: percent }));
      this.setTs({ stage: 'installing', progress: null });
      const { rebootRequired } = await verifyAndInstall(file);
      this.busy = null;
      // Give the service a moment to start, then pick up the new state.
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const after = (await this.refreshStatus()).tailscale.stage;
        if (after !== 'not-installed' && after !== 'daemon-down') break;
      }
      return rebootRequired ? { ok: false, code: 'reboot-required' } : { ok: true };
    } catch (err: any) {
      this.busy = null;
      const code = err instanceof InstallError ? err.code : 'download';
      this.setTs({ stage: 'error', errorCode: `install-${code}`, message: String(err?.message || err).slice(0, 300), progress: null });
      return { ok: false, code: `install-${code}`, detail: String(err?.message || '') };
    }
  }

  /** Runs it again after the person allows this user, once, in the system's password window (Linux). */
  private async asOperator<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if (!(err instanceof TailscaleOperatorError)) throw err;
      const allowed = await allowUser(this.cli.exe());
      if (allowed !== 'ok') throw new RootError(allowed);
      return action();
    }
  }

  /** Turns the service on: through the tray app on Windows, through systemd on Linux. */
  async startTailscale(): Promise<OnlineResult> {
    if (process.platform !== 'linux') return this.openTailscaleApp();
    const res = await startService();
    if (res !== 'ok') return { ok: false, code: `root-${res}` };
    await this.refreshStatus();
    return { ok: true };
  }

  async login(): Promise<OnlineResult> {
    if (this.busy === 'install') return { ok: false, code: 'busy' };
    try {
      if (this.ts.stage === 'stopped') {
        await this.asOperator(() => this.cli.up());
        await this.refreshStatus();
        return { ok: true };
      }
      this.busy = 'login';
      this.setTs({ stage: 'logging-in', errorCode: null, message: null, authUrl: null });
      if (this.status?.backendState === 'NoState' && this.startTray()) {
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          const stage = (await this.refreshStatus()).tailscale.stage;
          if (stage === 'connected') return { ok: true }; // the saved login was enough
          if (this.status?.backendState !== 'NoState') break;
        }
      }
      const url = await this.asOperator(() => this.cli.login((ok) => {
        if (ok) {
          if (this.moving) this.moving.done = true;
          void this.refreshStatus();
        } else if (this.moving && this.status?.backendState !== 'NeedsMachineAuth') void this.goBack();
      }, !!this.moving && this.status?.backendState === 'Running'));
      if (!url && this.moving) this.moving.done = true;
      if (url) {
        this.setTs({ authUrl: url });
        await this.openPage(url);
      }
      await this.refreshStatus();
      return { ok: true };
    } catch (err: any) {
      if (this.moving?.fromId) {
        await this.goBack();
        if (err instanceof RootError) return { ok: false, code: `root-${err.why}` };
        return { ok: false, code: 'login', detail: String(err?.message || '') };
      }
      this.busy = null;
      if (err instanceof RootError) {
        await this.refreshStatus();
        return { ok: false, code: `root-${err.why}` };
      }
      this.setTs({ stage: 'error', errorCode: 'login', message: String(err?.message || err).slice(0, 200) });
      return { ok: false, code: 'login', detail: String(err?.message || '') };
    }
  }

  // ---------------------------------------------------------------- networks (tailnets)

  /** Nothing learnt about the devices of one network is valid in another. */
  private forgetPeers() {
    this.net?.reset();
    this.presenceCache.clear();
    this.visitors.clear();
  }

  async networks(): Promise<TailscaleNetwork[]> {
    try {
      return await this.cli.networks();
    } catch {
      return [];
    }
  }

  /** Move to a network this PC already signed in to. */
  async switchNetwork(id: string): Promise<OnlineResult> {
    if (this.room) return { ok: false, code: 'in-room' };
    if (this.busy) return { ok: false, code: 'busy' };
    const target = (await this.networks()).find((n) => n.id === id);
    if (!target) return { ok: false, code: 'network' };
    return this.moveTo(id);
  }

  private async moveTo(id: string): Promise<OnlineResult> {
    this.moving = null;
    this.forgetPeers();
    this.setTs({ stage: 'checking', authUrl: null, errorCode: null, message: null });
    let failure = '';
    try {
      await this.asOperator(() => this.cli.switchTo(id));
    } catch (err: any) {
      failure = String(err?.message || err).slice(0, 200);
    }
    for (let i = 0; i < 15; i++) {
      await this.refreshStatus();
      if (this.status && !['Starting', 'NoState'].includes(this.status.backendState)) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return failure ? { ok: false, code: 'network', detail: failure } : { ok: true };
  }

  /** Sign in to another network in the browser, remembering this one. */
  async joinOtherNetwork(): Promise<OnlineResult> {
    if (this.room) return { ok: false, code: 'in-room' };
    if (this.busy) return { ok: false, code: 'busy' };
    const from = (await this.networks()).find((n) => n.selected);
    // Without a way back a dropped login would leave this PC signed out.
    if (this.ts.stage === 'connected' && !from) return { ok: false, code: 'network' };
    if (this.ts.stage === 'connected') this.moving = { fromId: from!.id, nodeId: this.status?.self?.nodeId || '', done: false };
    return this.login();
  }

  /** Drop the login to another network and return to the previous one. */
  async goBack(): Promise<OnlineResult> {
    const id = this.moving?.fromId;
    if (!id) return { ok: false, code: 'network' };
    this.cli.cancelLogin();
    this.busy = null;
    return this.moveTo(id);
  }

  private async openPage(url: string): Promise<void> {
    if (__CAPIVARII_DEV__ && this.testNet) return this.testNet.opened(url);
    await shell.openExternal(url);
  }

  openLoginAgain() {
    const url = this.ts.authUrl;
    if (url && /^https:\/\/login\.tailscale\.com\//.test(url)) void this.openPage(url);
  }

  /** Start the official Tailscale app (which also starts its service), when the service is not running. */
  openTailscaleApp(): OnlineResult {
    const root = process.env.ProgramFiles || 'C:\\Program Files';
    const ipn = path.join(root, 'Tailscale', 'tailscale-ipn.exe');
    if (!fs.existsSync(ipn)) return { ok: false, code: 'not-installed' };
    const child = spawn(ipn, [], { detached: true, stdio: 'ignore' });
    child.on('error', (err) => console.error('Could not start the Tailscale app:', err));
    child.unref();
    return { ok: true };
  }

  // ---------------------------------------------------------------- presence & friends

  private myPresence(): PresenceDoc {
    const cfg = this.storage.getConfig();
    const share = (cfg.settings as any).shareLastGame !== false;
    const avatar = cfg.profile.avatarDataUrl && cfg.profile.avatarDataUrl.length <= PRESENCE_AVATAR_MAX ? cleanAvatar(cfg.profile.avatarDataUrl) : null;
    const room = this.room;
    return {
      app: 'capivarii',
      v: 1,
      name: (cfg.profile.name || 'Jogador').slice(0, 32),
      avatar,
      status: this.activity.status,
      game: share ? this.activity.game : null,
      room:
        room && room.role === 'host'
          ? {
              id: room.id,
              mode: room.mode,
              console: room.console,
              emulator: room.emulator,
              game: room.game,
              port: room.port,
              members: this.hostMembers().map((m) => m.name),
              max: room.max,
              startedAt: room.startedAt,
            }
          : null,
      id: this.hooks?.me || null,
      proto: SQUAD_PROTO,
      squad: this.hooks?.publicSquad() || null,
    };
  }

  private noteVisitor(v: Visitor) {
    const key = v.who.nodeId || v.ip;
    const before = this.visitors.get(key);
    // Asking for my presence says nothing about theirs.
    if (v.presence === undefined) v.presence = before?.presence;
    this.visitors.set(key, v);
    if (this.visitors.size > 256) {
      const oldest = [...this.visitors.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
      if (oldest) this.visitors.delete(oldest[0]);
    }
    if (!before || before.roomId !== v.roomId || JSON.stringify(before.presence) !== JSON.stringify(v.presence) || Date.now() - before.lastSeen > GUEST_TTL) this.emit();
  }

  setActivity(status: 'menu' | 'playing', game: GameRef | null) {
    this.activity = { status, game: status === 'playing' ? game : null };
    this.emit();
  }

  onGameExit() {
    this.setActivity('menu', null);
    if (this.room) this.room.launchedEmulator = false;
    void this.leave();
  }

  private async pollLoop() {
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollPeers();
      } catch {
        // keep polling
      }
      this.pollTimer = null;
      this.pollLoop();
    }, 4000);
  }

  private async pollPeers() {
    this.pollCycle++;
    const st = this.status;
    if (!st || this.ts.stage !== 'connected') return;
    const name = (this.storage.getConfig().profile.name || '').slice(0, 32);
    // Nobody can connect to a guest: they come to us.
    const online = st.peers.filter((p) => p.online && !p.guest);
    await Promise.all(
      online.map(async (peer) => {
        const cached = this.presenceCache.get(peer.nodeId);
        // Back off from peers that never answer (no Capivarii there): ask every 5th cycle.
        if (cached && cached.misses >= 3 && this.pollCycle % 5 !== 0) return;
        const headers: Record<string, string> = {};
        // Percent-encoded: HTTP header values must stay ASCII.
        if (name) headers['X-Capivarii-Name'] = encodeURIComponent(name);
        if (this.room?.role === 'guest' && this.room.hostIp === peer.ip) headers['X-Capivarii-Room'] = this.room.id;
        const { doc, reachable } = await fetchPresence(peer.ip, headers, 2500, undefined, this.localAddress());
        this.presenceCache.set(peer.nodeId, {
          doc,
          reachable,
          at: Date.now(),
          misses: doc ? 0 : (cached?.misses || 0) + 1,
        });
      })
    );
    this.syncSquad(online);
    // Guest: follow the host's room (members, and whether it still exists).
    if (this.room?.role === 'guest') {
      const host = this.friends().find((f) => f.id === this.room!.hostFriendId);
      const hostRoom = host?.presence?.room;
      if (hostRoom && hostRoom.id === this.room.id) this.room.hostMembers = hostRoom.members;
    }
    this.emit();
  }

  private syncSquad(online: TsPeer[]) {
    if (!this.net) return;
    const people = online.flatMap((p) => {
      const doc = this.presenceCache.get(p.nodeId)?.doc;
      return doc?.id ? [{ id: doc.id, ip: p.ip, nodeId: p.nodeId, guestOf: p.sharedWithMe }] : [];
    });
    this.net.sync(people);
    // A guest cannot be asked, so it tells.
    for (const p of people) if (p.guestOf) void this.net.post(p.id, { t: 'presence', doc: this.myPresence() });
  }

  /** Is this PC a guest of that person's? */
  isGuestOf(id: string): boolean {
    return !!this.friendBySquadId(id)?.sharedWithMe;
  }

  friends(): FriendView[] {
    const now = Date.now();
    const st = this.status;
    const list: FriendView[] = [];
    const seen = new Set<string>();
    if (st && this.ts.stage === 'connected') {
      for (const p of st.peers) {
        const visitor = p.guest ? this.visitors.get(p.nodeId) : undefined;
        const guestDoc = visitor && now - visitor.lastSeen < GUEST_TTL ? visitor.presence || null : null;
        const cached = this.presenceCache.get(p.nodeId);
        const user = st.users.get(p.userId);
        const fresh = cached && now - cached.at < 20_000;
        list.push({
          id: p.nodeId,
          ip: p.ip,
          device: p.hostName || p.dnsName.split('.')[0] || p.ip,
          owner: user?.displayName || user?.login || '',
          mine: !!st.self && p.userId === st.self.userId,
          tailscaleOnline: p.online || !!guestDoc,
          sharedWithMe: p.sharedWithMe,
          guest: p.guest,
          member: !p.guest && !p.sharedWithMe,
          presence: guestDoc || (p.online && fresh ? cached!.doc : null),
          lastSeen: p.online || guestDoc ? now : visitor?.lastSeen || p.lastSeen,
        });
        seen.add(p.ip);
      }
    }
    // Guests of my shared PC: they are not in my peer list; I only know them from their queries.
    for (const v of this.visitors.values()) {
      if (seen.has(v.ip) || now - v.lastSeen > 10 * 60_000) continue;
      list.push({
        id: `guest:${v.who.nodeId || v.ip}`,
        ip: v.ip,
        device: v.who.device,
        owner: v.name || v.who.displayName,
        mine: false,
        tailscaleOnline: now - v.lastSeen < GUEST_TTL,
        sharedWithMe: false,
        guest: true,
        member: false,
        presence: now - v.lastSeen < GUEST_TTL ? v.presence || null : null,
        lastSeen: v.lastSeen,
      });
    }
    if (this.fake) list.push(...this.fake.fakeFriends(now));
    const rank = (f: FriendView) => (f.presence ? 0 : f.tailscaleOnline ? 1 : 2);
    return list.sort((a, b) => rank(a) - rank(b) || (a.presence?.name || a.owner || a.device).localeCompare(b.presence?.name || b.owner || b.device));
  }

  // ---------------------------------------------------------------- rooms

  private hostMembers(): { name: string; self: boolean; host: boolean }[] {
    const room = this.room;
    if (!room) return [];
    const me = (this.storage.getConfig().profile.name || 'Jogador').slice(0, 32);
    if (room.role === 'guest') {
      return room.hostMembers.map((name, i) => ({ name, self: false, host: i === 0 }));
    }
    const now = Date.now();
    const members = [{ name: me, self: true, host: true }];
    for (const v of this.visitors.values()) {
      if (v.roomId === room.id && now - v.lastSeen < HOST_MEMBER_TTL) members.push({ name: v.name, self: false, host: false });
    }
    if (this.fake && this.fakeHostJoinAt && now >= this.fakeHostJoinAt) {
      members.push({ name: this.fake.FAKE_GUEST_NAME, self: false, host: false });
    }
    return members.slice(0, room.max);
  }

  private roomView(): MyRoomView | null {
    const room = this.room;
    if (!room) return null;
    const me = (this.storage.getConfig().profile.name || 'Jogador').slice(0, 32);
    let members = this.hostMembers();
    if (room.role === 'guest' && !members.some((m) => m.name === me)) {
      members = [...members, { name: me, self: true, host: false }];
    } else if (room.role === 'guest') {
      members = members.map((m) => (m.name === me && !m.host ? { ...m, self: true } : m));
    }
    return {
      role: room.role,
      id: room.id,
      mode: room.mode,
      console: room.console,
      emulator: room.emulator,
      game: room.game,
      hostName: room.hostName,
      hostIp: room.hostIp,
      port: room.port,
      members,
      max: room.max,
      startedAt: room.startedAt,
      serverRunning: room.serverRunning,
      automatic: room.automatic,
      steps: room.steps,
      experimental: room.experimental,
    };
  }

  private edenExe(): string | null {
    const custom = this.storage.getConfig().settings.customEmulatorPaths?.Switch;
    return EmulatorManager.detectEden(custom || undefined).executablePath || null;
  }

  private nickname(): string {
    return edenNickname(this.storage.getConfig().profile.name || '');
  }

  private launchOptions(req: { romPath: string; discId?: string | null; ps2ElfCrc?: string | null }, extra: Record<string, unknown>) {
    return {
      romPath: req.romPath,
      discId: req.discId || null,
      ps2ElfCrc: req.ps2ElfCrc || null,
      ...extra,
      appResourceDir: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'src', 'renderer', 'assets'),
      code: 'TAILSCALE',
      title: (req as { title?: string }).title,
    };
  }

  private async launch(consoleName: string, opts: any): Promise<void> {
    const cfg = this.storage.getConfig();
    opts.customExecutable = cfg.settings.customEmulatorPaths?.[consoleName] || null;
    const res = await EmulatorManager.launchGame(consoleName, opts);
    if (!res.success) throw new OnlineFailure('launch-failed', res.message.replace(/[A-Za-z]:\\[^\s]+/g, '…'));
    if (typeof opts.romPath === 'string') this.storage.recordPlayed(opts.romPath);
  }

  async host(req: HostRequest): Promise<OnlineResult<{ room: MyRoomView }>> {
    try {
      const support = onlineSupportFor(req.console);
      if (!support) throw new OnlineFailure('console-unsupported');
      if (req.mode === 'sala' && !support.sala) throw new OnlineFailure('sala-unsupported');
      if (!fs.existsSync(req.romPath)) throw new OnlineFailure('rom-missing');
      let selfIp = this.ts.stage === 'connected' ? this.ts.selfIp : null;
      // Dev builds with the fake peer only: host on a stand-in IP so the host screens can be checked without Tailscale.
      if (!selfIp && __CAPIVARII_DEV__ && this.fake) selfIp = this.fake.FAKE_SELF_IP;
      if (!selfIp) throw new OnlineFailure('not-connected');
      await this.leave();

      const id = randomBytes(8).toString('hex').slice(0, 10);
      const game: GameRef = { title: req.title.slice(0, 120), console: req.console, titleId: req.titleId || null };
      const nick = this.nickname();
      const port = support.port;
      const room: RoomState = {
        role: 'host',
        id,
        mode: req.mode,
        console: req.console,
        emulator: support.emulator,
        game,
        hostName: (this.storage.getConfig().profile.name || 'Jogador').slice(0, 32),
        hostIp: selfIp,
        hostFriendId: null,
        port,
        max: 8,
        startedAt: Date.now(),
        serverRunning: false,
        automatic: [],
        steps: [],
        experimental: support.experimental,
        launchedEmulator: false,
        hostMembers: [],
      };

      if (req.console === 'Switch') {
        const eden = this.edenExe();
        if (!eden || !isEdenExe(eden)) throw new OnlineFailure('eden-not-found');
        if (await isProcessRunning(path.basename(eden))) throw new OnlineFailure('eden-open');
        const roomName = `Capivarii - ${nick}`;
        let guiRoom = false;
        try {
          await this.roomServer.start(eden, {
            bindIp: selfIp,
            port,
            roomName,
            gameName: game.title,
            gameIdHex: game.titleId && /^[0-9A-F]{16}$/.test(game.titleId) ? game.titleId : null,
            maxMembers: room.max,
            workDir: path.join(app.getPath('userData'), 'eden-room'),
          });
          room.serverRunning = true;
          room.automatic.push({ key: 'auto_room_started', params: { ip: selfIp, port } });
        } catch (err: any) {
          if (String(err?.message).startsWith('ROOM_EXITED')) throw new OnlineFailure('room-start-failed', String(err.message).split(':').slice(2).join(':'));
          // This Eden build has no dedicated room server: the host creates the room inside Eden instead.
          guiRoom = true;
          room.steps.push({
            key: 'step_eden_create_room',
            copy: [
              { labelKey: 'copy_room_name', value: roomName },
              { labelKey: 'copy_port', value: String(port) },
            ],
          });
        }
        writeEdenMultiplayer(edenConfigPath(eden), { nickname: nick, ip: selfIp, port, roomName, roomPort: port, maxPlayers: room.max });
        room.automatic.push(
          guiRoom
            ? { key: 'auto_eden_room_prefilled', params: { name: roomName, port } }
            : { key: 'auto_eden_prefilled', params: { ip: selfIp, port, nick } },
        );
        // With the room made inside Eden's own window there is nothing for eden-cli to join, and the host is in it already.
        const useCli = !guiRoom && !!(this.storage.getConfig().settings as any).edenCliJoin && !!EmulatorManager.findEdenCli(eden);
        await this.launch('Switch', this.launchOptions(req, { isHost: true, localOnly: true, edenCliJoin: useCli ? `${nick}@${selfIp}:${port}` : null, netplay: useCli ? null : { nickname: nick, ip: selfIp, port } }));
        room.launchedEmulator = true;
        room.automatic.push({ key: useCli ? 'auto_eden_cli_join' : 'auto_game_launched', params: { title: game.title } });
        if (!useCli && !guiRoom) {
          room.steps.push({
            key: 'step_eden_direct_connect_host',
            copy: [
              { labelKey: 'copy_ip', value: selfIp },
              { labelKey: 'copy_port', value: String(port) },
              { labelKey: 'copy_nickname', value: nick },
            ],
          });
        }
      } else {
        this.prepareOtherEmulator(room, req, selfIp, true, nick);
        await this.launch(req.console, this.launchOptions(req, { isHost: true, localOnly: false, onlineHostIp: selfIp, netplay: this.netplayFor(req.console, nick, selfIp, port) }));
        room.launchedEmulator = true;
        room.automatic.push({ key: 'auto_game_launched', params: { title: game.title } });
      }

      this.room = room;
      if (this.fake) this.fakeHostJoinAt = Date.now() + 3000;
      this.setActivity('playing', game);
      return { ok: true, room: this.roomView()! };
    } catch (err: any) {
      this.roomServer.stop();
      return this.failure(err);
    }
  }

  async join(req: JoinRequest): Promise<OnlineResult<{ room: MyRoomView }>> {
    try {
      const friend = this.friends().find((f) => f.id === req.friendId);
      const remote = friend?.presence?.room;
      if (!friend || !remote) throw new OnlineFailure('room-gone');
      return await this.enter(req, { hostIp: friend.ip, hostName: friend.presence!.name, hostFriendId: friend.id, remote });
    } catch (err: any) {
      return this.failure(err);
    }
  }

  /** Opens the game already pointed at a room on that person's PC. */
  async enter(
    req: Omit<JoinRequest, 'friendId'>,
    host: { hostIp: string; hostName: string; hostFriendId: string | null; remote: PublicRoom }
  ): Promise<OnlineResult<{ room: MyRoomView }>> {
    try {
      const { hostIp, remote } = host;
      if (remote.console !== req.console) throw new OnlineFailure('wrong-console');
      const support = onlineSupportFor(req.console);
      if (!support) throw new OnlineFailure('console-unsupported');
      if (!fs.existsSync(req.romPath)) throw new OnlineFailure('rom-missing');
      if (!this.fake && this.ts.stage !== 'connected') throw new OnlineFailure('not-connected');
      await this.leave();

      const nick = this.nickname();
      const room: RoomState = {
        role: 'guest',
        id: remote.id,
        mode: remote.mode,
        console: remote.console,
        emulator: remote.emulator || support.emulator,
        game: remote.game,
        hostName: host.hostName,
        hostIp,
        hostFriendId: host.hostFriendId,
        port: remote.port || support.port,
        max: remote.max,
        startedAt: remote.startedAt,
        serverRunning: false,
        automatic: [],
        steps: [],
        experimental: support.experimental,
        launchedEmulator: false,
        hostMembers: remote.members,
      };

      if (req.console === 'Switch') {
        const eden = this.edenExe();
        if (!eden || !isEdenExe(eden)) throw new OnlineFailure('eden-not-found');
        if (await isProcessRunning(path.basename(eden))) throw new OnlineFailure('eden-open');
        writeEdenMultiplayer(edenConfigPath(eden), { nickname: nick, ip: hostIp, port: room.port });
        room.automatic.push({ key: 'auto_eden_prefilled', params: { ip: hostIp, port: room.port, nick } });
        const useCli = !!(this.storage.getConfig().settings as any).edenCliJoin && !!EmulatorManager.findEdenCli(eden);
        await this.launch('Switch', this.launchOptions(req, { isHost: false, localOnly: true, edenCliJoin: useCli ? `${nick}@${hostIp}:${room.port}` : null, netplay: useCli ? null : { nickname: nick, ip: hostIp, port: room.port } }));
        room.launchedEmulator = true;
        room.automatic.push({ key: useCli ? 'auto_eden_cli_join' : 'auto_game_launched', params: { title: req.title } });
        if (!useCli) {
          room.steps.push({
            key: 'step_eden_direct_connect_guest',
            copy: [
              { labelKey: 'copy_ip', value: hostIp },
              { labelKey: 'copy_port', value: String(room.port) },
              { labelKey: 'copy_nickname', value: nick },
            ],
          });
        }
      } else {
        this.prepareOtherEmulator(room, req, hostIp, false, nick);
        await this.launch(req.console, this.launchOptions(req, { isHost: false, localOnly: false, onlineHostIp: hostIp, netplay: this.netplayFor(req.console, nick, hostIp, room.port) }));
        room.launchedEmulator = true;
        room.automatic.push({ key: 'auto_game_launched', params: { title: req.title } });
      }
      room.steps.push({ key: 'step_same_version' });

      this.room = room;
      this.setActivity('playing', { title: req.title.slice(0, 120), console: req.console, titleId: req.titleId || null });
      return { ok: true, room: this.roomView()! };
    } catch (err: any) {
      return this.failure(err);
    }
  }

  /**
   * Dolphin, melonDS and Azahar start netplay from a menu: they open in a window, with the address filled in where
   * the emulator keeps it, and one click is left. PPSSPP needs nothing.
   */
  private netplayFor(consoleName: string, nickname: string, ip: string, port: number) {
    if (consoleName === 'PSP') return null;
    if (consoleName === '3DS') {
      const custom = this.storage.getConfig().settings.customEmulatorPaths?.['3DS'];
      const exe = EmulatorManager.detectAzahar(custom || undefined).executablePath;
      try {
        // Same layout as Eden's file: both come from Citra.
        if (exe && /azahar/i.test(path.basename(exe))) writeEdenMultiplayer(azaharConfigPath(exe), { nickname, ip, port, roomName: `Capivarii - ${nickname}`, roomPort: port, maxPlayers: 8 });
      } catch (err) {
        console.error('Could not fill in Azahar:', err);
      }
    }
    return { nickname, ip, port };
  }

  private prepareOtherEmulator(room: RoomState, req: { console: string }, hostIp: string, isHost: boolean, nick: string) {
    const ipPort = [
      { labelKey: 'copy_ip', value: hostIp },
      { labelKey: 'copy_port', value: String(room.port) },
    ];
    switch (req.console) {
      case 'PSP':
        room.automatic.push({ key: 'auto_ppsspp', params: { ip: hostIp } });
        room.steps.push({ key: 'step_ppsspp' });
        break;
      case '3DS':
        room.steps.push(
          isHost
            ? { key: 'step_azahar_host', copy: [{ labelKey: 'copy_port', value: String(room.port) }, { labelKey: 'copy_nickname', value: nick }] }
            : { key: 'step_azahar_guest', copy: [...ipPort, { labelKey: 'copy_nickname', value: nick }] }
        );
        break;
      case 'GameCube':
      case 'Wii':
        room.steps.push(isHost ? { key: 'step_dolphin_host', copy: [{ labelKey: 'copy_port', value: String(room.port) }] } : { key: 'step_dolphin_guest', copy: ipPort });
        break;
      case 'DS':
        room.steps.push(isHost ? { key: 'step_melonds_host' } : { key: 'step_melonds_guest', copy: [{ labelKey: 'copy_ip', value: hostIp }] });
        break;
    }
  }

  async leave(): Promise<OnlineResult> {
    const room = this.room;
    if (!room) return { ok: true };
    this.room = null;
    this.fakeHostJoinAt = 0;
    this.roomServer.stop();
    if (room.launchedEmulator) EmulatorManager.killActiveGame(true);
    this.setActivity('menu', null);
    return { ok: true };
  }

  private failure(err: any): { ok: false; code: string; detail?: string } {
    if (err instanceof OnlineFailure) return { ok: false, code: err.code, detail: err.message !== err.code ? err.message : undefined };
    return { ok: false, code: 'unexpected', detail: String(err?.message || err).replace(/[A-Za-z]:\\[^\s]+/g, '…').slice(0, 200) };
  }

  /** "Testar minha sala": host an Eden room on my Tailscale IP and check that it answers there. */
  async testRoom(): Promise<RoomTestResult> {
    const steps: RoomTestStep[] = [];
    const selfIp = this.ts.stage === 'connected' ? this.ts.selfIp : null;
    steps.push({ key: 'test_tailscale', ok: !!selfIp, params: { ip: selfIp || '—' } });
    if (!selfIp) return { ok: false, steps };

    const t0 = Date.now();
    const me = await fetchPresence(selfIp, {});
    steps.push({ key: 'test_presence', ok: !!me.doc, params: { ip: selfIp, ms: Date.now() - t0 }, detail: me.doc ? undefined : this.presence.error || undefined });

    const eden = this.edenExe();
    if (!eden || !isEdenExe(eden)) {
      steps.push({ key: 'test_eden_missing', ok: false });
      return { ok: false, steps };
    }
    const reuse = this.room?.role === 'host' && this.room.console === 'Switch' && this.room.serverRunning;
    let temp: EdenRoomServer | null = null;
    if (!reuse) {
      if (!roomCommandFor(eden)) {
        steps.push({ key: 'test_room_unsupported', ok: false });
        return { ok: false, steps };
      }
      temp = new EdenRoomServer(() => {});
      try {
        await temp.start(eden, {
          bindIp: selfIp,
          port: EDEN_ROOM_PORT,
          roomName: 'Capivarii - teste',
          gameName: 'Teste do Capivarii',
          gameIdHex: null,
          maxMembers: 2,
          workDir: path.join(app.getPath('userData'), 'eden-room-test'),
        });
        steps.push({ key: 'test_room_started', ok: true, params: { ip: selfIp, port: EDEN_ROOM_PORT } });
      } catch (err: any) {
        steps.push({ key: 'test_room_failed', ok: false, detail: String(err?.message || '').replace(/^ROOM_EXITED:/, '').slice(0, 200) });
        temp.stop();
        return { ok: false, steps };
      }
    } else {
      steps.push({ key: 'test_room_reused', ok: true, params: { ip: selfIp, port: EDEN_ROOM_PORT } });
    }
    const port = reuse ? this.room!.port : EDEN_ROOM_PORT;
    const probe = await probeEnetRoom(selfIp, port);
    steps.push({ key: probe.ok ? 'test_room_answered' : 'test_room_silent', ok: probe.ok, params: { ip: selfIp, port, ms: probe.ms }, detail: probe.ok ? undefined : probe.detail });
    temp?.stop();
    steps.push({ key: 'test_firewall_note', ok: true });
    return { ok: steps.every((s) => s.ok), steps };
  }

  // ---------------------------------------------------------------- invites

  async saveCredential(raw: string): Promise<OnlineResult<{ expires: string | null }>> {
    try {
      const { expires } = await this.credentials.save(String(raw || '').slice(0, 300));
      // A token of another network would send every friend to the wrong place.
      const team = this.ts.stage === 'connected' ? await this.refreshTeam(true) : { ok: true as const };
      if (!team.ok && team.code === 'other-network') {
        this.clearCredential();
        return team;
      }
      this.emit();
      return { ok: true, expires };
    } catch (err: any) {
      return { ok: false, code: err instanceof InviteError ? err.code : 'api', detail: err instanceof InviteError ? err.message : undefined };
    }
  }

  clearCredential(): OnlineResult {
    this.credentials.clear();
    this.team = null;
    this.emit();
    return { ok: true };
  }

  private inviteFailure(err: any): { ok: false; code: string; detail?: string } {
    return { ok: false, code: err instanceof InviteError ? err.code : 'api', detail: err instanceof InviteError ? err.message : undefined };
  }

  /** Places taken, and which invitations were used. Only the owner's PC can ask Tailscale. */
  async refreshTeam(force = false): Promise<OnlineResult> {
    if (!this.credentials.view().saved || this.ts.stage !== 'connected') return { ok: false, code: 'no-credential' };
    if (!force && Date.now() - this.teamAt < 60_000) return { ok: true };
    this.teamAt = Date.now();
    try {
      const team = await this.credentials.team(this.status?.self?.nodeId || '');
      if (!team.owns) return { ok: false, code: 'other-network' };
      this.team = { members: team.members, pending: team.pending };
      const left: SentInvite[] = [];
      for (const inv of this.sent) {
        const used = await Promise.all(inv.links.map((id) => this.credentials.inviteUsed(inv.kind, id).catch(() => false)));
        if (!used.every(Boolean)) left.push(inv);
      }
      if (left.length !== this.sent.length) this.keepSent(left);
      this.emit();
      return { ok: true };
    } catch (err: any) {
      return this.inviteFailure(err);
    }
  }

  private keepSent(sent: SentInvite[]) {
    this.sent = sent.slice(0, 30);
    this.sentFile.write(this.sent);
  }

  /** "Convidar amigo novo": a code with Tailscale's own links inside. */
  async createInvite(name: string, kind: 'member' | 'guest'): Promise<OnlineResult<{ code: string }>> {
    try {
      const nodeId = this.status?.self?.nodeId || '';
      const team = await this.credentials.team(nodeId);
      if (!team.owns) return { ok: false, code: 'other-network' };
      this.team = { members: team.members, pending: team.pending };
      if (kind === 'member' && team.members + team.pending >= MEMBER_LIMIT) return { ok: false, code: 'no-seat' };
      const links: { url: string; device: string }[] = [];
      const ids: string[] = [];
      if (kind === 'member') {
        const inv = await this.credentials.createUserInvite();
        links.push({ url: inv.url, device: '' });
        ids.push(inv.id);
      } else {
        // Every PC that can host, this one first. Tailscale may refuse for other people's machines: then only mine.
        const devices = [...team.devices.filter((d) => d.id === nodeId), ...team.devices.filter((d) => d.id !== nodeId)].slice(0, MEMBER_LIMIT);
        for (const d of devices) {
          try {
            const inv = await this.credentials.createDeviceInvite(d.id);
            links.push({ url: inv.url, device: d.name });
            ids.push(inv.id);
          } catch (err) {
            if (d.id === nodeId) throw err;
          }
        }
      }
      const from = (this.storage.getConfig().profile.name || 'Capivarii').slice(0, 32);
      const code = packInvite({ kind, from, net: this.status?.suffix || '', links });
      this.keepSent([{ id: randomBytes(6).toString('hex'), name: name.trim().slice(0, 32), kind, code, at: Date.now(), links: ids }, ...this.sent]);
      this.emit();
      return { ok: true, code };
    } catch (err: any) {
      return this.inviteFailure(err);
    }
  }

  async cancelInvite(id: string): Promise<OnlineResult> {
    const inv = this.sent.find((x) => x.id === id);
    if (!inv) return { ok: false, code: 'gone' };
    // Gone from the list only once the links are dead.
    try {
      await Promise.all(inv.links.map((link) => this.credentials.revokeInvite(inv.kind, link)));
    } catch (err: any) {
      return this.inviteFailure(err);
    }
    this.keepSent(this.sent.filter((x) => x !== inv));
    this.emit();
    return { ok: true };
  }

  // ---------------------------------------------------------------- using an invitation

  useInvite(text: string): OnlineResult {
    const code = readInvite(text);
    if (!code) return { ok: false, code: 'bad-invite' };
    this.setJoining({ code, opened: -1, openedAt: 0 });
    void this.advanceJoin();
    return { ok: true };
  }

  dropInvite(): OnlineResult {
    this.setJoining(null);
    return { ok: true };
  }

  private setJoining(j: Joining | null) {
    this.joining = j;
    this.joinFile.write(j);
    this.emit();
  }

  /** Opens the invitation's next link in the browser: accepting there is the only click outside the app. */
  openInvite(): OnlineResult {
    const j = this.joining;
    if (!j) return { ok: false, code: 'gone' };
    const { next } = joinProgress(j, this.joinFacts());
    const link = j.code.links[next];
    if (!link) return { ok: false, code: 'gone' };
    this.setJoining({ ...j, opened: next, openedAt: Date.now() });
    void this.openPage(link.url);
    return { ok: true };
  }

  /** Goes on without being asked. A guest signs in first and then accepts; a member's network needs the yes first. */
  private async advanceJoin() {
    const j = this.joining;
    if (!j || this.busy || j.code.kind !== 'guest' || this.ts.stage !== 'connected') return;
    const { done, next } = joinProgress(j, this.joinFacts());
    if (!done && j.opened !== next) this.openInvite();
  }

  /** The window is in front again. If a member's invitation was open in the browser, the next step is the login. */
  windowFocused() {
    const j = this.joining;
    if (!j || j.code.kind !== 'member' || j.opened < 0 || this.busy || Date.now() - j.openedAt < 5000) return;
    if (joinProgress(j, this.joinFacts()).done) return;
    this.setJoining({ ...j, opened: -1 });
    void (this.ts.stage === 'connected' ? this.joinOtherNetwork() : this.login());
  }

  /** "Sair da rede": this PC signs out. The account and the network stay as they are. */
  async leaveNetwork(): Promise<OnlineResult> {
    if (this.room || this.busy) return { ok: false, code: 'busy' };
    try {
      await this.asOperator(() => this.cli.logout());
      this.setJoining(null);
      await this.refreshStatus();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, code: 'login', detail: String(err?.message || '') };
    }
  }
}
