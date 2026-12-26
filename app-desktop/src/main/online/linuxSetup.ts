// Tailscale on Linux: how to install it, and the two things that need the administrator. The app never asks for a
// password and never runs a script as root: installing is a command the person reads and runs, and the rest goes through
// the system's own password window (polkit).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { outsideEnv } from '../emulators/linuxPaths.js';

/** From /etc/os-release. Distributions without the package of their own use Tailscale's official script. */
export function installCommand(osRelease: string): string {
  const field = (name: string) => osRelease.match(new RegExp(`^${name}="?([^"\n]*)"?$`, 'm'))?.[1].toLowerCase() || '';
  const family = `${field('ID')} ${field('ID_LIKE')}`.split(/\s+/);
  const is = (...names: string[]) => names.some((n) => family.includes(n));
  const install = is('arch') ? 'sudo pacman -S --needed tailscale' : is('fedora') && !is('rhel', 'centos') ? 'sudo dnf install tailscale' : 'curl -fsSL https://tailscale.com/install.sh | sh';
  return `${install} && sudo systemctl enable --now tailscaled && sudo tailscale set --operator=$USER`;
}

export function thisInstallCommand(): string {
  try {
    return installCommand(fs.readFileSync('/etc/os-release', 'utf8'));
  } catch {
    return installCommand('');
  }
}

export const needsOperator = (message: string) => /access denied|--operator=/i.test(message);

export const userName = (): string | null => {
  const name = os.userInfo().username;
  return /^[A-Za-z_][\w.-]*\$?$/.test(name) ? name : null;
};

/** 'canceled': the password window was closed. 'no-window': this desktop has none, so a terminal is needed. */
export type RootResult = 'ok' | 'canceled' | 'no-window' | 'failed';

export class RootError extends Error {
  constructor(public readonly why: RootResult) {
    super(`root: ${why}`);
  }
}

/** The command that runs a program as root after the system's password window, or null without polkit. */
export function rootCommand(program: string, args: string[]): { file: string; args: string[] } | null {
  const file = ['/usr/bin/pkexec', '/run/wrappers/bin/pkexec'].find((p) => fs.existsSync(p));
  // --disable-internal-agent: without a password window it fails, instead of asking in a terminal nobody sees.
  return file ? { file, args: ['--disable-internal-agent', program, ...args] } : null;
}

export const rootResult = (code: unknown): RootResult => (code === 0 ? 'ok' : code === 126 ? 'canceled' : code === 127 ? 'no-window' : 'failed');

function asRoot(program: string, args: string[]): Promise<RootResult> {
  const command = rootCommand(program, args);
  if (!command) return Promise.resolve('no-window');
  return new Promise((resolve) =>
    execFile(command.file, command.args, { timeout: 120_000, env: outsideEnv() }, (err: any) =>
      resolve(rootResult(err ? err.code : 0))
    )
  );
}

export const startService = () => asRoot('systemctl', ['enable', '--now', 'tailscaled']);

/** Lets this user sign in and switch networks without being root. */
export function allowUser(tailscale: string): Promise<RootResult> {
  const user = userName();
  return user ? asRoot(tailscale, ['set', `--operator=${user}`]) : Promise.resolve('failed');
}
