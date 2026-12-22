// DEV ONLY (compiled out of releases, like fakePeer.ts): several Capivarii on ONE PC, without Tailscale.
//
// CAPIVARII_TEST_NET names who is who, this app first: "lucas,heitor,gui*". A star marks a guest. Each one gets a
// loopback address of its own (127.0.0.0/8 is all local on Windows), so the real server, whois check and streams run
// as they do over Tailscale. And like Tailscale, a member cannot open a connection to a guest: see refuses().
import type { TailscaleNetwork } from '../../shared/onlineTypes.js';
import type { TsPeer, TsStatus, TsWhois } from './tailscale.js';
import { TailscaleCli } from './tailscale.js';

interface Person {
  name: string;
  guest: boolean;
  /** Not in the network yet: signs in and accepts invitations first. */
  fresh: boolean;
  /** Never opened Capivarii today: only shows as offline. */
  away: boolean;
  ip: string;
  nodeId: string;
}

export class TestNetCli extends TailscaleCli {
  private readonly people: Person[];
  readonly me: Person;

  constructor(spec: string) {
    super();
    // Everyone gets the same address in every app, though each app lists itself first: by alphabetical order.
    const names = spec.split(',').map((raw) => raw.replace(/[*+-]/g, '').trim()).sort();
    this.people = spec.split(',').map((raw) => {
      const name = raw.replace(/[*+-]/g, '').trim();
      const n = names.indexOf(name) + 20;
      return { name, guest: raw.includes('*'), fresh: raw.includes('+'), away: raw.includes('-'), ip: `127.0.47.${n}`, nodeId: `test-${name}` };
    });
    this.me = this.people[0];
    this.signedIn = !this.me.fresh;
    this.inside = !this.me.fresh;
  }

  private signedIn: boolean;
  /** A member: in the friends' network. */
  private inside: boolean;
  private accepted = 0;
  private invited = false;
  private onLogin: ((ok: boolean) => void) | undefined;
  /** What would have been opened in the browser. */
  readonly pages: string[] = [];

  /** The browser of the test: two seconds later the person has clicked. */
  opened(url: string) {
    this.pages.push(url);
    console.log('[test] browser:', url);
    setTimeout(() => {
      if (url.includes('/uinv/')) this.invited = true;
      else if (url.includes('/admin/invite/')) this.accepted++;
      else {
        this.signedIn = true;
        this.inside = this.invited;
        this.onLogin?.(true);
      }
    }, 2000);
  }

  static isTestAddress(ip: string): boolean {
    return ip.startsWith('127.0.47.');
  }

  /** Nobody connects to a guest, and guests do not see each other. */
  refuses(ip: string): boolean {
    return !!this.people.find((p) => p.ip === ip)?.guest;
  }

  exe(): string {
    return process.execPath;
  }

  async status(): Promise<TsStatus> {
    const users = new Map(this.people.map((p) => [p.name, { id: p.name, login: `${p.name}@test`, displayName: p.name }]));
    if (!this.signedIn) return { backendState: 'NeedsLogin', authUrl: null, version: 'test', self: null, peers: [], tailnet: null, suffix: null, users };
    const hosts = this.people.filter((p) => p !== this.me && !p.guest);
    const reach = !this.me.fresh ? null : this.me.guest ? hosts.slice(0, this.accepted) : this.inside ? null : [];
    const peers: TsPeer[] = this.people
      .filter((p) => p !== this.me && !(p.guest && this.me.guest) && (!reach || reach.includes(p)))
      .map((p) => ({
        nodeId: p.nodeId, ip: p.ip, hostName: `pc-${p.name}`, dnsName: `pc-${p.name}.test.ts.net.`, userId: p.name, online: !p.guest && !p.away,
        sharedWithMe: this.me.guest, guest: p.guest, lastSeen: p.away ? Date.now() - 3 * 3600_000 : null,
      }));
    return {
      backendState: 'Running', authUrl: null, version: 'test',
      self: { nodeId: this.inside ? this.me.nodeId : `own-${this.me.name}`, ip: this.me.ip, hostName: `pc-${this.me.name}`, userId: this.me.name },
      peers, tailnet: this.inside ? 'test-net' : `${this.me.name}@test`, suffix: this.inside ? 'test.ts.net' : 'own.ts.net', users,
    };
  }

  async whois(ip: string): Promise<TsWhois | null> {
    const p = this.people.find((x) => x.ip === ip);
    return p ? { nodeId: p.nodeId, device: `pc-${p.name}`, userId: p.name, login: `${p.name}@test`, displayName: p.name } : null;
  }

  async up(): Promise<void> {}
  async logout(): Promise<void> {}
  async networks(): Promise<TailscaleNetwork[]> {
    return [{ id: 'test', tailnet: 'test-net', account: `${this.me.name}@test`, selected: true }];
  }
  login(onExit?: (ok: boolean) => void): Promise<string> {
    this.onLogin = onExit;
    return Promise.resolve('https://login.tailscale.com/a/test');
  }
  cancelLogin(): void {}
}
