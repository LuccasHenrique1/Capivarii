// Remote Play Together for a game that is not from Steam. Steam only offers it for games whose developer turned it on;
// RemotePlayWhatever (MIT) asks Steam's own client for it anyway. The original stopped working with today's Steam, so
// this uses the maintained fork, one exact build checked by its SHA-256, downloaded only after the person agrees.
// It runs with no window, one JSON line per event: docs/serve-protocol.md in that repository.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { outsideEnv } from '../emulators/linuxPaths.js';
import { isInviteLink, isSteamId } from '../../shared/steam.js';

export interface ToolBuild {
  build: string;
  url: string;
  sha256: string;
  bytes: number;
  /** The download is the program itself, with this name. Otherwise it is a .zip with RemotePlayWhatever.exe. */
  program?: string;
}

const LINUX_BUILD: ToolBuild = {
  build: '144',
  url: 'https://github.com/Casual-Gamer8001/RemotePlayWhatever/releases/download/build-144/RemotePlayWhatever-linux-x86_64.AppImage',
  sha256: 'e8d1326ce7770a77539f67efe8f26f76c772d3fd05535aa97fd078322cf7744e',
  bytes: 33_315_320,
  program: 'RemotePlayWhatever.AppImage',
};

const WINDOWS_BUILD: ToolBuild = {
  build: '144',
  url: 'https://github.com/Casual-Gamer8001/RemotePlayWhatever/releases/download/build-144/RemotePlayWhatever-win64.zip',
  sha256: 'e6875bdff69265d65183055a62f2b2ba02d21a4d94e0253d535e97e5ac10b87b',
  bytes: 5_657_492,
};

export const TOOL_BUILD = process.platform === 'linux' ? LINUX_BUILD : WINDOWS_BUILD;

export interface ToolCommand {
  file: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

export interface SteamTool {
  ready(): boolean;
  install(): Promise<void>;
  command(): ToolCommand;
}

export class DownloadedTool implements SteamTool {
  constructor(private readonly base: string, private readonly from: ToolBuild = TOOL_BUILD) {}

  private get dir() {
    return path.join(this.base, `RemotePlayWhatever-${this.from.build}`);
  }
  private get exe() {
    return path.join(this.dir, this.from.program || 'RemotePlayWhatever.exe');
  }

  ready() {
    return fs.existsSync(this.exe);
  }

  command(): ToolCommand {
    return { file: this.exe, args: ['--serve'], env: outsideEnv() };
  }

  async install() {
    if (this.ready()) return;
    const res = await fetch(this.from.url, { headers: { 'User-Agent': 'Capivarii-Desktop' }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as any) {
      size += chunk.length;
      if (size > this.from.bytes) throw new Error('bigger than the build that was checked');
      chunks.push(Buffer.from(chunk));
    }
    const data = Buffer.concat(chunks);
    // Not the file that was checked: it is not even written to the disk.
    if (createHash('sha256').update(data).digest('hex') !== this.from.sha256) throw new Error('not the build that was checked (SHA-256)');
    fs.mkdirSync(this.base, { recursive: true });
    const temp = fs.mkdtempSync(path.join(this.base, 'new-'));
    try {
      const zip = path.join(temp, 'tool.zip');
      const files = path.join(temp, 'files');
      fs.mkdirSync(files);
      if (this.from.program) {
        fs.writeFileSync(path.join(files, this.from.program), data, { mode: 0o755 });
        fs.rmSync(this.dir, { recursive: true, force: true });
        fs.renameSync(files, this.dir);
        return;
      }
      fs.writeFileSync(zip, data);
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      await new Promise<void>((ok, no) => execFile(tar, ['-xf', zip, '-C', files], { windowsHide: true, timeout: 60_000 }, (err) => (err ? no(err) : ok())));
      if (!fs.existsSync(path.join(files, 'RemotePlayWhatever.exe'))) throw new Error('the program is not in the archive');
      fs.rmSync(this.dir, { recursive: true, force: true });
      fs.renameSync(files, this.dir);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
}

export interface Invitation {
  /** The invitation's number inside Steam: how a guest without an account is told apart. */
  guest: number;
  /** null: Steam sent it by itself, in its own chat. */
  link: string | null;
}

export interface RemotePlayEvents {
  joined(who: { key: string; steamId: string | null; guest: number | null }): void;
  left(key: string): void;
  /** Steam did not make the group of this game: the guests may only watch. */
  onlyWatching(): void;
}

type Waiting = { done: (e: any) => boolean; timer: NodeJS.Timeout };

/** Steam Link guests have no account: their key is 0xFFFFFFFF in the high half and the invitation's number in the low one. */
export function guestOf(key: string): number | null {
  if (!/^\d{1,20}$/.test(key)) return null;
  const n = BigInt(key);
  return n >> 32n === 0xffffffffn ? Number(n & 0xffffffffn) : null;
}

/** One run of the program. */
export class RemotePlay {
  private child: ChildProcess | null = null;
  private waiting = new Set<Waiting>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly command: ToolCommand, private readonly events: RemotePlayEvents) {}

  /** null: it is up. Otherwise why not. */
  async start(timeout = 20_000): Promise<string | null> {
    const first = this.next((e) => (e.event === 'ready' ? 'ok' : e.event === 'error' ? String(e.error || 'error') : null), timeout);
    try {
      // Never through a shell. It gets this app's environment and nothing about the squad.
      const child = spawn(this.command.file, this.command.args, { env: this.command.env || process.env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      this.child = child;
      let text = '';
      child.stdout!.setEncoding('utf8');
      child.stdout!.on('data', (d: string) => {
        text += d;
        if (text.length > 1_000_000) return this.kill();
        const lines = text.split('\n');
        text = lines.pop()!;
        lines.forEach((l) => this.line(l));
      });
      child.stdin!.on('error', () => {});
      const gone = () => {
        if (this.child === child) this.child = null;
        this.line('{"event":"gone"}');
      };
      child.on('error', gone);
      child.on('close', gone);
    } catch {
      this.line('{"event":"gone"}');
    }
    const answer = await first;
    if (answer === 'ok') return null;
    this.kill();
    return answer || 'no-answer';
  }

  get running() {
    return !!this.child;
  }

  private line(raw: string) {
    let e: any;
    try {
      e = JSON.parse(raw);
    } catch {
      return;
    }
    if (!e || typeof e !== 'object') return;
    for (const w of [...this.waiting]) if (w.done(e)) this.waiting.delete(w);
    if (e.event === 'joined' && typeof e.key === 'string') this.events.joined({ key: e.key, steamId: isSteamId(e.steamid) ? e.steamid : null, guest: guestOf(e.key) });
    else if (e.event === 'left' && typeof e.key === 'string') this.events.left(e.key);
    else if (e.event === 'group-failed') this.events.onlyWatching();
  }

  /** The first event `pick` recognises; null when it takes too long or the program is gone. */
  private next<T>(pick: (e: any) => T | null, ms: number): Promise<T | null> {
    return new Promise((resolve) => {
      const w: Waiting = {
        done: (e) => {
          const found = e.event === 'gone' ? null : pick(e);
          if (found === null && e.event !== 'gone') return false;
          clearTimeout(w.timer);
          resolve(found);
          return true;
        },
        timer: setTimeout(() => {
          this.waiting.delete(w);
          resolve(null);
        }, ms),
      };
      this.waiting.add(w);
    });
  }

  private send(text: string) {
    this.child?.stdin?.write(`${text}\n`);
  }

  /** Commands go one at a time: the answers do not say which question they are for. */
  private ask<T>(text: string, pick: (e: any) => T | null, ms: number): Promise<T | null> {
    const run = this.queue.then(() => {
      if (!this.child) return null;
      const answer = this.next(pick, ms);
      this.send(text);
      return answer;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async friends(): Promise<Set<string>> {
    const list = await this.ask('friends', (e) => (e.event === 'friends' && Array.isArray(e.friends) ? (e.friends as any[]) : null), 8000);
    return new Set((list || []).map((f) => f?.steamid).filter(isSteamId));
  }

  /** Invites a Steam friend, or with null makes a link for one person. */
  invite(friend: string | null): Promise<Invitation | { error: string } | null> {
    if (friend !== null && !isSteamId(friend)) return Promise.resolve({ error: 'bad-id' });
    return this.ask(
      friend ? `invite ${friend}` : 'link',
      (e) => {
        if (e.event === 'error') return { error: String(e.error || 'error') };
        if (e.event !== 'invite' || String(e.steamid) !== (friend || '0')) return null;
        if (e.result !== 'ok') return { error: 'refused' };
        return { guest: Number(e.guest) || 0, link: isInviteLink(e.url) ? e.url : null };
      },
      25_000
    );
  }

  /** Takes one person out. */
  remove(key: string) {
    if (/^\d{1,20}$/.test(key)) this.send(`remove ${key}`);
  }

  /** Withdraws an invitation nobody used. */
  cancel(friend: string | null, guest: number) {
    if (friend === null || isSteamId(friend)) this.send(`cancel ${friend || '0'} ${guest >>> 0}`);
  }

  /** Ends the session for everyone and closes the program. */
  async end() {
    if (!this.child) return;
    const ended = this.next((e) => (e.event === 'ended' ? true : null), 5000);
    this.send('end');
    await ended;
    await this.quit();
  }

  async quit() {
    const child = this.child;
    if (!child) return;
    const closed = new Promise<void>((r) => child.once('close', () => r()));
    this.send('quit');
    child.stdin?.end();
    await Promise.race([closed, new Promise((r) => setTimeout(r, 2000))]);
    this.kill();
  }

  private kill() {
    this.child?.kill();
    this.child = null;
  }
}
