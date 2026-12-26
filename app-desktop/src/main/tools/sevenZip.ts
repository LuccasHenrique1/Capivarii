import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * The 7za.exe shipped in resources/bin (installed app, see electron-builder.yml) or found in
 * node_modules/7zip-bin (dev run). Windows 10's tar.exe cannot read LZMA .7z files, so the app
 * carries its own. Linux gets a 7za the same way. Elsewhere a 7z/7za on PATH is used if there is one.
 */
export function sevenZipPath(): string | null {
  if (os.platform() === 'win32') {
    const candidates = [
      path.join(process.resourcesPath || '', 'bin', '7za.exe'),
      path.join(__dirname, '..', '..', 'node_modules', '7zip-bin', 'win', process.arch, '7za.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', '7-Zip', '7z.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', '7-Zip', '7z.exe'),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }
  // A 7z of the system comes first: unlike 7za, it can also read .rar.
  const onPath = (names: string[]) => {
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      for (const name of names) if (dir && runs(path.join(dir, name))) return path.join(dir, name);
    }
    return null;
  };
  const shipped = [
    path.join(process.resourcesPath || '', 'bin', '7za'),
    path.join(__dirname, '..', '..', 'node_modules', '7zip-bin', os.platform() === 'darwin' ? 'mac' : 'linux', process.arch, '7za'),
  ].find(runs);
  return onPath(['7z', '7zz']) || shipped || onPath(['7za']);
}

function runs(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
