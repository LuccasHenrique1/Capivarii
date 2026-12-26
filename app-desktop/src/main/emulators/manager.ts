import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { app } from 'electron';
import { EmulatorDownloader } from './downloader.js';
import { addPcsx2Gamepad, pcsx2WindowsDataDir, saveOnClose } from './pcsx2Config.js';
import { cemuArgs, configureCemu, correctSteamPads } from './cemuConfig.js';
import { configureDolphin, configureMelonDs, configureMgba } from './linuxControllers.js';
import { AZAHAR_QUIET, azaharConfigPath, EDEN_QUIET, edenConfigPath, isEdenExe, quietQtSettings } from '../online/eden.js';
import { linuxConfigDir, linuxProcesses, linuxPrograms, linuxProcessTree, emulatorEnv } from './linuxPaths.js';
import { askToClose, savePlan, saveState } from './gameExit.js';

export interface EmulatorInfo {
  name: string;
  console: string;
  executablePath?: string | null;
  isInstalled: boolean;
  notes?: string;
}

export interface LaunchOptions {
  romPath: string;
  isHost: boolean;
  code: string;
  title?: string;
  hostIp?: string | null;
  port?: number | null;
  discId?: string | null;
  ps2ElfCrc?: string | null;
  customExecutable?: string | null;
  appResourceDir?: string;
  /** Plain local play: skip the netplay auto-configuration (ad hoc server, DEV9 link). */
  localOnly?: boolean;
  /**
   * Capivarii online (Tailscale): the host's Tailscale IP. When set, the netplay auto-configuration points at it
   * instead of the old Emufii relay address. isHost says whether this PC is that host.
   */
  onlineHostIp?: string | null;
  /** Eden only: join a room on launch through eden-cli ("nick:password@ip:port"), when eden-cli.exe sits next to eden.exe. */
  edenCliJoin?: string | null;
  /**
   * Netplay that starts from the emulator's own menu: open it in a window, with these values already filled in.
   */
  netplay?: { nickname: string; ip: string; port: number } | null;
}

export interface ActiveGame {
  console: string;
  title: string;
  exe: string;
  romPath: string;
  pid: number;
}

export class EmulatorManager {
  private static activeChild: any = null;
  private static onExitCallback: (() => void) | null = null;
  static active: ActiveGame | null = null;
  private static onStart: (() => void) | null = null;

  static setOnGameStart(cb: () => void) {
    this.onStart = cb;
  }

  /** Asks the emulator for a save state. false: it has none, or no new state file showed up. */
  static async saveActiveGame(): Promise<boolean> {
    const game = this.active;
    if (!game) return true;
    const plan = savePlan(game.console, game.exe, game.romPath, app.getPath('documents'));
    // On Linux nobody checked yet that PCSX2 saves when it is asked to close: do not promise it.
    if (plan === 'on-close') return process.platform !== 'linux';
    return !!plan && saveState(plan, game.pid);
  }

  /** Closes the window as the user would, and only ends the process when it does not answer. */
  static async closeActiveGame(): Promise<void> {
    const child = this.activeChild;
    if (!child?.pid) return;
    const gone = new Promise<boolean>((resolve) => child.once('exit', () => resolve(true)));
    const wait = (ms: number) => Promise.race([gone, new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
    await askToClose(child.pid);
    if (await wait(8000)) return;
    // A "really quit?" box swallowed the first request.
    await askToClose(child.pid);
    if (await wait(4000)) return;
    this.killActiveGame();
    await wait(process.platform === 'linux' ? 6000 : 2000);
  }

  static setOnGameExit(cb: () => void) {
    this.onExitCallback = cb;
  }

  static killActiveGame(quiet = false) {
    if (this.activeChild && !this.activeChild.killed) {
      this.endProcess(this.activeChild);
      this.activeChild = null;
      this.active = null;
      // The 'exit' event finds another child (or none) and stays quiet, so say it here.
      if (!quiet) this.onExitCallback?.();
    }
  }

  /** Azahar and melonDS may ignore the request to end on Linux, and would stay open behind the app. */
  private static endProcess(child: any) {
    const tree = process.platform === 'linux' && child.pid ? linuxProcessTree(child.pid) : [];
    let gone = false;
    child.once?.('exit', () => (gone = true));
    try {
      child.kill();
    } catch {}
    if (!tree.length) return;
    setTimeout(() => {
      if (gone) return;
      for (const pid of tree.reverse()) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
    }, 5000);
  }

  /** Process ids of a program, by its file name. */
  private static running(exe: string): Promise<number[]> {
    // An AppImage starts as a copy of its file and turns into the emulator inside: only that one counts.
    if (process.platform === 'linux') return Promise.resolve(linuxPrograms(exe.startsWith('flatpak ') ? exe.split('.').pop()! : path.basename(exe).replace(/[-_.].*$/, '')));
    const tasklist = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe');
    return new Promise((resolve) =>
      execFile(tasklist, ['/FI', `IMAGENAME eq ${path.basename(exe)}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000 }, (err, out) =>
        resolve(err ? [] : [...String(out).matchAll(/^"[^"]+","(\d+)"/gm)].map((m) => Number(m[1])))
      )
    );
  }

  private static async wrongPads(exe: string): Promise<boolean> {
    await new Promise((r) => setTimeout(r, 2500)); // Steam makes its controllers as the game starts
    try {
      return correctSteamPads(exe);
    } catch (err) {
      console.warn('Cemu controllers:', err);
      return false;
    }
  }

  /** Closes a program Steam opened and waits until Steam also knows it is over: it would not open it again before. */
  private static async endOpened(pid: number): Promise<void> {
    const over = () => !linuxProcesses(['reaper']).some((p) => p.args.includes('SteamLaunch')) && !fs.existsSync(`/proc/${pid}`);
    for (let i = 0; i < 30 && !over(); i++) {
      if (i === 0 || i === 12) await askToClose(pid);
      await new Promise((r) => setTimeout(r, 500));
    }
    if (fs.existsSync(`/proc/${pid}`)) for (const p of linuxProcessTree(pid)) try { process.kill(p, 'SIGKILL'); } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }

  /**
   * A game that another program (Steam) opens: `open` asks for it, and the emulator that shows up is followed like one
   * started here. false: nothing showed up.
   */
  static async openThrough(game: Omit<ActiveGame, 'pid'>, open: () => void, waitMs = 90_000, again = false): Promise<boolean> {
    const before = new Set(await this.running(game.exe));
    open();
    const until = Date.now() + waitMs;
    let pid = 0;
    while (!pid) {
      if (Date.now() > until) return false;
      await new Promise((r) => setTimeout(r, 700));
      pid = (await this.running(game.exe)).find((p) => !before.has(p)) || 0;
    }
    if (process.platform === 'linux' && game.console === 'WiiU' && !again && (await this.wrongPads(game.exe))) {
      // Open it once more, before anyone is told the game is on.
      await this.endOpened(pid);
      return this.openThrough(game, open, waitMs, true);
    }
    const child = Object.assign(new EventEmitter(), {
      pid,
      killed: false,
      kill() {
        try {
          process.kill(pid);
        } catch {}
      },
    });
    this.activeChild = child;
    this.active = { ...game, pid };
    this.onStart?.();
    const timer = setInterval(() => {
      try {
        process.kill(pid, 0);
      } catch (err: any) {
        if (err?.code === 'EPERM') return; // it is there, only not ours to touch
        clearInterval(timer);
        child.emit('exit');
        if (this.activeChild !== child) return;
        this.activeChild = null;
        this.active = null;
        this.onExitCallback?.();
      }
    }, 700);
    return true;
  }

  private static findBinary(candidates: string[]): string | null {
    for (const candidate of candidates) {
      if (candidate.startsWith('flatpak')) {
        const parts = candidate.split(' ');
        const appId = parts[parts.length - 1];
        const sysPath = path.join('/var/lib/flatpak/app', appId);
        const userPath = path.join(os.homedir(), '.local/share/flatpak/app', appId);
        if (fs.existsSync(sysPath) || fs.existsSync(userPath)) {
          return candidate;
        }
        continue;
      }
      const expanded = candidate.replace(/^~(?=$|\/|\\)/, os.homedir());
      if (fs.existsSync(expanded)) {
        return expanded;
      }
    }
    return null;
  }

  // --- PPSSPP ---
  static detectPpsspp(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'PPSSPP', console: 'PSP', executablePath: customPath, isInstalled: true };
    }

    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('PSP');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/ppsspp',
        '/usr/bin/PPSSPPSDL',
        '/usr/local/bin/ppsspp',
        'flatpak run org.ppsspp.PPSSPP',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || 'C:\\Users\\User\\AppData\\Local';
      candidates = [
        ...(managed ? [managed] : []),
        path.join(progFiles, 'PPSSPP', 'PPSSPPWindows64.exe'),
        path.join(localApp, 'PPSSPP', 'PPSSPPWindows64.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/PPSSPPSDL.app/Contents/MacOS/PPSSPPSDL'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'PPSSPP',
      console: 'PSP',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Auto-configures ad hoc networking and proAdhocServer=10.66.1.1',
    };
  }

  static getPpssppMemstickDir(exe?: string | null): string {
    const platform = os.platform();
    const home = os.homedir();
    if (platform === 'linux') {
      return path.join(linuxConfigDir(exe, 'ppsspp'), 'PSP');
    } else if (platform === 'win32') {
      const docs = process.env.USERPROFILE
        ? path.join(process.env.USERPROFILE, 'Documents', 'PPSSPP', 'PSP')
        : path.join(home, 'Documents', 'PPSSPP', 'PSP');
      return docs;
    } else {
      return path.join(home, 'Library', 'Application Support', 'PPSSPP', 'PSP');
    }
  }

  static async configurePpsspp(discId: string, onlineHostIp?: string | null, isHost = false, exe?: string | null): Promise<string | null> {
    const memstickDir = this.getPpssppMemstickDir(exe);
    const systemDir = path.join(memstickDir, 'SYSTEM');
    try {
      fs.mkdirSync(systemDir, { recursive: true });
      const cleanDiscId = discId.replace(/[-_.]/g, '').toUpperCase();
      const iniPath = path.join(systemDir, `${cleanDiscId}_ppsspp.ini`);

      let content = '';
      if (fs.existsSync(iniPath)) {
        content = fs.readFileSync(iniPath, 'utf8');
      }

      // Merge or update [Network] section
      const networkConfig = [
        '[Network]',
        'EnableWlan = True',
        // Over Tailscale the host runs PPSSPP's built-in ad hoc server and everyone points at the host's IP.
        `EnableAdhocServer = ${onlineHostIp ? (isHost ? 'True' : 'False') : 'True'}`,
        `proAdhocServer = ${onlineHostIp || '10.66.1.1'}`,
        'AdhocServerRelayMode = 2',
      ].join('\n');

      if (content.includes('[Network]')) {
        content = content.replace(
          /\[Network\][\s\S]*?(?=\n\[|$)/,
          networkConfig
        );
      } else {
        content = content + '\n\n' + networkConfig + '\n';
      }

      fs.writeFileSync(iniPath, content, 'utf8');
      return iniPath;
    } catch {
      return null;
    }
  }

  // --- PCSX2 ---
  static detectPcsx2(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'PCSX2', console: 'PS2', executablePath: customPath, isInstalled: true };
    }

    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('PS2');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/pcsx2-qt',
        '/usr/bin/pcsx2',
        '/usr/local/bin/pcsx2-qt',
        'flatpak run net.pcsx2.PCSX2',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || 'C:\\Users\\User\\AppData\\Local';
      candidates = [
        ...(managed ? [managed] : []),
        path.join(progFiles, 'PCSX2', 'pcsx2-qt.exe'),
        path.join(localApp, 'Programs', 'PCSX2', 'pcsx2-qt.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/PCSX2.app/Contents/MacOS/PCSX2'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'PCSX2',
      console: 'PS2',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Auto-configures DEV9 Local Link and bundles EmuFii_Network.ps2',
    };
  }

  static getPcsx2ConfigDir(exe?: string | null): string {
    const platform = os.platform();
    const home = os.homedir();
    if (platform === 'linux') {
      return linuxConfigDir(exe, 'PCSX2');
    } else if (platform === 'win32') {
      const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
      return path.join(appdata, 'PCSX2');
    } else {
      return path.join(home, 'Library', 'Application Support', 'PCSX2');
    }
  }

  static async configurePcsx2(
    serial: string,
    crc: string,
    isHost: boolean,
    code: string,
    appResourceDir?: string,
    onlineHostIp?: string | null,
    exe?: string | null
  ): Promise<string | null> {
    const configDir = this.getPcsx2ConfigDir(exe);
    const gamesettingsDir = path.join(configDir, 'inis', 'gamesettings');
    const memcardsDir = path.join(configDir, 'memcards');

    try {
      fs.mkdirSync(gamesettingsDir, { recursive: true });
      fs.mkdirSync(memcardsDir, { recursive: true });

      // Copy PS2 network memory card if bundled
      const targetCard = path.join(memcardsDir, 'EmuFii_Network.ps2');
      if (!fs.existsSync(targetCard) && appResourceDir) {
        const srcCard = path.join(appResourceDir, 'ps2', 'emufii-ps2-net.ps2');
        if (fs.existsSync(srcCard)) {
          fs.copyFileSync(srcCard, targetCard);
        }
      }

      let cleanSerial = serial.trim().toUpperCase();
      if (/^[A-Z]{4}\d{5}$/.test(cleanSerial)) {
        cleanSerial = `${cleanSerial.slice(0, 4)}-${cleanSerial.slice(4)}`;
      }
      const cleanCrc = crc.toUpperCase();
      const iniFileName = `${cleanSerial}_${cleanCrc}.ini`;
      const iniPath = path.join(gamesettingsDir, iniFileName);

      const lines = [
        '[DEV9/Eth]',
        'EthEnable = true',
        'EthApi = Local Link',
        `LocalLinkHost = ${isHost ? 'true' : 'false'}`,
        ...(isHost ? [] : [`LocalLinkAddress = ${onlineHostIp || 'emufii'}`]),
        'LocalLinkPort = 19072',
        `LocalLinkRoomCode = ${code.toUpperCase()}`,
        '',
        '[MemoryCards]',
        'Slot1_Enable = true',
        'Slot1_Filename = EmuFii_Network.ps2',
      ];

      fs.writeFileSync(iniPath, lines.join('\n') + '\n', 'utf8');
      return iniPath;
    } catch {
      return null;
    }
  }

  // --- Dolphin ---
  static detectDolphin(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'Dolphin', console: 'GameCube / Wii', executablePath: customPath, isInstalled: true };
    }
    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('GameCube');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/dolphin-emu',
        '/usr/local/bin/dolphin-emu',
        'flatpak run org.DolphinEmu.dolphin-emu',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates = [
        ...(managed ? [managed] : []),
        path.join(progFiles, 'Dolphin-x64', 'Dolphin.exe'),
        path.join(progFiles, 'Dolphin', 'Dolphin.exe'),
        path.join(localApp, 'Dolphin', 'Dolphin.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/Dolphin.app/Contents/MacOS/Dolphin'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'Dolphin',
      console: 'GameCube / Wii',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Launches GameCube and Wii games directly with Netplay connection credentials',
    };
  }

  // --- melonDS ---
  static detectMelonDs(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'melonDS', console: 'DS', executablePath: customPath, isInstalled: true };
    }
    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('DS');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/melonds',
        '/usr/bin/watermelonds',
        'flatpak run net.kuribo64.melonDS',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates = [
        ...(managed ? [managed] : []),
        path.join(progFiles, 'melonDS', 'melonDS.exe'),
        path.join(localApp, 'melonDS', 'melonDS.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/melonDS.app/Contents/MacOS/melonDS'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'melonDS',
      console: 'DS',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Supports direct local wireless or Kaeru WFC multiplayer',
    };
  }

  // --- Azahar / Citra / Lime3DS ---
  static detectAzahar(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'Azahar / Citra', console: '3DS', executablePath: customPath, isInstalled: true };
    }
    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('3DS');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/azahar',
        '/usr/bin/lime3ds',
        '/usr/bin/citra-qt',
        'flatpak run io.github.lime3ds.Lime3DS',
      ];
    } else if (platform === 'win32') {
      const local = process.env.LOCALAPPDATA || 'C:\\Users\\User\\AppData\\Local';
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      candidates = [
        ...(managed ? [managed] : []),
        path.join(local, 'Azahar', 'azahar.exe'),
        path.join(local, 'Azahar', 'azahar-qt.exe'),
        path.join(progFiles, 'Azahar', 'azahar.exe'),
        path.join(local, 'Citra', 'citra-qt.exe'),
        path.join(local, 'Lime3DS', 'lime3ds-qt.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/Lime3DS.app/Contents/MacOS/lime3ds-qt'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'Azahar / Citra',
      console: '3DS',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Multiplayer room host & client support',
    };
  }

  /** eden-cli.exe next to eden.exe, if this Eden install ships it. */
  static findEdenCli(edenExe: string): string | null {
    if (!/eden(\.exe)?$/i.test(path.basename(edenExe))) return null;
    const cli = path.join(path.dirname(edenExe), process.platform === 'win32' ? 'eden-cli.exe' : 'eden-cli');
    return fs.existsSync(cli) ? cli : null;
  }

  // --- Eden / Ryujinx / Yuzu ---
  static detectEden(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'Eden / Ryujinx', console: 'Switch', executablePath: customPath, isInstalled: true };
    }
    const platform = os.platform();
    let candidates: string[] = [];

    if (platform === 'linux') {
      const managed = EmulatorDownloader.getManagedPath('Switch');
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/eden',
        'flatpak run dev.eden_emu.eden',
        '/usr/bin/ryujinx',
        'flatpak run io.github.ryubing.Ryujinx',
        'flatpak run org.ryujinx.Ryujinx',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates = [
        path.join(progFiles, 'Ryujinx', 'Ryujinx.exe'),
        path.join(progFiles, 'Eden', 'eden.exe'),
        path.join(localApp, 'Ryujinx', 'Ryujinx.exe'),
        path.join(localApp, 'Eden', 'eden.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = [
        '/Applications/Ryujinx.app/Contents/MacOS/Ryujinx',
        '/Applications/Eden.app/Contents/MacOS/Eden',
        '/Applications/yuzu.app/Contents/MacOS/yuzu',
      ];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'Eden / Ryujinx',
      console: 'Switch',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Switch Local Wireless / LDN multiplayer',
    };
  }

  static getConnectedGamepad(): string | null {
    try {
      if (os.platform() === 'linux') {
        const devPath = '/proc/bus/input/devices';
        if (fs.existsSync(devPath)) {
          const content = fs.readFileSync(devPath, 'utf8');
          const sections = content.split('\n\n');
          for (const sec of sections) {
            if (/Handlers=.*(js\d+)/.test(sec)) {
              const nameMatch = sec.match(/N:\s*Name="([^"]+)"/);
              if (nameMatch) {
                return nameMatch[1];
              }
            }
          }
        }
      }
    } catch {}
    return null;
  }

  /** Linux only: elsewhere these emulators read other folders. A failure here is no reason not to open the game. */
  private static firstSettings(write: () => void): void {
    if (process.platform !== 'linux') return;
    try {
      write();
    } catch (err) {
      console.warn('Emulator settings:', err);
    }
  }

  /** Player 1 plays with the first controller too, unless the user already mapped one. */
  static configurePcsx2Gamepad(exe: string): void {
    try {
      const dir = process.platform === 'win32' ? pcsx2WindowsDataDir(exe, app.getPath('documents')) : this.getPcsx2ConfigDir(exe);
      const iniPath = path.join(dir, 'inis', 'PCSX2.ini');
      // Before its first run PCSX2 has no settings; its setup wizard creates them and maps the controller itself.
      if (!fs.existsSync(iniPath)) return;
      const before = fs.readFileSync(iniPath, 'utf8');
      const after = saveOnClose(addPcsx2Gamepad(before));
      if (after !== before) fs.writeFileSync(iniPath, after, 'utf8');
    } catch (err) {
      console.error('Could not set up the PCSX2 controller:', err);
    }
  }

  // --- mGBA ---
  static detectMgba(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'mGBA', console: 'GBA', executablePath: customPath, isInstalled: true };
    }
    const platform = os.platform();
    const managed = EmulatorDownloader.getManagedPath('GBA');
    let candidates: string[] = [];

    if (platform === 'linux') {
      candidates = [
        ...(managed ? [managed] : []),
        '/usr/bin/mgba-qt',
        '/usr/bin/mgba',
        '/usr/local/bin/mgba-qt',
        '/usr/local/bin/mgba',
        'flatpak run io.mgba.mGBA',
      ];
    } else if (platform === 'win32') {
      const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates = [
        ...(managed ? [managed] : []),
        path.join(progFiles, 'mGBA', 'mGBA.exe'),
        path.join(progFiles, 'mGBA', 'mgba.exe'),
        path.join(localApp, 'mGBA', 'mGBA.exe'),
      ];
    } else if (platform === 'darwin') {
      candidates = ['/Applications/mGBA.app/Contents/MacOS/mGBA'];
    }

    const found = this.findBinary(candidates);
    return {
      name: 'mGBA',
      console: 'GBA',
      executablePath: found,
      isInstalled: !!found,
      notes: 'Game Boy Advance multiplayer link cable support',
    };
  }

  // --- Cemu ---
  static detectCemu(customPath?: string): EmulatorInfo {
    if (customPath && fs.existsSync(customPath)) {
      return { name: 'Cemu', console: 'WiiU', executablePath: customPath, isInstalled: true };
    }
    const managed = EmulatorDownloader.getManagedPath('WiiU');
    const candidates = managed ? [managed] : [];
    if (os.platform() === 'linux') candidates.push('/usr/bin/cemu', 'flatpak run info.cemu.Cemu');
    else if (os.platform() === 'win32') {
      candidates.push(
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Cemu', 'Cemu.exe'),
        path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Cemu', 'Cemu.exe')
      );
    } else candidates.push('/Applications/Cemu.app/Contents/MacOS/Cemu');
    const found = this.findBinary(candidates);
    return { name: 'Cemu', console: 'WiiU', executablePath: found, isInstalled: !!found };
  }

  /** Cemu's first settings and controllers. A failure here is no reason not to open the game. */
  static configureCemu(exe: string): void {
    try {
      configureCemu(exe, exe === EmulatorDownloader.getManagedPath('WiiU'));
    } catch (err) {
      console.warn('Cemu settings:', err);
    }
  }

  static detectAll(customPaths: Record<string, string> = {}): Record<string, EmulatorInfo> {
    return {
      PSP: this.detectPpsspp(customPaths.PSP),
      PS2: this.detectPcsx2(customPaths.PS2),
      GameCube: this.detectDolphin(customPaths.GameCube),
      Wii: this.detectDolphin(customPaths.Wii),
      DS: this.detectMelonDs(customPaths.DS),
      GBA: this.detectMgba(customPaths.GBA),
      '3DS': this.detectAzahar(customPaths['3DS']),
      Switch: this.detectEden(customPaths.Switch),
      WiiU: this.detectCemu(customPaths.WiiU),
    };
  }

  /**
   * Launch game in the designated emulator, applying auto-configurations.
   */
  static async launchGame(consoleType: string, options: LaunchOptions): Promise<{ success: boolean; message: string }> {
    let emuInfo: EmulatorInfo;

    switch (consoleType) {
      case 'PSP':
        emuInfo = this.detectPpsspp(options.customExecutable || undefined);
        if (options.discId && !options.localOnly) {
          await this.configurePpsspp(options.discId, options.onlineHostIp, options.isHost, emuInfo.executablePath);
        }
        break;
      case 'PS2':
        emuInfo = this.detectPcsx2(options.customExecutable || undefined);
        if (options.discId && options.ps2ElfCrc && !options.localOnly) {
          await this.configurePcsx2(
            options.discId,
            options.ps2ElfCrc,
            options.isHost,
            options.code,
            options.appResourceDir,
            options.onlineHostIp,
            emuInfo.executablePath
          );
        }
        break;
      case 'GameCube':
      case 'Wii':
        emuInfo = this.detectDolphin(options.customExecutable || undefined);
        break;
      case 'DS':
        emuInfo = this.detectMelonDs(options.customExecutable || undefined);
        break;
      case 'GBA':
        emuInfo = this.detectMgba(options.customExecutable || undefined);
        break;
      case '3DS':
        emuInfo = this.detectAzahar(options.customExecutable || undefined);
        break;
      case 'Switch':
        emuInfo = this.detectEden(options.customExecutable || undefined);
        break;
      case 'WiiU':
        emuInfo = this.detectCemu(options.customExecutable || undefined);
        break;
      default:
        return { success: false, message: `Unknown console: ${consoleType}` };
    }

    if (!emuInfo.executablePath) {
      return {
        success: false,
        message: `${emuInfo.name} executable not found. Please install it or set its path in Settings.`,
      };
    }

    try {
      const gamepad = this.getConnectedGamepad();

      // Build console-specific arguments including automatic fullscreen
      const args: string[] = [];
      let exePath: string = emuInfo.executablePath;

      switch (consoleType) {
        case 'DS':
          this.firstSettings(() => configureMelonDs(linuxConfigDir(exePath, 'melonDS')));
          // melonDS starts a LAN game from its Multiplayer menu, which full screen hides.
          args.push(...(options.netplay ? [] : ['-f']), options.romPath);
          break;
        case 'GBA':
          // mGBA: -f / --fullscreen with Escape toggle and gamepad configured
          this.firstSettings(() => configureMgba(linuxConfigDir(exePath, 'mgba')));
          args.push('-f', options.romPath);
          break;
        case 'PSP':
          // PPSSPP: --fullscreen
          args.push('--fullscreen', options.romPath);
          break;
        case 'PS2':
          // PCSX2: -batch -fullscreen with gamepad configured
          this.configurePcsx2Gamepad(exePath);
          args.push('-batch', '-fullscreen', options.romPath);
          break;
        case 'GameCube':
        case 'Wii':
          // Dolphin: -C Dolphin.Display.Fullscreen=True -e <rom> with gamepad configured
          this.firstSettings(() => configureDolphin(linuxConfigDir(exePath, 'dolphin-emu'), gamepad));
          args.push('-C', 'Dolphin.Interface.ConfirmStop=False');
          if (options.netplay) {
            // Netplay has to start before the game does: open Dolphin's window with the netplay form filled in.
            const { nickname, ip, port } = options.netplay;
            const values = { TraversalChoice: 'direct', Nickname: nickname, Address: ip, ConnectPort: port, HostPort: port, UseUPNP: 'False' };
            for (const [k, v] of Object.entries(values)) args.push('-C', `Dolphin.NetPlay.${k}=${v}`);
          } else args.push('-C', 'Dolphin.Display.Fullscreen=True', '-e', options.romPath);
          break;
        case '3DS':
          // Azahar / Citra: -f
          this.firstSettings(() => quietQtSettings(azaharConfigPath(exePath), AZAHAR_QUIET));
          args.push(...(options.netplay ? [] : ['-f']), options.romPath);
          break;
        case 'Switch':
          if (isEdenExe(exePath)) this.firstSettings(() => quietQtSettings(edenConfigPath(exePath), EDEN_QUIET));
          if (emuInfo.executablePath.toLowerCase().includes('eden') || emuInfo.executablePath.toLowerCase().includes('yuzu')) {
            const cli = options.edenCliJoin ? this.findEdenCli(emuInfo.executablePath) : null;
            if (cli) {
              // eden-cli (SDL frontend) is the only Eden build that joins a room from the command line.
              exePath = cli;
              args.push('-f', '-m', options.edenCliJoin!, '-g', options.romPath);
            } else {
              args.push(...(options.netplay ? [] : ['-f']), '-g', options.romPath);
            }
          } else {
            args.push('--fullscreen', options.romPath);
          }
          break;
        case 'WiiU':
          this.configureCemu(exePath);
          args.push(...cemuArgs(options.romPath));
          break;
        default:
          args.push(options.romPath);
      }

      // Kill any previous game process if still active
      this.killActiveGame(true);

      let child: any;
      if (exePath.startsWith('flatpak')) {
        const flatpakArgs = exePath.split(' ').slice(1);
        child = spawn('flatpak', [...flatpakArgs, ...args], { stdio: 'ignore', env: emulatorEnv() });
      } else {
        child = spawn(exePath, args, { stdio: 'ignore', env: emulatorEnv() });
      }

      this.activeChild = child;
      this.active = { console: consoleType, title: options.title || path.basename(options.romPath, path.extname(options.romPath)), exe: exePath, romPath: options.romPath, pid: child.pid || 0 };
      this.onStart?.();

      const onGone = () => {
        if (this.activeChild !== child) return;
        this.activeChild = null;
        this.active = null;
        this.onExitCallback?.();
      };
      child.on('exit', onGone);
      child.on('error', onGone);

      return {
        success: true,
        message: `Launched ${emuInfo.name} in Fullscreen with ${path.basename(options.romPath)}`,
      };
    } catch (err: any) {
      return { success: false, message: `Failed to launch ${emuInfo.name}: ${err.message}` };
    }
  }
}
