// Adding games from paths the user picked or dropped: a game file, a folder of games, or a
// .7z/.zip holding a game (unpacked into the Capivarii ROMs folder with the bundled 7za).
// Every path gets an outcome, so the window can say exactly why something was not added.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { scanDirectory, scanFile, detectConsole } from './scanner.js';
import { sevenZipPath } from '../tools/sevenZip.js';

const execFileAsync = promisify(execFile);

export type AddOutcome =
  | { path: string; kind: 'game'; count: 1; title: string }
  | { path: string; kind: 'folder'; count: number }
  | { path: string; kind: 'archive'; count: number; dest: string }
  | { path: string; kind: 'emptyFolder'; unsupported: string[]; archives: number }
  | { path: string; kind: 'unsupported'; ext: string; system: string | null }
  | { path: string; kind: 'archiveNoGame'; unsupported: string[] }
  | { path: string; kind: 'missing' }
  | { path: string; kind: 'error'; message: string };

export interface AddDeps {
  addRomDirectory(dir: string): void;
  addRomFile(file: string): void;
  romDirectories(): string[];
  specialRomDir(): string;
  progress(p: { name: string; percent: number }): void;
}

const ARCHIVE_EXTS = new Set(['7z', 'zip', 'rar']);

/** Formats of systems Capivarii has no emulator for: named, so the message can say which. */
const OTHER_SYSTEMS: Record<string, string> = {
  wua: 'Wii U', wud: 'Wii U', wux: 'Wii U', rpx: 'Wii U', wup: 'Wii U',
  n64: 'Nintendo 64', z64: 'Nintendo 64', v64: 'Nintendo 64',
  nes: 'NES', fds: 'Famicom Disk System',
  sfc: 'Super Nintendo', smc: 'Super Nintendo',
  gb: 'Game Boy', gbc: 'Game Boy Color',
  md: 'Mega Drive', gen: 'Mega Drive', smd: 'Mega Drive', sms: 'Master System', gg: 'Game Gear',
  cue: 'PlayStation', ccd: 'PlayStation', m3u: 'PlayStation',
  xex: 'Xbox 360', xbe: 'Xbox',
};

const extOf = (p: string) => path.extname(p).toLowerCase().replace(/^\./, '');
const isGameName = (name: string) => !ARCHIVE_EXTS.has(extOf(name)) && !!detectConsole(name);

function walk(dir: string, depth: number, out: string[]) {
  if (depth < 0 || out.length > 5000) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && !e.name.startsWith('.')) walk(full, depth - 1, out);
    else if (e.isFile()) out.push(full);
  }
}

function systemsOf(names: string[]): string[] {
  const found = new Set<string>();
  for (const n of names) {
    const sys = OTHER_SYSTEMS[extOf(n)];
    if (sys) found.add(sys);
  }
  return [...found];
}

async function listArchive(tool: string, archive: string): Promise<string[]> {
  const { stdout } = await execFileAsync(tool, ['l', '-slt', '-ba', archive], {
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 60000,
  });
  return stdout
    .split(/\r?\n/)
    .filter((l) => l.startsWith('Path = '))
    .map((l) => l.slice(7));
}

function extractArchive(tool: string, archive: string, dest: string, onPercent: (n: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    // -aos: keep files already there (adding the same archive twice does not unpack it again).
    const child = spawn(tool, ['x', archive, `-o${dest}`, '-aos', '-y', '-bsp1', '-bso0', '-bse1'], { windowsHide: true });
    let errText = '';
    let last = -1;
    child.stdout.on('data', (buf: Buffer) => {
      const all = buf.toString().match(/(\d{1,3})%/g);
      const n = all ? parseInt(all[all.length - 1], 10) : NaN;
      if (!Number.isNaN(n) && n !== last) {
        last = n;
        onPercent(n);
      }
    });
    child.stderr.on('data', (buf: Buffer) => {
      errText = (errText + buf.toString()).slice(-600);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 || code === 1) resolve(); // 1 = warnings only
      else reject(new Error(errText.trim().split(/\r?\n/).pop() || `7-Zip exit ${code}`));
    });
  });
}

async function addArchive(file: string, deps: AddDeps): Promise<AddOutcome> {
  const ext = extOf(file);
  const tool = sevenZipPath();
  if (!tool || (ext === 'rar' && /7za(\.exe)?$/i.test(tool))) {
    return { path: file, kind: 'error', message: ext === 'rar' ? 'rar' : 'no7z' };
  }
  let names: string[];
  try {
    names = await listArchive(tool, file);
  } catch {
    return { path: file, kind: 'error', message: 'unreadable' };
  }
  if (!names.some(isGameName)) {
    return { path: file, kind: 'archiveNoGame', unsupported: systemsOf(names) };
  }

  const base = path.basename(file, path.extname(file)).replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Jogo';
  const special = deps.specialRomDir();
  const dest = path.join(special, base);
  fs.mkdirSync(dest, { recursive: true });
  try {
    deps.progress({ name: base, percent: 0 });
    await extractArchive(tool, file, dest, (percent) => deps.progress({ name: base, percent }));
  } catch (err: any) {
    return { path: file, kind: 'error', message: String(err?.message || err) };
  } finally {
    deps.progress({ name: base, percent: 100 });
  }
  const games = await scanDirectory(dest);
  if (!deps.romDirectories().includes(special)) deps.addRomDirectory(dest);
  return { path: file, kind: 'archive', count: games.length, dest };
}

export async function addPaths(paths: string[], deps: AddDeps): Promise<AddOutcome[]> {
  const out: AddOutcome[] = [];
  for (const raw of paths) {
    const p = typeof raw === 'string' ? raw.trim() : '';
    // A file dragged out of an archive window (7-Zip, WinRAR, Explorer's zip view) has no
    // real path on disk: only its name arrives.
    if (!p || !path.isAbsolute(p) || !fs.existsSync(p)) {
      out.push({ path: p, kind: 'missing' });
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(p);
    } catch {
      out.push({ path: p, kind: 'missing' });
      continue;
    }

    if (stat.isDirectory()) {
      const games = await scanDirectory(p);
      if (games.length) {
        deps.addRomDirectory(p);
        out.push({ path: p, kind: 'folder', count: games.length });
        continue;
      }
      // No game files: unpack the archives in it that hold one (at most 10), else say what is there.
      const files: string[] = [];
      walk(p, 3, files);
      const archives = files.filter((f) => ARCHIVE_EXTS.has(extOf(f))).slice(0, 10);
      let unpacked = 0;
      for (const a of archives) {
        const r = await addArchive(a, deps);
        if (r.kind === 'archive' && r.count) unpacked += r.count;
        else if (r.kind !== 'archive') out.push(r);
      }
      if (unpacked) out.push({ path: p, kind: 'folder', count: unpacked });
      else if (!archives.length) out.push({ path: p, kind: 'emptyFolder', unsupported: systemsOf(files), archives: 0 });
      continue;
    }

    const ext = extOf(p);
    if (ARCHIVE_EXTS.has(ext)) {
      out.push(await addArchive(p, deps));
      continue;
    }
    const item = await scanFile(p);
    if (item) {
      deps.addRomFile(p);
      out.push({ path: p, kind: 'game', count: 1, title: item.displayName });
    } else {
      out.push({ path: p, kind: 'unsupported', ext, system: OTHER_SYSTEMS[ext] || null });
    }
  }
  return out;
}
