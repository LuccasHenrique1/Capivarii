// Updating on Linux: each copy of the app updates to its own kind. An AppImage takes the place of the old one; a .deb is
// downloaded for the person to install; any other copy (.tar.gz, a distribution's package) goes to the release page.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { outsideEnv } from './emulators/linuxPaths.js';

export type LinuxKind = 'appimage' | 'deb' | null;

export function linuxKind(env: NodeJS.ProcessEnv = process.env, dpkgList = '/var/lib/dpkg/info/capivarii.list'): LinuxKind {
  if (env.APPIMAGE) return 'appimage';
  return fs.existsSync(dpkgList) ? 'deb' : null;
}

/** The file for this kind and processor, or null: the update then opens the release page. */
export function pickLinuxAsset(assets: any[], kind: LinuxKind, arch: string): any {
  if (!kind) return null;
  const cpu = arch === 'arm64' ? /arm64|aarch64/ : /x86_64|amd64|x64/;
  return assets.find((a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith(`.${kind}`) && cpu.test(a.name.toLowerCase())) || null;
}

/** Where the new AppImage is written: beside the running one, or null when that folder is not this user's to change. */
export function besideAppImage(env: NodeJS.ProcessEnv = process.env): string | null {
  const current = env.APPIMAGE;
  if (!current) return null;
  try {
    fs.accessSync(path.dirname(current), fs.constants.W_OK);
    fs.accessSync(current, fs.constants.W_OK);
    return `${current}.new`;
  } catch {
    return null;
  }
}

/** GitHub says the SHA-256 of each file ("sha256:…"). Older releases have none: then there is nothing to compare. */
export async function checkDigest(file: string, digest: unknown): Promise<void> {
  const wanted = typeof digest === 'string' ? digest.match(/^sha256:([0-9a-f]{64})$/)?.[1] : null;
  if (!wanted) return;
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== wanted) throw new Error('the download does not match the release (SHA-256)');
}

/**
 * Opens the AppImage once this process has ended. Electron's own relaunch cannot: its helper runs from inside the old
 * AppImage and goes away with it. This one is the system's shell, and it gives up waiting after 20 seconds.
 */
export function openAfterExit(appImage: string, pid = process.pid) {
  const script = 'i=0; while kill -0 "$1" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.2; i=$((i+1)); done; exec "$2"';
  const child = spawn('/bin/sh', ['-c', script, 'sh', String(pid), appImage], { cwd: path.dirname(appImage), detached: true, stdio: 'ignore', env: outsideEnv() });
  child.on('error', (err) => console.warn('Restart:', err.message));
  child.unref();
}

/** The new file takes the old one's name, so shortcuts keep working. The running copy goes on until it closes. */
export function putInPlace(fresh: string, current: string) {
  fs.chmodSync(fresh, 0o755);
  fs.renameSync(fresh, current);
}
