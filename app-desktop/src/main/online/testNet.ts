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
  ip: string;
  nodeId: string;
}

export class TestNetCli extends TailscaleCli {
  private readonly people: Person[];
  readonly me: Person;

  constructor(spec: string) {
    super();
    // The address comes from the name, not from the position: each app lists itself first.
    this.people = spec.split(',').map((raw) => {
      const name = raw.replace('*', '').trim();
      const n = [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 199, 7) + 20;
      return { name, guest: raw.includes('*'), ip: `127.0.47.${n}`, nodeId: `test-${name}` };
    });
    this.me = this.people[0];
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
    const peers: TsPeer[] = this.people
      .filter((p) => p !== this.me && !(p.guest && this.me.guest))
      .map((p) => ({
        nodeId: p.nodeId, ip: p.ip, hostName: `pc-${p.name}`, dnsName: `pc-${p.name}.test.ts.net.`, userId: p.name, online: !p.guest,
        sharedWithMe: this.me.guest, guest: p.guest, lastSeen: null,
      }));
    return {
      backendState: 'Running', authUrl: null, version: 'test',
      self: { nodeId: this.me.nodeId, ip: this.me.ip, hostName: `pc-${this.me.name}`, userId: this.me.name },
      peers, tailnet: 'test-net', users: new Map(this.people.map((p) => [p.name, { id: p.name, login: `${p.name}@test`, displayName: p.name }])),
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
  login(): Promise<string> {
    return Promise.resolve('');
  }
}
