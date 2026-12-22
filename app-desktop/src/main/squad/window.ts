// The Capivarii window while a game is on the screen: in front for the exit dialog, out of the way otherwise, and a
// keyboard shortcut for when the controller's Home button does not get through (Windows keeps it for the Game Bar).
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
  const made: GameWindow = {
    front() {
      if (!alive()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      // Over a full-screen emulator, only for as long as it takes to come forward.
      win.setAlwaysOnTop(true, 'screen-saver');
      win.focus();
      win.setAlwaysOnTop(false);
      win.moveTop();
    },
    back() {
      if (alive()) win.minimize();
    },
    hidden: () => !alive() || win.isMinimized() || !win.isVisible() || !win.isFocused(),
    startShortcut() {
      if (globalShortcut.isRegistered(HOME_SHORTCUT)) return;
      globalShortcut.register(HOME_SHORTCUT, () => {
        made.front();
        if (alive()) win.webContents.send('squad:home');
      });
    },
    stopShortcut() {
      globalShortcut.unregister(HOME_SHORTCUT);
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
