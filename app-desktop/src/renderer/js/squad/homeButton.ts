// The controller while a game is open. The emulator is in front, so navigation.ts ignores the controller; here only
// the way out is watched: the Home button (16), or − and + held together for a second.
import { getSquad, onSquad } from './store.js';
import { showExit } from './overlay.js';

const HOLD_MS = 1000;
let timer: ReturnType<typeof setInterval> | null = null;
let homeDown = false;
let since = 0;

function poll() {
  const pads = (navigator.getGamepads?.() || []).filter((p) => p?.connected) as Gamepad[];
  const home = pads.some((p) => p.buttons[16]?.pressed);
  const both = pads.some((p) => p.buttons[8]?.pressed && p.buttons[9]?.pressed);
  const now = performance.now();
  if (both) since ||= now;
  else since = 0;
  const held = since > 0 && now - since >= HOLD_MS;
  if ((home && !homeDown) || held) {
    if (held) since = Infinity; // once per hold
    open();
  }
  homeDown = home;
}

function open() {
  if (!getSquad()?.playing) return;
  void (window as any).emufii.squad.home();
  showExit();
}

export function initHomeButton() {
  (window as any).emufii.squad?.onHome(() => showExit());
  onSquad((v) => {
    if (v.playing && !timer) {
      homeDown = true; // a press that opened the game does not close it
      since = 0;
      timer = setInterval(poll, 60);
    } else if (!v.playing && timer) {
      clearInterval(timer);
      timer = null;
    }
  });
}
