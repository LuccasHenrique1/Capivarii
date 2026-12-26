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

/** Where an emulator keeps its saves: ~/.local/share, or inside the sandbox. */
export function linuxDataDir(exe: string, name: string): string {
  if (exe.startsWith('flatpak ')) return path.join(os.homedir(), '.var', 'app', exe.trim().split(/\s+/).pop()!, 'data', name);
  const xdg = process.env.XDG_DATA_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.local', 'share'), name);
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

/** Process ids of the programs whose own file has this name, whatever they were called with. */
export function linuxPrograms(name: string): number[] {
  return linuxProcesses([name.toLowerCase()])
    .map((p) => p.pid)
    .filter((pid) => {
      try {
        return path.basename(fs.readlinkSync(`/proc/${pid}/exe`)).toLowerCase() === name.toLowerCase();
      } catch {
        return false;
      }
    });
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

/**
 * The environment for programs this app starts. Inside its own AppImage, the app runs with library and data folders
 * that point into the AppImage: another program given those may load the wrong libraries and not open.
 */
export function outsideEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const mount = env.APPDIR;
  if (process.platform !== 'linux' || !mount) return env;
  const clean = { ...env };
  for (const name of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete clean[name];
  for (const name of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
    if (clean[name] === undefined) continue;
    const kept = clean[name]!.split(':').filter((p) => p && p !== mount && !p.startsWith(`${mount}/`));
    if (kept.length) clean[name] = kept.join(':');
    else delete clean[name];
  }
  return clean;
}

/**
 * What an emulator starts with. The X11 side (XWayland on a Wayland desktop) is what lets the app ask its window to
 * close, and Azahar has no OpenGL at all on Wayland. Some AppImages would also ask about updates on top of the game,
 * and an emulator that updates by itself no longer matches the friends' version.
 */
export function emulatorEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (process.platform !== 'linux') return env;
  const x11 = env.DISPLAY ? { QT_QPA_PLATFORM: 'xcb', SDL_VIDEODRIVER: 'x11', SDL_VIDEO_DRIVER: 'x11', GDK_BACKEND: 'x11' } : {};
  return { ...outsideEnv(env), ...x11, DISABLE_AUTO_UPDATES: '1', ...(hasFuse2() ? {} : { APPIMAGE_EXTRACT_AND_RUN: '1' }) };
}

/**
 * Older AppImages (mGBA, melonDS…) need libfuse.so.2, which Ubuntu and others no longer install. Without it they can
 * still unpack themselves to a temporary folder on each start: slower, but they open.
 */
function hasFuse2(): boolean {
  const dirs = ['/usr/lib', '/usr/lib64', '/lib', '/lib64', '/usr/lib/x86_64-linux-gnu', '/lib/x86_64-linux-gnu', '/usr/lib/aarch64-linux-gnu'];
  return dirs.some((d) => fs.existsSync(path.join(d, 'libfuse.so.2')));
}
