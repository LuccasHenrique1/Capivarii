// Eden (Switch) multiplayer helpers.
//
// What Eden allows, from its source (git.eden-emu.dev/eden-emu/eden):
// - Hosting: Eden's dedicated room server is built into eden.exe (`eden.exe --room ...`, YUZU_ROOM is on by
//   default outside Android) and, in most builds, also shipped as eden-room.exe. Without --web-api-url the room
//   is private (never announced to a public lobby). It runs until a line is typed on its stdin.
// - Joining: the Qt window (eden.exe) parses `-m nick:pass@ip:port` but never acts on it; only eden-cli does.
//   So with eden.exe the player still clicks Multiplayer > Direct Connect > Connect, with every field prefilled
//   by writing the [UI] Multiplayer\* keys of qt-config.ini while Eden is closed. Each key needs its
//   "\default=false" twin, or Eden ignores the stored value.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { linuxConfigDir, linuxProcesses, outsideEnv } from '../emulators/linuxPaths.js';

export function isEdenExe(exe: string | null | undefined): boolean {
  return !!exe && (/^eden(\.exe)?$/i.test(path.basename(exe)) || isEdenAppImage(exe) || /^flatpak run .*\beden$/i.test(exe));
}

/** "Eden-Linux-v0.2.1-amd64-gcc-standard.AppImage": the official Linux download. */
const isEdenAppImage = (exe: string) => /^eden\b.*\.appimage$/i.test(path.basename(exe));

/** qt-config.ini Eden will read: portable installs keep a user/ folder next to eden.exe. */
export function edenConfigPath(edenExe: string): string {
  const portable = path.join(path.dirname(edenExe), 'user');
  if (fs.existsSync(portable)) return path.join(portable, 'config', 'qt-config.ini');
  if (process.platform === 'linux') return path.join(linuxConfigDir(edenExe, 'eden'), 'qt-config.ini');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'eden', 'config', 'qt-config.ini');
}

/** Azahar's file, same format. */
export function azaharConfigPath(exe: string): string {
  const portable = path.join(path.dirname(exe), 'user');
  if (fs.existsSync(portable)) return path.join(portable, 'config', 'qt-config.ini');
  if (process.platform === 'linux') return path.join(linuxConfigDir(exe, 'azahar-emu'), 'qt-config.ini');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Azahar', 'config', 'qt-config.ini');
}

export function isProcessRunning(imageName: string): Promise<boolean> {
  if (process.platform === 'linux') {
    // An AppImage runs a plain "eden" inside. A room server (--room) has no window and does not touch the settings.
    const names = [imageName.toLowerCase(), ...(/^eden\b/i.test(imageName) ? ['eden'] : [])];
    return Promise.resolve(linuxProcesses(names).some((p) => !p.args.includes('--room')));
  }
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(
      'tasklist.exe',
      ['/FI', `IMAGENAME eq ${imageName}`, '/NH', '/FO', 'CSV'],
      { windowsHide: true, timeout: 5000, encoding: 'utf8' },
      (err, stdout) => resolve(!err && stdout.toLowerCase().includes(`"${imageName.toLowerCase()}"`))
    );
  });
}

/**
 * Set keys of one INI section, keeping every other line as it is. Each key also gets "<key>\default=false".
 * Values are already sanitized by the caller (no newlines).
 */
export function setIniKeys(content: string, section: string, values: Record<string, string>): string {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.length ? content.split(/\r?\n/) : [];
  const header = `[${section}]`;
  let start = lines.findIndex((l) => l.trim() === header);
  if (start < 0) {
    if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
    lines.push(header);
    start = lines.length - 1;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[.*\]\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const wanted = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    wanted.set(`${key}\\default`, 'false');
    wanted.set(key, value);
  }
  const seen = new Set<string>();
  for (let i = start + 1; i < end; i++) {
    const eq = lines[i].indexOf('=');
    if (eq < 0) continue;
    const key = lines[i].slice(0, eq).trim();
    if (wanted.has(key)) {
      lines[i] = `${key}=${wanted.get(key)}`;
      seen.add(key);
    }
  }
  const missing = [...wanted.entries()].filter(([k]) => !seen.has(k)).map(([k, v]) => `${k}=${v}`);
  // Insert before trailing blank lines of the section.
  let insertAt = end;
  while (insertAt - 1 > start && lines[insertAt - 1].trim() === '') insertAt--;
  lines.splice(insertAt, 0, ...missing);
  return lines.join(eol);
}

/** The update notice would open over the game, and "really quit?" would hold the app when it closes the game. */
export const AZAHAR_QUIET = { Miscellaneous: { check_for_update_on_start: 'false' }, UI: { confirmClose: 'false' } };
/** confirmStop 2: never ask. */
export const EDEN_QUIET = { UI: { check_for_updates: 'false', confirmStop: '2' } };

/** Sets keys that are still at the emulator's default ("key\\default=true", or missing). A choice of the user stays. */
export function quietQtSettings(file: string, wanted: Record<string, Record<string, string>>): void {
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const lines = new Set(before.split(/\r?\n/).map((l) => l.trim()));
  let after = before;
  for (const [section, values] of Object.entries(wanted)) {
    const open = Object.entries(values).filter(([key]) => !lines.has(`${key}\\default=false`));
    if (open.length) after = setIniKeys(after, section, Object.fromEntries(open));
  }
  if (after === before) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, after, 'utf8');
}

export interface EdenMultiplayerPrefill {
  nickname: string;
  ip: string;
  port: number;
  roomName?: string;
  roomPort?: number;
  maxPlayers?: number;
}

/** Prefill Eden's Direct Connect (and Create Room) dialogs. Eden must be closed: it rewrites the file on exit. */
export function writeEdenMultiplayer(configPath: string, prefill: EdenMultiplayerPrefill): void {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const exists = fs.existsSync(configPath);
  const before = exists ? fs.readFileSync(configPath, 'utf8') : '';
  const backup = `${configPath}.capivarii-backup`;
  if (exists && !fs.existsSync(backup)) fs.writeFileSync(backup, before, 'utf8');
  const values: Record<string, string> = {
    'Multiplayer\\nickname': prefill.nickname,
    'Multiplayer\\ip': prefill.ip,
    'Multiplayer\\port': String(prefill.port),
  };
  if (prefill.roomName) {
    values['Multiplayer\\room_name'] = prefill.roomName;
    // 1 = "Unlisted" in Eden's Create Room dialog: the room lives on the tailnet, never in a public lobby.
    values['Multiplayer\\host_type'] = '1';
  }
  if (prefill.roomPort) values['Multiplayer\\room_port'] = String(prefill.roomPort);
  if (prefill.maxPlayers) values['Multiplayer\\max_player'] = String(prefill.maxPlayers);
  values['Multiplayer\\room_nickname'] = prefill.nickname;
  const after = setIniKeys(before, 'UI', values);
  const tmp = `${configPath}.capivarii-tmp`;
  fs.writeFileSync(tmp, after, 'utf8');
  fs.renameSync(tmp, configPath);
}

// --- Room server ---

const roomSupportCache = new Map<string, { stamp: string; ok: boolean }>();

/** Does this eden.exe contain the dedicated room server? Looks for its option text inside the binary. */
export function edenExeHasRoom(exe: string): boolean {
  try {
    const st = fs.statSync(exe);
    const stamp = `${st.size}:${st.mtimeMs}`;
    const cached = roomSupportCache.get(exe);
    if (cached && cached.stamp === stamp) return cached.ok;
    const needle = Buffer.from('preferred-game-id', 'latin1');
    const fd = fs.openSync(exe, 'r');
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    let pos = 0;
    let ok = false;
    try {
      for (;;) {
        const n = fs.readSync(fd, chunk, 0, chunk.length, pos);
        if (n <= 0) break;
        if (chunk.subarray(0, n).includes(needle)) {
          ok = true;
          break;
        }
        if (n < chunk.length) break;
        pos += n - needle.length;
      }
    } finally {
      fs.closeSync(fd);
    }
    roomSupportCache.set(exe, { stamp, ok });
    return ok;
  } catch {
    return false;
  }
}

/** How to start a room with this Eden install, or null when it cannot. */
export function roomCommandFor(edenExe: string): { exe: string; leadingArgs: string[] } | null {
  const dir = path.dirname(edenExe);
  const standalone = path.join(dir, process.platform === 'win32' ? 'eden-room.exe' : 'eden-room');
  if (fs.existsSync(standalone)) return { exe: standalone, leadingArgs: [] };
  // Inside an AppImage the program is compressed, so its text cannot be searched: the official ones have the room.
  if (isEdenAppImage(edenExe) || (isEdenExe(edenExe) && edenExeHasRoom(edenExe))) return { exe: edenExe, leadingArgs: ['--room'] };
  return null;
}

export interface RoomServerOptions {
  bindIp: string;
  port: number;
  roomName: string;
  gameName: string;
  gameIdHex: string | null;
  maxMembers: number;
  workDir: string;
}

export class EdenRoomServer {
  private child: ChildProcess | null = null;
  private exitInfo: string | null = null;
  constructor(private readonly onExit: (reason: string) => void) {}

  get running(): boolean {
    return !!this.child && this.child.exitCode === null && !this.child.killed;
  }

  logFile(workDir: string) {
    return path.join(workDir, 'eden-room.log');
  }

  /** Start the room and wait until it is still alive after a short grace period. */
  async start(edenExe: string, o: RoomServerOptions): Promise<void> {
    const cmd = roomCommandFor(edenExe);
    if (!cmd) throw new Error('ROOM_UNSUPPORTED');
    this.stop();
    fs.mkdirSync(o.workDir, { recursive: true });
    const banList = path.join(o.workDir, 'ban-list.txt');
    if (!fs.existsSync(banList)) fs.writeFileSync(banList, '', 'utf8');
    const args = [
      ...cmd.leadingArgs,
      '--room-name', o.roomName,
      '--room-description', 'Capivarii',
      '--preferred-game', o.gameName,
      '--bind-address', o.bindIp,
      '--port', String(o.port),
      '--max-members', String(o.maxMembers),
      '--ban-list-file', banList,
      '--log-file', this.logFile(o.workDir),
    ];
    if (o.gameIdHex) args.push('--preferred-game-id', o.gameIdHex);
    // No --web-api-url: the room stays private. stdin stays an open pipe; one line on it closes the room.
    const child = spawn(cmd.exe, args, { cwd: o.workDir, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'], env: outsideEnv() });
    this.child = child;
    this.exitInfo = null;
    child.on('exit', (code) => {
      this.exitInfo = `exit code ${code}`;
      if (this.child === child) {
        this.child = null;
        this.onExit(this.exitInfo);
      }
    });
    child.on('error', (err) => {
      this.exitInfo = err.message;
      if (this.child === child) {
        this.child = null;
        this.onExit(err.message);
      }
    });
    await new Promise((r) => setTimeout(r, 1500));
    if (!this.running) {
      const tail = readTail(this.logFile(o.workDir));
      throw new Error(`ROOM_EXITED:${this.exitInfo || '?'}${tail ? `:${tail}` : ''}`);
    }
  }

  stop() {
    const child = this.child;
    this.child = null;
    if (!child || child.exitCode !== null) return;
    try {
      child.stdin?.write('q\n');
      child.stdin?.end();
    } catch {
      // ignore
    }
    setTimeout(() => {
      if (child.exitCode === null) {
        try {
          child.kill();
        } catch {
          // already gone
        }
      }
    }, 2500);
  }
}

function readTail(file: string): string {
  try {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.trim().split(/\r?\n/).filter((l) => /error|fail|critical/i.test(l));
    return (lines.pop() || '').replace(/[A-Za-z]:\\[^\s]+/g, '…').slice(0, 200);
  } catch {
    return '';
  }
}

// --- ENet probe ---

/**
 * Send one ENet CONNECT to a room and wait for VERIFY_CONNECT: proof that an Eden room (ENet) answers on that
 * address and UDP port. The half-open peer it leaves behind times out on its own after a few seconds; it never
 * counts as a room member (members join with a separate request after the connect).
 */
export function probeEnetRoom(ip: string, port: number, timeoutMs = 2500): Promise<{ ok: boolean; ms: number; detail: string }> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const started = Date.now();
    let done = false;
    const finish = (ok: boolean, detail: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // closed
      }
      resolve({ ok, ms: Date.now() - started, detail });
    };
    const timer = setTimeout(() => finish(false, 'no answer'), timeoutMs);
    socket.on('error', (err) => finish(false, err.message));
    socket.on('message', (msg) => {
      // Protocol header: peerID (2) + sentTime (2, present when flag 0x8000 is set), then commands.
      if (msg.length < 4) return;
      const flags = msg.readUInt16BE(0);
      let offset = flags & 0x8000 ? 4 : 2;
      while (offset + 4 <= msg.length) {
        const command = msg[offset] & 0x0f;
        if (command === 3) return finish(true, 'VERIFY_CONNECT');
        // Skip known command sizes; stop on anything else.
        const sizes: Record<number, number> = { 1: 8, 2: 48, 3: 44, 4: 8, 5: 4 };
        const size = sizes[command];
        if (!size) break;
        offset += size;
      }
    });
    const packet = Buffer.alloc(4 + 48);
    packet.writeUInt16BE(0x8000 | 0x0fff, 0); // no peer yet + sent-time flag
    packet.writeUInt16BE(Date.now() & 0xffff, 2);
    let o = 4;
    packet[o++] = 2 | 0x80; // CONNECT, acknowledge requested
    packet[o++] = 0xff; // channel
    packet.writeUInt16BE(1, o); // reliable sequence number
    o += 2;
    packet.writeUInt16BE(0, o); // outgoingPeerID
    o += 2;
    packet[o++] = 0xff; // incomingSessionID
    packet[o++] = 0xff; // outgoingSessionID
    packet.writeUInt32BE(1392, o); // mtu
    o += 4;
    packet.writeUInt32BE(32768, o); // windowSize
    o += 4;
    packet.writeUInt32BE(1, o); // channelCount
    o += 4;
    packet.writeUInt32BE(0, o); // incomingBandwidth
    o += 4;
    packet.writeUInt32BE(0, o); // outgoingBandwidth
    o += 4;
    packet.writeUInt32BE(5000, o); // packetThrottleInterval
    o += 4;
    packet.writeUInt32BE(2, o); // packetThrottleAcceleration
    o += 4;
    packet.writeUInt32BE(2, o); // packetThrottleDeceleration
    o += 4;
    packet.writeUInt32BE(randomInt(1, 0x7fffffff), o); // connectID
    o += 4;
    packet.writeUInt32BE(0, o); // data
    socket.send(packet, port, ip, (err) => {
      if (err) finish(false, err.message);
    });
  });
}
