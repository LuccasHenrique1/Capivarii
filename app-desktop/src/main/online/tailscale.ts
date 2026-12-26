// Thin wrapper around the official Tailscale CLI (tailscale.exe), always called by absolute path with execFile
// (no shell), so a PATH that has not refreshed since the install, or a crafted argument, cannot change what runs.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isTailscaleIPv4 } from './guard.js';
import { outsideEnv } from '../emulators/linuxPaths.js';
import { needsOperator, rootCommand, RootError, rootResult, userName } from './linuxSetup.js';
import type { TailscaleNetwork } from '../../shared/onlineTypes.js';

export interface TsPeer {
  nodeId: string;
  ip: string;
  hostName: string;
  dnsName: string;
  userId: string;
  online: boolean;
  /** Someone shared this device with me: it lives in another tailnet and I am its guest. */
  sharedWithMe: boolean;
  /** A guest of mine ("ShareeNode"): it may connect to me, I can never connect to it. */
  guest: boolean;
  lastSeen: number | null;
}

export interface TsUser {
  id: string;
  login: string;
  displayName: string;
}

export interface TsStatus {
  backendState: string;
  authUrl: string | null;
  version: string | null;
  self: { nodeId: string; ip: string | null; hostName: string; userId: string } | null;
  peers: TsPeer[];
  users: Map<string, TsUser>;
  tailnet: string | null;
  /** The network's DNS suffix ("tail1234.ts.net"): names it without saying whose it is. */
  suffix: string | null;
}

export interface TsWhois {
  nodeId: string;
  device: string;
  userId: string;
  login: string;
  displayName: string;
}

export class TailscaleNotInstalledError extends Error {}
export class TailscaleDaemonDownError extends Error {}
/** Linux: only root, or the user named as operator, may sign in and switch networks. */
export class TailscaleOperatorError extends Error {}

const LOGIN_URL = /https:\/\/login\.tailscale\.com\/[A-Za-z0-9/_\-.?=&%]+/;

export function findTailscaleExe(): string | null {
  if (process.platform !== 'win32') {
    for (const p of ['/usr/bin/tailscale', '/usr/sbin/tailscale', '/run/current-system/sw/bin/tailscale', '/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432, 'C:\\Program Files'];
  for (const root of roots) {
    if (!root) continue;
    const exe = path.join(root, 'Tailscale', 'tailscale.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

function run(exe: string, args: string[], timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', env: outsideEnv() },
      (err, stdout, stderr) => {
        if (err) {
          const text = `${stderr || ''}\n${stdout || ''}`;
          if (/failed to connect to local tailscale|is tailscale running|tailscaled.*not running|connect: (connection refused|no such file)|The system cannot find the file specified|pipe/i.test(text)) {
            reject(new TailscaleDaemonDownError(text.trim().split('\n')[0] || 'Tailscale service is not running'));
          } else if (process.platform === 'linux' && needsOperator(text)) {
            reject(new TailscaleOperatorError('Tailscale did not allow this user'));
          } else {
            reject(new Error(text.trim().split('\n')[0] || err.message));
          }
          return;
        }
        resolve(stdout);
      }
    );
  });
}

function firstIPv4(list: unknown): string | null {
  if (!Array.isArray(list)) return null;
  for (const ip of list) if (typeof ip === 'string' && isTailscaleIPv4(ip)) return ip;
  return null;
}

function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v) : '';
}

export function parseStatus(json: any): TsStatus {
  const users = new Map<string, TsUser>();
  for (const [id, u] of Object.entries<any>(json?.User || {})) {
    users.set(String(id), { id: String(id), login: str(u?.LoginName), displayName: str(u?.DisplayName) });
  }
  const selfRaw = json?.Self;
  const self = selfRaw
    ? {
        nodeId: str(selfRaw.ID),
        ip: firstIPv4(selfRaw.TailscaleIPs),
        hostName: str(selfRaw.HostName, 80),
        userId: str(selfRaw.UserID),
      }
    : null;
  const suffix = str(json?.CurrentTailnet?.MagicDNSSuffix || json?.MagicDNSSuffix, 200).replace(/\.$/, '');
  const peers: TsPeer[] = [];
  for (const p of Object.values<any>(json?.Peer || {})) {
    const ip = firstIPv4(p?.TailscaleIPs);
    if (!ip) continue;
    const last = Date.parse(p?.LastSeen || '');
    peers.push({
      nodeId: str(p.ID),
      ip,
      hostName: str(p.HostName, 80),
      dnsName: str(p.DNSName, 200),
      userId: str(p.UserID),
      online: !!p.Online,
      sharedWithMe: !p.ShareeNode && !!suffix && !!p.DNSName && !str(p.DNSName, 300).replace(/\.$/, '').endsWith(`.${suffix}`),
      guest: !!p.ShareeNode,
      lastSeen: Number.isFinite(last) && last > 0 ? last : null,
    });
  }
  return {
    backendState: str(json?.BackendState) || 'NoState',
    authUrl: typeof json?.AuthURL === 'string' && LOGIN_URL.test(json.AuthURL) ? json.AuthURL : null,
    version: str(json?.Version, 60) || null,
    self,
    peers,
    users,
    tailnet: str(json?.CurrentTailnet?.Name, 120) || null,
    suffix: suffix || null,
  };
}

/** `tailscale switch --list`, as JSON or, on versions without --json, as the text table. */
export function parseNetworks(out: string): TailscaleNetwork[] {
  const clean = (n: any): TailscaleNetwork => ({ id: str(n.id, 40), tailnet: str(n.tailnet, 120), account: str(n.account, 120), selected: !!n.selected });
  let list: TailscaleNetwork[];
  try {
    const json = JSON.parse(out);
    list = Array.isArray(json) ? json.map(clean) : [];
  } catch {
    list = out
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.trim().split(/\s{2,}/))
      .filter((c) => c.length >= 3)
      .map(([id, tailnet, account]) => clean({ id, tailnet, account: account.replace(/\*$/, ''), selected: account.endsWith('*') }));
  }
  return list.filter((n) => /^[\w-]+$/.test(n.id));
}

/**
 * On Linux the permission to use Tailscale without root belongs to the account in use, and `login` starts by moving to
 * an empty one: this user would be locked out halfway. The first sign-in uses `up`, which stays where it is. Only
 * another account needs `login`, as root, and it takes the permission along.
 */
export function linuxLogin(exe: string, another: boolean): { file: string; args: string[] } | null {
  const user = userName();
  // Said every time: without the flag, both commands take the permission away.
  const flags = ['--timeout=10m', ...(user ? [`--operator=${user}`] : [])];
  return another ? rootCommand(exe, ['login', ...flags]) : { file: exe, args: ['up', ...flags] };
}

export class TailscaleCli {
  private whoisCache = new Map<string, { at: number; value: TsWhois | null }>();
  private loginChild: ChildProcess | null = null;

  exe(): string {
    const exe = findTailscaleExe();
    if (!exe) throw new TailscaleNotInstalledError('Tailscale is not installed');
    return exe;
  }

  async status(): Promise<TsStatus> {
    const out = await run(this.exe(), ['status', '--json']);
    return parseStatus(JSON.parse(out));
  }

  /** Who is behind a Tailscale IP, per my own tailscaled. Cached for 60 s (30 s for misses). */
  async whois(ip: string): Promise<TsWhois | null> {
    if (!isTailscaleIPv4(ip)) return null;
    const cached = this.whoisCache.get(ip);
    if (cached && Date.now() - cached.at < (cached.value ? 60_000 : 30_000)) return cached.value;
    let value: TsWhois | null = null;
    try {
      const out = await run(this.exe(), ['whois', '--json', ip], 5000);
      const j = JSON.parse(out);
      if (j?.Node) {
        value = {
          nodeId: str(j.Node.StableID || j.Node.ID),
          device: str(j.Node.ComputedName || j.Node.Hostinfo?.Hostname || j.Node.Name, 80),
          userId: str(j.UserProfile?.ID),
          login: str(j.UserProfile?.LoginName),
          displayName: str(j.UserProfile?.DisplayName),
        };
      }
    } catch {
      value = null;
    }
    if (this.whoisCache.size > 512) this.whoisCache.clear();
    this.whoisCache.set(ip, { at: Date.now(), value });
    return value;
  }

  /** Signs this PC out of its network. */
  async logout(): Promise<void> {
    await run(this.exe(), ['logout'], 20000);
    this.whoisCache.clear();
  }

  /** `tailscale up` for a logged-in but stopped client. */
  async up(): Promise<void> {
    await run(this.exe(), ['up'], 20000);
  }

  /** The networks this PC has signed in to. */
  async networks(): Promise<TailscaleNetwork[]> {
    const exe = this.exe();
    const out = await run(exe, ['switch', '--list', '--json']).catch((err) => {
      if (err instanceof TailscaleDaemonDownError) throw err;
      return run(exe, ['switch', '--list']);
    });
    return parseNetworks(out);
  }

  async switchTo(id: string): Promise<void> {
    await run(this.exe(), ['switch', id], 30000);
    this.whoisCache.clear();
  }

  /**
   * Start an interactive login. Resolves with the login.tailscale.com URL the user must open; the CLI keeps
   * running until the browser login completes (or the timeout), and the status poller sees the result.
   * It first moves to an empty profile, so a login that is dropped leaves the PC signed out. `onExit` tells how it
   * ended, unless it was cancelled.
   */
  login(onExit?: (ok: boolean) => void, another = false): Promise<string> {
    const exe = this.exe();
    this.cancelLogin();
    return new Promise((resolve, reject) => {
      const command = process.platform === 'linux' ? linuxLogin(exe, another) : { file: exe, args: ['login', '--timeout=10m'] };
      if (!command) return reject(new RootError('no-window'));
      const child = spawn(command.file, command.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: outsideEnv() });
      this.loginChild = child;
      let buffer = '';
      let settled = false;
      const onData = (chunk: Buffer) => {
        if (buffer.length < 16384) buffer += chunk.toString('utf8');
        const match = buffer.match(LOGIN_URL);
        if (match && !settled) {
          settled = true;
          resolve(match[0]);
        }
      };
      child.stdout?.on('data', onData);
      child.stderr?.on('data', onData);
      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
      child.on('exit', (code) => {
        if (this.loginChild === child) {
          this.loginChild = null;
          if (settled) onExit?.(code === 0);
        }
        if (!settled) {
          settled = true;
          // Exit 0 without a URL: the node was already logged in (or the login completed at once).
          if (code === 0) resolve('');
          else if (command.file !== exe && (code === 126 || code === 127)) reject(new RootError(rootResult(code)));
          else if (process.platform === 'linux' && needsOperator(buffer)) reject(new TailscaleOperatorError('Tailscale did not allow this user'));
          else reject(new Error(buffer.trim().split('\n').pop() || `tailscale login exited with ${code}`));
        }
      });
      setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Tailscale did not return a login link in time'));
        }
      }, 45_000);
    });
  }

  cancelLogin() {
    if (this.loginChild && this.loginChild.exitCode === null) {
      try {
        this.loginChild.kill();
      } catch {
        // already gone
      }
    }
    this.loginChild = null;
  }
}
