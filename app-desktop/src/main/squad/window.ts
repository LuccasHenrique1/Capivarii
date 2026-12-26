// The Capivarii window while a game is on the screen: in front for the exit dialog, out of the way otherwise, and a
// keyboard shortcut for when the controller's Home button does not get through (Windows keeps it for the Game Bar).
import { linuxProcessTree } from '../emulators/linuxPaths.js';
import { EmulatorManager } from '../emulators/manager.js';
import { fullScreenX11, hearHomeShortcut, refillX11 } from '../emulators/x11.js';
import { globalShortcut, Notification, type BrowserWindow } from 'electron';

export const HOME_SHORTCUT = 'CommandOrControl+Shift+Home';

export interface GameWindow {
  front(): void;
  back(): void;
  hidden(): boolean;
  startShortcut(): void;
  stopShortcut(): void;
}

const windows = new WeakMap<BrowserWindow, GameWindow>();

export function gameWindow(win: BrowserWindow): GameWindow {
  const known = windows.get(win);
  if (known) return known;
  const alive = () => !win.isDestroyed();
  let stopHearing: (() => void) | null = null;
  // On Wayland a program cannot take the front, but a window that has just appeared gets it, over a full-screen game
  // too. Minimizing is out: many desktops ignore it, and Electron crashes when a minimized window is shown again.
  const linux = process.platform === 'linux';
  let away = false;
  let filled: number[] = [];
  const appear = async () => {
    const pid = EmulatorManager.active?.pid;
    const full = pid ? await fullScreenX11(linuxProcessTree(pid)) : [];
    if (full.length) filled = full; // it leaves full screen when this window comes: back() returns it
    if (!alive() || (win.isVisible() && win.isFocused())) return;
    away = false;
    if (win.isMinimized()) win.restore();
    win.hide();
    win.show();
    win.focus();
  };
  const made: GameWindow = {
    front() {
      if (!alive()) return;
      if (linux) return void appear();
      if (win.isMinimized()) win.restore();
      win.show();
      // Over a full-screen emulator, only for as long as it takes to come forward.
      win.setAlwaysOnTop(true, 'screen-saver');
      win.focus();
      win.setAlwaysOnTop(false);
      win.moveTop();
    },
    back() {
      if (!alive()) return;
      if (!linux) return win.minimize();
      if (!EmulatorManager.active) return;
      away = true;
      win.hide();
      void refillX11(filled);
    },
    hidden: () => !alive() || win.isMinimized() || !win.isVisible() || !win.isFocused(),
    startShortcut() {
      const home = () => {
        made.front();
        if (alive()) win.webContents.send('squad:home');
      };
      if (globalShortcut.isRegistered(HOME_SHORTCUT) || stopHearing) return;
      // Wayland gives no program a shortcut of its own, but the emulators run on the X11 side, where it can be heard.
      if (!globalShortcut.register(HOME_SHORTCUT, home) && process.platform === 'linux') stopHearing = hearHomeShortcut(home);
    },
    stopShortcut() {
      globalShortcut.unregister(HOME_SHORTCUT);
      stopHearing?.();
      stopHearing = null;
      filled = [];
      // The game is over, by whatever means: never stay hidden.
      if (away) made.front();
    },
  };
  windows.set(win, made);
  return made;
}

export function notifyInvite(win: BrowserWindow, body: string) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'Capivarii', body, silent: true });
  n.on('click', () => gameWindow(win).front());
  n.show();
  setTimeout(() => n.close(), 2 * 60 * 1000).unref?.();
}
