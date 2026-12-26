// The Steam installed on this PC: where it is, who is signed in, and starting, closing and opening a game through it.
// Read from the registry and Steam's own text files; no password, token or web API is involved.
// This is Windows; linuxClient.ts is the other one.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isSteamId, type SteamAccount } from '../../shared/steam.js';

export interface SteamInfo {
  /** null: Steam is not installed. */
  dir: string | null;
  running: boolean;
  /** Folder name under userdata of whoever is signed in now, or will be when Steam starts. */
  user: string | null;
  signedIn: boolean;
  /** Steam is running a game (its number), or 0. */
  game: number;
  /** Accounts used on this PC, the last one first. */
  accounts: SteamAccount[];
}

export interface SteamClient {
  info(): Promise<SteamInfo>;
  /** Asks Steam to close, as its own menu does. */
  close(): Promise<void>;
  start(): void;
  /** Opens a shortcut by its 64-bit number. */
  run(gameId: string): void;
}

/** userdata folders are named by the last 32 bits of the SteamID64. */
const BASE = 76561197960265728n;
export const accountOf = (steamId: string) => (BigInt(steamId) - BASE).toString();
export const shortcutsFile = (dir: string, user: string) => path.join(dir, 'userdata', user, 'config', 'shortcuts.vdf');

/** config/loginusers.vdf: "users" { "7656…" { "AccountName" "…" "PersonaName" "…" "Timestamp" "…" } } */
export function parseLoginUsers(text: string): (SteamAccount & { login: string; at: number; recent: boolean })[] {
  const out: (SteamAccount & { login: string; at: number; recent: boolean })[] = [];
  for (const m of text.matchAll(/"(\d{17})"\s*\{([^}]*)\}/g)) {
    if (!isSteamId(m[1])) continue;
    const fields = Object.fromEntries([...m[2].matchAll(/"([^"]+)"\s+"((?:[^"\\]|\\.)*)"/g)].map((f) => [f[1].toLowerCase(), f[2].replace(/\\(.)/g, '$1')]));
    out.push({ id: m[1], name: (fields.personaname || '').slice(0, 64), login: fields.accountname || '', at: Number(fields.timestamp) || 0, recent: fields.mostrecent === '1' });
  }
  return out.sort((a, b) => Number(b.recent) - Number(a.recent) || b.at - a.at);
}

/** The values `reg query` prints for one key. */
export function parseReg(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^ {4}(\S.*?) {4}(REG_\w+) {4}(.*)$/);
    if (m) out[m[1].toLowerCase()] = m[2] === 'REG_DWORD' ? String(parseInt(m[3], 16)) : m[3].trim();
  }
  return out;
}

const system = (exe: string) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe);
const output = (file: string, args: string[]) =>
  new Promise<string>((resolve) => execFile(file, args, { windowsHide: true, timeout: 8000 }, (err, out) => resolve(err ? '' : String(out))));

export class WindowsSteam implements SteamClient {
  private exe: string | null = null;

  private async folder(reg: Record<string, string>): Promise<string | null> {
    const places = [reg.steampath, (await this.machinePath()) || '', path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam')];
    const dir = places.filter(Boolean).map((p) => path.normalize(p)).find((p) => fs.existsSync(path.join(p, 'steam.exe')));
    this.exe = dir ? path.join(dir, 'steam.exe') : null;
    return dir || null;
  }

  private machine: Promise<string | null> | null = null;
  private machinePath() {
    return (this.machine ??= output(system('reg.exe'), ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam']).then((t) => parseReg(t).installpath || null));
  }

  async info(): Promise<SteamInfo> {
    const none: SteamInfo = { dir: null, running: false, user: null, signedIn: false, game: 0, accounts: [] };
    if (process.platform !== 'win32') return none;
    const [steam, active, tasks] = await Promise.all([
      output(system('reg.exe'), ['query', 'HKCU\\Software\\Valve\\Steam']).then(parseReg),
      output(system('reg.exe'), ['query', 'HKCU\\Software\\Valve\\Steam\\ActiveProcess']).then(parseReg),
      output(system('tasklist.exe'), ['/FI', 'IMAGENAME eq steam.exe', '/FO', 'CSV', '/NH']),
    ]);
    const dir = await this.folder(steam);
    if (!dir) return none;
    let users: ReturnType<typeof parseLoginUsers> = [];
    try {
      users = parseLoginUsers(fs.readFileSync(path.join(dir, 'config', 'loginusers.vdf'), 'utf8'));
    } catch {
      // nobody signed in on this PC yet
    }
    const running = /"steam\.exe"/i.test(tasks);
    // The registry keeps the last values after a crash: they only count while Steam runs.
    const signedIn = running && Number(active.activeuser) > 0;
    const next = users.find((u) => u.login.toLowerCase() === (steam.autologinuser || '').toLowerCase()) || users[0];
    return {
      dir,
      running,
      signedIn,
      user: signedIn ? active.activeuser : next ? accountOf(next.id) : null,
      game: running ? Number(steam.runningappid) || 0 : 0,
      accounts: users.map(({ id, name }) => ({ id, name })),
    };
  }

  private launch(args: string[]) {
    if (!this.exe) return;
    const child = spawn(this.exe, args, { detached: true, stdio: 'ignore' });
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
