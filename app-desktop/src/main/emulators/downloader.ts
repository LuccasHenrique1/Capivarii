import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { sevenZipPath } from '../tools/sevenZip.js';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

export interface EmulatorDownloadInfo {
  name: string;
  console: string;
  linuxUrl: string;
  /** The exact file that was tested: anything else is refused. */
  linuxSha256: string;
  archiveType: 'direct' | 'zip';
  binaryName: string;
  extractedName?: string;
  /** Missing: only downloaded on Linux. */
  winUrl?: string;
  winArchiveType?: 'zip' | '7z';
  winBinaryNames?: string[];
}

export const EMULATOR_CATALOG: Record<string, EmulatorDownloadInfo> = {
  DS: {
    name: 'melonDS',
    console: 'DS',
    linuxUrl: 'https://github.com/melonDS-emu/melonDS/releases/download/1.1/melonDS-1.1-appimage-x86_64.zip',
    linuxSha256: 'bf377420a2e95f2cd2cdda17d5372b51c2534f858b038db9ec6d129554875124',
    archiveType: 'zip',
    binaryName: 'melonDS.AppImage',
    extractedName: 'melonDS-x86_64.AppImage',
    winUrl: 'https://github.com/melonDS-emu/melonDS/releases/download/1.1/melonDS-1.1-windows-x86_64.zip',
    winArchiveType: 'zip',
    winBinaryNames: ['melonDS.exe'],
  },
  GBA: {
    name: 'mGBA',
    console: 'GBA',
    linuxUrl: 'https://github.com/mgba-emu/mgba/releases/download/0.10.5/mGBA-0.10.5-appimage-x64.appimage',
    linuxSha256: 'fdf0a5c1588e1606c38315735cf48a9f9dca3573f32a3947ebc956f8297e85cd',
    archiveType: 'direct',
    binaryName: 'mgba.AppImage',
    winUrl: 'https://github.com/mgba-emu/mgba/releases/download/0.10.5/mGBA-0.10.5-win64.7z',
    winArchiveType: '7z',
    winBinaryNames: ['mGBA.exe', 'mgba.exe'],
  },
  PSP: {
    name: 'PPSSPP',
    console: 'PSP',
    linuxUrl: 'https://github.com/hrydgard/ppsspp/releases/download/v1.20.4/PPSSPP-v1.20.4-anylinux-x86_64.AppImage',
    linuxSha256: '661c098e6b7f7610171a57b7c533ce8bba6f2312b71e76d61e850461973eba21',
    archiveType: 'direct',
    binaryName: 'ppsspp.AppImage',
    winUrl: 'https://github.com/hrydgard/ppsspp/releases/download/v1.20.4/PPSSPP-v1.20.4-Windows-x64.zip',
    winArchiveType: 'zip',
    winBinaryNames: ['PPSSPPWindows64.exe', 'PPSSPPWindows.exe'],
  },
  '3DS': {
    name: 'Azahar',
    console: '3DS',
    linuxUrl: 'https://github.com/azahar-emu/azahar/releases/download/2126.2/azahar.AppImage',
    linuxSha256: 'af037f8b775198f636b14bcfe63fb401b02246ebfefe1025bb905ce042556960',
    archiveType: 'direct',
    binaryName: 'azahar.AppImage',
    winUrl: 'https://github.com/azahar-emu/azahar/releases/download/2126.2/azahar-windows-msvc-2126.2.zip',
    winArchiveType: 'zip',
    winBinaryNames: ['azahar.exe', 'azahar-qt.exe'],
  },
  PS2: {
    name: 'PCSX2',
    console: 'PS2',
    linuxUrl: 'https://github.com/PCSX2/pcsx2/releases/download/v2.8.2/pcsx2-v2.8.2-linux-appimage-x64-Qt.AppImage',
    linuxSha256: '0c46bb6a88aa2782b10853a7b07cf3387ba99cbef2b966372cd2315b8571abea',
    archiveType: 'direct',
    binaryName: 'pcsx2.AppImage',
    winUrl: 'https://github.com/PCSX2/pcsx2/releases/download/v2.8.2/pcsx2-v2.8.2-windows-x64-Qt.7z',
    winArchiveType: '7z',
    winBinaryNames: ['pcsx2-qt.exe', 'pcsx2.exe'],
  },
  GameCube: {
    name: 'Dolphin',
    console: 'GameCube',
    linuxUrl: 'https://github.com/pkgforge-dev/Dolphin-emu-AppImage/releases/download/2609%402026-10-01_1790876487/Dolphin_Emulator-2609-anylinux-x86_64.AppImage',
    linuxSha256: 'd033d883870c3cd3224fa28b8b70ac932f464f4f6c3dea4e331f875c811d437a',
    archiveType: 'direct',
    binaryName: 'dolphin.AppImage',
    winUrl: 'https://dl.dolphin-emu.org/releases/2412/dolphin-2412-x64.7z',
    winArchiveType: '7z',
    winBinaryNames: ['Dolphin.exe'],
  },
  Wii: {
    name: 'Dolphin',
    console: 'Wii',
    linuxUrl: 'https://github.com/pkgforge-dev/Dolphin-emu-AppImage/releases/download/2609%402026-10-01_1790876487/Dolphin_Emulator-2609-anylinux-x86_64.AppImage',
    linuxSha256: 'd033d883870c3cd3224fa28b8b70ac932f464f4f6c3dea4e331f875c811d437a',
    archiveType: 'direct',
    binaryName: 'dolphin.AppImage',
    winUrl: 'https://dl.dolphin-emu.org/releases/2412/dolphin-2412-x64.7z',
    winArchiveType: '7z',
    winBinaryNames: ['Dolphin.exe'],
  },
  WiiU: {
    name: 'Cemu',
    console: 'WiiU',
    linuxUrl: 'https://github.com/cemu-project/Cemu/releases/download/v2.6/Cemu-2.6-x86_64.AppImage',
    linuxSha256: '0c20c4aeb800bb13d9bab9474ef45a6f8fcde6402cad9b32ac2a1bbd03186313',
    archiveType: 'direct',
    binaryName: 'cemu.AppImage',
    winUrl: 'https://github.com/cemu-project/Cemu/releases/download/v2.6/cemu-2.6-windows-x64.zip',
    winArchiveType: 'zip',
    winBinaryNames: ['Cemu.exe'],
  },
  Switch: {
    name: 'Eden',
    console: 'Switch',
    linuxUrl: 'https://stable.eden-emu.dev/v0.2.1/Eden-Linux-v0.2.1-amd64-gcc-standard.AppImage',
    linuxSha256: '2fae658397daf13c118082a3eb65d61a6519967b5e22e6667756baecf6000c5a',
    archiveType: 'direct',
    binaryName: 'eden.AppImage',
  },
};

export class EmulatorDownloader {
  private static activeDownloads = new Map<string, Promise<{ success: boolean; path?: string; message: string }>>();

  static getBaseDir(): string {
    if (os.platform() === 'win32') {
      const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      // Capivarii keeps its own managed emulators, apart from an Emufii install.
      return path.join(localApp, 'Capivarii', 'emulators');
    }
    return path.join(os.homedir(), '.config', 'capivarii', 'emulators');
  }

  private static findBinaryInDir(dir: string, candidateNames: string[], maxDepth = 3): string | null {
    if (!fs.existsSync(dir) || maxDepth < 0) return null;
    const lowerTargets = new Set(candidateNames.map((n) => n.toLowerCase()));

    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && lowerTargets.has(entry.name.toLowerCase())) {
          return path.join(dir, entry.name);
        }
      }
      if (maxDepth > 0) {
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const found = this.findBinaryInDir(path.join(dir, entry.name), candidateNames, maxDepth - 1);
            if (found) return found;
          }
        }
      }
    } catch {}
    return null;
  }

  /** Can this PC download it? The Linux builds are for x64. */
  static canDownload(consoleType: string): boolean {
    const info = EMULATOR_CATALOG[consoleType];
    if (!info) return false;
    return os.platform() === 'win32' ? !!info.winUrl : os.platform() === 'linux' && process.arch === 'x64';
  }

  static getManagedPath(consoleType: string): string | null {
    const info = EMULATOR_CATALOG[consoleType];
    if (!info || (os.platform() === 'win32' && !info.winBinaryNames)) return null;
    const targetFolder = consoleType === 'Wii' ? 'GameCube' : consoleType;
    const folderPath = path.join(this.getBaseDir(), targetFolder);

    if (os.platform() === 'win32') {
      const found = this.findBinaryInDir(folderPath, info.winBinaryNames!);
      if (found) return found;
      return path.join(folderPath, info.winBinaryNames![0]);
    }

    return path.join(folderPath, info.binaryName);
  }

  static isDownloaded(consoleType: string): boolean {
    const p = this.getManagedPath(consoleType);
    return !!p && fs.existsSync(p);
  }

  /**
   * Download a single emulator with progress callback.
   */
  static async downloadEmulator(
    consoleType: string,
    onProgress?: (percent: number, status: string) => void
  ): Promise<{ success: boolean; path?: string; message: string }> {
    const key = consoleType === 'Wii' ? 'GameCube' : consoleType;
    const existing = this.activeDownloads.get(key);
    if (existing) {
      return existing;
    }

    const task = this.runDownload(key, onProgress).finally(() => {
      this.activeDownloads.delete(key);
    });

    this.activeDownloads.set(key, task);
    return task;
  }

  private static async streamFileDownload(
    url: string,
    destPath: string,
    label: string,
    onProgress?: (percent: number, status: string) => void
  ): Promise<void> {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'EmuFii-Desktop' },
      redirect: 'follow',
    });

    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`);
    }

    const totalBytes = Number(response.headers.get('content-length')) || 0;
    let receivedBytes = 0;
    const fileStream = fs.createWriteStream(destPath);

    try {
      for await (const chunk of response.body as any) {
        if (!fileStream.write(chunk)) await new Promise<void>((r) => fileStream.once('drain', () => r()));
        receivedBytes += chunk.length;
        if (totalBytes > 0) {
          const percent = Math.min(92, Math.round((receivedBytes / totalBytes) * 85) + 5);
          onProgress?.(
            percent,
            `Downloading ${label}... ${Math.round(receivedBytes / 1024 / 1024)}MB / ${Math.round(totalBytes / 1024 / 1024)}MB`
          );
        } else {
          onProgress?.(50, `Downloading ${label}... ${Math.round(receivedBytes / 1024 / 1024)}MB`);
        }
      }
    } catch (err) {
      fileStream.destroy();
      try { fs.unlinkSync(destPath); } catch {}
      throw err;
    }

    await new Promise<void>((resolve, reject) => {
      fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
  }

  private static async extractWindowsArchive(
    archivePath: string,
    targetDir: string,
    archiveType: 'zip' | '7z'
  ): Promise<void> {
    if (archiveType === 'zip') {
      try {
        await execAsync(`tar -xf "${archivePath}" -C "${targetDir}"`, { timeout: 90000 });
        return;
      } catch {
        const psCmd = `powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force"`;
        await execAsync(psCmd, { timeout: 120000 });
        return;
      }
    }

    // For .7z: the tar.exe of Windows 10 (bsdtar 3.5.2) has no LZMA support and fails on
    // these archives; only Windows 11's newer tar reads them. So the bundled 7za.exe goes
    // first (works on both), then tar, then a 7-Zip the user installed.
    const bundled = this.bundled7za();
    const sevenZipCandidates = [
      ...(bundled ? [bundled] : []),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7z.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', '7-Zip', '7z.exe'),
    ];
    if (bundled) {
      try {
        await execAsync(`"${bundled}" x "${archivePath}" -o"${targetDir}" -y`, { timeout: 180000 });
        return;
      } catch {}
    }
    try {
      await execAsync(`tar -xf "${archivePath}" -C "${targetDir}"`, { timeout: 120000 });
      return;
    } catch {}
    for (const cmd of sevenZipCandidates.slice(bundled ? 1 : 0)) {
      if (!fs.existsSync(cmd)) continue;
      try {
        await execAsync(`"${cmd}" x "${archivePath}" -o"${targetDir}" -y`, { timeout: 180000 });
        return;
      } catch {}
    }
    throw new Error('could not unpack the .7z archive (bundled 7za.exe missing and this Windows tar cannot read it)');
  }

  /** Not every distribution comes with unzip: the 7za that ships with the app goes first. */
  private static async unzip(file: string, targetDir: string): Promise<void> {
    const seven = sevenZipPath();
    if (seven) await execFileAsync(seven, ['x', file, `-o${targetDir}`, '-y'], { timeout: 60000 });
    else await execFileAsync('unzip', ['-q', '-o', file, '-d', targetDir], { timeout: 60000 });
  }

  private static async sha256(file: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
  }

  /** The 7za.exe shipped in resources/bin (installed app) or found in node_modules (dev run). */
  private static bundled7za(): string | null {
    const p = sevenZipPath();
    return p && /7za\.exe$/i.test(p) ? p : null;
  }

  private static async runDownload(
    consoleType: string,
    onProgress?: (percent: number, status: string) => void
  ): Promise<{ success: boolean; path?: string; message: string }> {
    const info = EMULATOR_CATALOG[consoleType];
    if (!info) {
      return { success: false, message: `No automatic download available for console: ${consoleType}` };
    }

    const platform = os.platform();
    if (platform !== 'linux' && platform !== 'win32') {
      return {
        success: false,
        message: `Auto-download is configured for Windows and Linux. Please install ${info.name} manually on macOS.`,
      };
    }

    if (!this.canDownload(consoleType)) {
      return { success: false, message: `There is no ${info.name} download for this PC. Please install it and pick it in Settings.` };
    }

    const targetDir = path.join(this.getBaseDir(), consoleType);

    try {
      fs.mkdirSync(targetDir, { recursive: true });
      onProgress?.(5, `Connecting to download ${info.name}...`);

      if (platform === 'win32' && info.winUrl && info.winArchiveType && info.winBinaryNames) {
        const tempExt = info.winArchiveType === 'zip' ? 'zip' : '7z';
        const tempPath = path.join(targetDir, `${consoleType}_temp.${tempExt}`);

        await this.streamFileDownload(info.winUrl, tempPath, info.name, onProgress);

        onProgress?.(94, `Extracting and configuring ${info.name}...`);
        // Never fall back to an emulator's own installer: it installs outside this folder's control
        // and leaves shortcuts on the desktop.
        try {
          await this.extractWindowsArchive(tempPath, targetDir, info.winArchiveType);
        } finally {
          try { fs.unlinkSync(tempPath); } catch {}
        }

        const resolvedExe = this.findBinaryInDir(targetDir, info.winBinaryNames);
        if (!resolvedExe || !fs.existsSync(resolvedExe)) {
          return {
            success: false,
            message: `Downloaded ${info.name}, but executable (${info.winBinaryNames[0]}) was not found after extraction.`,
          };
        }

        onProgress?.(100, `${info.name} installed and configured!`);
        return {
          success: true,
          path: resolvedExe,
          message: `${info.name} downloaded and ready.`,
        };
      }

      // Linux download path
      const finalBinaryPath = path.join(targetDir, info.binaryName);
      const isZip = info.archiveType === 'zip';
      const tempPath = isZip
        ? path.join(targetDir, `${consoleType}_temp.zip`)
        : path.join(targetDir, `${consoleType}_temp.AppImage`);

      await this.streamFileDownload(info.linuxUrl, tempPath, info.name, onProgress);
      if ((await this.sha256(tempPath)) !== info.linuxSha256) {
        fs.rmSync(tempPath, { force: true });
        throw new Error('the file is not the one that was checked (SHA-256)');
      }

      if (isZip) {
        onProgress?.(96, `Extracting ${info.name}...`);
        try {
          await this.unzip(tempPath, targetDir);
        } finally {
          fs.rmSync(tempPath, { force: true });
        }

        if (info.extractedName && info.extractedName !== info.binaryName) {
          const extractedPath = path.join(targetDir, info.extractedName);
          if (fs.existsSync(extractedPath)) {
            try { fs.unlinkSync(finalBinaryPath); } catch {}
            fs.renameSync(extractedPath, finalBinaryPath);
          }
        }
      } else {
        try { fs.unlinkSync(finalBinaryPath); } catch {}
        fs.renameSync(tempPath, finalBinaryPath);
      }

      fs.chmodSync(finalBinaryPath, 0o755);

      onProgress?.(100, `${info.name} installed successfully!`);
      return {
        success: true,
        path: finalBinaryPath,
        message: `${info.name} downloaded and ready.`,
      };
    } catch (err: any) {
      return { success: false, message: `Failed to download ${info.name}: ${err.message}` };
    }
  }

  /**
   * Download all missing emulators sequentially with progress reporting.
   */
  static async downloadAll(
    onProgress?: (consoleType: string, percent: number, status: string) => void
  ): Promise<{ success: boolean; results: Record<string, boolean> }> {
    const consoles = ['DS', 'GBA', 'PSP', '3DS', 'PS2', 'GameCube', 'WiiU', 'Switch'].filter((c) => this.canDownload(c));
    const results: Record<string, boolean> = {};

    for (const c of consoles) {
      if (this.isDownloaded(c)) {
        results[c] = true;
        onProgress?.(c, 100, 'Already installed');
        continue;
      }

      const res = await this.downloadEmulator(c, (percent, status) => {
        onProgress?.(c, percent, status);
      });
      results[c] = res.success;
    }

    return {
      success: Object.values(results).every(Boolean),
      results,
    };
  }
}
