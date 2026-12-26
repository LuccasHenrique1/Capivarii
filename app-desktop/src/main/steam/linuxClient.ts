// The Steam installed on a Linux PC. There is no registry: the same facts come from Steam's own text files and from the
// list of running programs. Nothing secret is read. The Flatpak Steam is not supported: RemotePlayWhatever cannot reach it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linuxProcesses, outsideEnv } from '../emulators/linuxPaths.js';
import { accountOf, parseLoginUsers, type SteamClient, type SteamInfo } from './client.js';

/**
 * Who is signed in, from the end of logs/connection_log.txt:
 *   [2026-12-25 23:14:19] [Logged On, 4, 3] [U:1:12345] …
 * Steam writes nothing when it closes, so what is older than its start (`since`) says nothing about now.
 */
export function signedInUser(log: string, since: number): string | null {
  const lines = log.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(/^\[(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\] \[([A-Za-z ]+),[^\]]*\] \[U:1:(\d+)\]/);
    if (!m) continue;
    const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    return at >= since && m[7] === 'Logged On' && m[8] !== '0' ? m[8] : null;
  }
  return null;
}

/** The game Steam is running: it starts every one through "reaper SteamLaunch AppId=<number>". */
export function runningGame(commandLines: string[][]): number {
  for (const args of commandLines) {
    if (!args.includes('SteamLaunch')) continue;
    const id = Number(args.find((a) => /^AppId=\d+$/.test(a))?.slice(6));
    if (id) return id;
  }
  return 0;
}

export const autoLoginUser = (registry: string) => registry.match(/"AutoLoginUser"\s+"([^"]*)"/i)?.[1] || '';

function tail(file: string, bytes = 256 * 1024): string {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const data = Buffer.alloc(Math.min(size, bytes));
    fs.readSync(fd, data, 0, data.length, size - data.length);
    return data.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

const read = (get: () => string) => {
  try {
    return get();
  } catch {
    return ''; // Steam was never opened, or nobody signed in yet
  }
};

export class LinuxSteam implements SteamClient {
  constructor(private readonly home = os.homedir()) {}

  private folder(): string | null {
    for (const p of ['.steam/steam', '.local/share/Steam', '.steam/debian-installation']) {
      const dir = path.join(this.home, p);
      if (fs.existsSync(path.join(dir, 'steam.sh'))) return fs.realpathSync(dir);
    }
    return null;
  }

  async info(): Promise<SteamInfo> {
    const dir = this.folder();
    if (!dir) return { dir: null, running: false, user: null, signedIn: false, game: 0, accounts: [] };
    const running = linuxProcesses(['steam']).length > 0;
    let started = Infinity;
    try {
      // Written when Steam starts. A few seconds of slack: the log only has whole seconds.
      started = fs.statSync(path.join(this.home, '.steam', 'steam.pid')).mtimeMs - 5000;
    } catch {
      // not started yet
    }
    const user = running ? signedInUser(read(() => tail(path.join(dir, 'logs', 'connection_log.txt'))), started) : null;
    const users = parseLoginUsers(read(() => fs.readFileSync(path.join(dir, 'config', 'loginusers.vdf'), 'utf8')));
    const auto = autoLoginUser(read(() => fs.readFileSync(path.join(this.home, '.steam', 'registry.vdf'), 'utf8'))).toLowerCase();
    const next = users.find((u) => auto && u.login.toLowerCase() === auto) || users[0];
    return {
      dir,
      running,
      signedIn: !!user,
      user: user || (next ? accountOf(next.id) : null),
      game: running ? runningGame(linuxProcesses(['reaper']).map((p) => p.args)) : 0,
      accounts: users.map(({ id, name }) => ({ id, name })),
    };
  }

  private launch(args: string[]) {
    const dir = this.folder();
    // The distribution's own launcher first: it prepares what its Steam needs.
    const exe = ['/usr/bin/steam', '/usr/games/steam', ...(dir ? [path.join(dir, 'steam.sh')] : [])].find((p) => fs.existsSync(p));
    if (!exe) return;
    const child = spawn(exe, args, { detached: true, stdio: 'ignore', env: outsideEnv() });
    child.on('error', (err) => console.warn('Steam:', err.message));
    child.unref();
  }

  async close() {
    this.launch(['-shutdown']);
  }

  start() {
    this.launch(['-silent']);
  }

  run(gameId: string) {
    this.launch([`steam://rungameid/${gameId}`]);
  }
}
