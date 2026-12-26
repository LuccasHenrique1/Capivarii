// Where emulators keep their settings on Linux, and which programs are running there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The settings folder of an emulator: inside the sandbox for "flatpak run <id>", ~/.config otherwise (AppImages too). */
export function linuxConfigDir(exe: string | null | undefined, name: string): string {
  if (exe?.startsWith('flatpak ')) return path.join(os.homedir(), '.var', 'app', exe.trim().split(/\s+/).pop()!, 'config', name);
  const xdg = process.env.XDG_CONFIG_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.config'), name);
}

/** Command lines of the running programs whose file name is one of `names` (lower case). */
export function linuxProcesses(names: string[]): { pid: number; args: string[] }[] {
  const found: { pid: number; args: string[] }[] = [];
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const args = fs.readFileSync(`/proc/${entry}/cmdline`, 'utf8').split('\0').filter(Boolean);
      let exe = '';
      try {
        exe = fs.readlinkSync(`/proc/${entry}/exe`);
      } catch {
        // someone else's process: its command line is enough
      }
      if ([args[0] || '', exe].some((p) => names.includes(path.basename(p).toLowerCase()))) found.push({ pid: Number(entry), args });
    } catch {
      // it ended meanwhile
    }
  }
  return found;
}

/** A process and everything it started: an AppImage runs the emulator as its child. */
export function linuxProcessTree(pid: number): number[] {
  const children = new Map<number, number[]>();
  for (const entry of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      // "pid (name) state ppid …": the name may hold spaces and parentheses.
      const stat = fs.readFileSync(`/proc/${entry}/stat`, 'utf8');
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      children.set(parent, [...(children.get(parent) || []), Number(entry)]);
    } catch {
      // it ended meanwhile
    }
  }
  const tree = [pid];
  for (let i = 0; i < tree.length; i++) tree.push(...(children.get(tree[i]) || []));
  return tree;
}
