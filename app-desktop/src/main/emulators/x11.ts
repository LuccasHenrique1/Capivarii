// What the app needs from X11: asking windows to close, as their X button does; pressing keys in the emulator, and only
// there; and hearing one shortcut while a game is in front. It also covers Wayland desktops for the emulators that run through
// XWayland. A few requests of the X protocol are enough, so no extra program (xdotool, wmctrl) has to be installed.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const pad = (n: number) => (4 - (n % 4)) % 4;

/** The cookie the X server expects, from the Xauthority file. Some servers (Hyprland's XWayland) want none. */
export function xauthCookie(data: Buffer, display: string): Buffer | null {
  let at = 2;
  const next = () => {
    const size = data.readUInt16BE(at);
    const value = data.subarray(at + 2, at + 2 + size);
    at += 2 + size;
    return value;
  };
  try {
    while (at < data.length) {
      next(); // address
      const number = next().toString('latin1');
      const name = next().toString('latin1');
      const cookie = next();
      if (name === 'MIT-MAGIC-COOKIE-1' && (!number || number === display)) return cookie;
      at += 2; // family of the next entry
    }
  } catch {
    // cut short
  }
  return null;
}

class X11 {
  private buffer = Buffer.alloc(0);
  private wake: (() => void) | null = null;
  private closed = false;
  root = 0;
  private keycodes: [number, number] = [8, 255];

  private constructor(private readonly socket: net.Socket) {
    socket.on('data', (d: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, d]);
      this.wake?.();
    });
    const end = () => {
      this.closed = true;
      this.wake?.();
    };
    socket.on('error', end);
    socket.on('close', end);
    socket.setTimeout(3000, () => socket.destroy());
  }

  static async open(env = process.env): Promise<X11 | null> {
    const display = env.DISPLAY?.match(/^(?:unix)?:(\d+)(?:\.\d+)?$/)?.[1];
    if (!display) return null;
    let cookie: Buffer | null = null;
    try {
      cookie = xauthCookie(fs.readFileSync(env.XAUTHORITY || path.join(os.homedir(), '.Xauthority')), display);
    } catch {
      // no file: the server may not ask for one
    }
    const x = new X11(net.connect(`/tmp/.X11-unix/X${display}`));
    try {
      const name = Buffer.from(cookie ? 'MIT-MAGIC-COOKIE-1' : '', 'latin1');
      const key = cookie || Buffer.alloc(0);
      const hello = Buffer.alloc(12);
      hello.write('l', 0, 'latin1');
      hello.writeUInt16LE(11, 2);
      hello.writeUInt16LE(name.length, 6);
      hello.writeUInt16LE(key.length, 8);
      x.socket.write(Buffer.concat([hello, name, Buffer.alloc(pad(name.length)), key, Buffer.alloc(pad(key.length))]));
      const head = await x.take(8);
      const body = await x.take(head.readUInt16LE(6) * 4);
      if (head[0] !== 1) throw new Error('refused');
      const vendor = body.readUInt16LE(16);
      x.keycodes = [body[26], body[27]];
      x.root = body.readUInt32LE(32 + vendor + pad(vendor) + body[21] * 8);
      return x;
    } catch {
      x.end();
      return null;
    }
  }

  private async take(size: number): Promise<Buffer> {
    while (this.buffer.length < size) {
      if (this.closed) throw new Error('X11: closed');
      await new Promise<void>((r) => (this.wake = r));
    }
    const out = this.buffer.subarray(0, size);
    this.buffer = this.buffer.subarray(size);
    return out;
  }

  /** One request at a time. null: the server answered with an error (a window that just closed). */
  private async ask(request: Buffer): Promise<Buffer | null> {
    this.socket.write(request);
    for (;;) {
      const head = await this.take(32);
      if (head[0] === 0) return null;
      if (head[0] === 1) return Buffer.concat([head, await this.take(head.readUInt32LE(4) * 4)]);
    }
  }

  private request(op: number, detail: number, size: number): Buffer {
    const b = Buffer.alloc(size);
    b[0] = op;
    b[1] = detail;
    b.writeUInt16LE(size / 4, 2);
    return b;
  }

  async atom(name: string): Promise<number> {
    const b = this.request(16, 0, 8 + name.length + pad(name.length));
    b.writeUInt16LE(name.length, 4);
    b.write(name, 8, 'latin1');
    return (await this.ask(b))?.readUInt32LE(8) || 0;
  }

  /** A property made of 32-bit numbers: window ids, atoms, a process id. */
  async numbers(window: number, property: number): Promise<number[]> {
    const b = this.request(20, 0, 24);
    b.writeUInt32LE(window, 4);
    b.writeUInt32LE(property, 8);
    b.writeUInt32LE(4096, 20);
    const reply = await this.ask(b);
    if (!reply || reply[1] !== 32) return [];
    return Array.from({ length: reply.readUInt32LE(16) }, (_, i) => reply.readUInt32LE(32 + i * 4));
  }

  async children(window: number): Promise<number[]> {
    const b = this.request(15, 0, 8);
    b.writeUInt32LE(window, 4);
    const reply = await this.ask(b);
    return reply ? Array.from({ length: reply.readUInt16LE(16) }, (_, i) => reply.readUInt32LE(32 + i * 4)) : [];
  }

  /** A message about `window`: to itself, or to the window manager through the root window. */
  message(window: number, type: number, values: number[], to = window) {
    const b = this.request(25, 0, 44);
    b.writeUInt32LE(to, 4);
    if (to !== window) b.writeUInt32LE(0x180000, 8); // SubstructureNotify and SubstructureRedirect
    b[12] = 33; // ClientMessage
    b[13] = 32;
    b.writeUInt32LE(window, 16);
    b.writeUInt32LE(type, 20);
    values.forEach((v, k) => b.writeUInt32LE(v, 24 + k * 4));
    this.socket.write(b);
  }

  async focused(): Promise<number> {
    return (await this.ask(this.request(43, 0, 4)))?.readUInt32LE(8) || 0;
  }

  focus(window: number) {
    const b = this.request(42, 2, 12);
    b.writeUInt32LE(window, 4);
    this.socket.write(b);
  }

  /** Is `window` one of `among`, or inside one of them? */
  async inside(window: number, among: number[]): Promise<boolean> {
    for (let depth = 0; window > 1 && window !== this.root && depth < 12; depth++) {
      if (among.includes(window)) return true;
      const b = this.request(15, 0, 8);
      b.writeUInt32LE(window, 4);
      window = (await this.ask(b))?.readUInt32LE(12) || 0;
    }
    return false;
  }

  /** The key that types each symbol on this keyboard. Throws when one is missing. */
  async keys(symbols: number[]): Promise<number[]> {
    const [first, last] = this.keycodes;
    const b = this.request(101, 0, 8);
    b[4] = first;
    b[5] = last - first + 1;
    const reply = await this.ask(b);
    if (!reply) throw new Error('X11: no keyboard');
    const per = reply[1];
    return symbols.map((symbol) => {
      for (let k = 0; k <= last - first; k++) for (let c = 0; c < per; c++) if (reply.readUInt32LE(32 + (k * per + c) * 4) === symbol) return first + k;
      throw new Error('X11: key not on this keyboard');
    });
  }

  /** The number requests of this extension start with, or 0. */
  private async extension(name: string): Promise<number> {
    const b = this.request(98, 0, 8 + name.length + pad(name.length));
    b.writeUInt16LE(name.length, 4);
    b.write(name, 8, 'latin1');
    const reply = await this.ask(b);
    return reply?.[8] ? reply[9] : 0;
  }

  /** The modifiers programs see as held now. */
  async modifiers(): Promise<number> {
    const b = this.request(38, 0, 8);
    b.writeUInt32LE(this.root, 4);
    return (await this.ask(b))?.readUInt16LE(24) || 0;
  }

  /** Says these modifiers are held, or no longer. */
  async hold(modifiers: number, held: boolean): Promise<void> {
    const xkb = await this.extension('XKEYBOARD');
    if (!xkb) return;
    const use = this.request(xkb, 0, 8);
    use.writeUInt16LE(1, 4);
    await this.ask(use);
    const b = this.request(xkb, 5, 16);
    b.writeUInt16LE(0x100, 4); // the main keyboard
    b[6] = modifiers;
    b[7] = held ? modifiers : 0;
    this.socket.write(b);
  }

  /** A function that presses (or lets go of) a key wherever the focus is. */
  async keyboard(): Promise<(key: number, down: boolean) => void> {
    const xtest = await this.extension('XTEST');
    if (!xtest) throw new Error('X11: no XTEST');
    return (key, down) => {
      const b = this.request(xtest, 2, 36);
      b[4] = down ? 2 : 3;
      b[5] = key;
      this.socket.write(b);
    };
  }

  /** Hears this key with these modifiers, whatever X11 window is in front. Caps Lock and Num Lock do not matter. */
  async listen(key: number, modifiers: number, heard: () => void): Promise<void> {
    for (const locks of [0, 2, 16, 18]) {
      const b = this.request(33, 1, 16);
      b.writeUInt32LE(this.root, 4);
      b.writeUInt16LE(modifiers | locks, 8);
      b[10] = key;
      b[11] = 1;
      b[12] = 1;
      this.socket.write(b);
    }
    this.socket.setTimeout(0);
    for (;;) {
      const event = await this.take(32);
      if (event[0] === 1) await this.take(event.readUInt32LE(4) * 4);
      else if ((event[0] & 0x7f) === 2 && event[1] === key) heard();
    }
  }

  end() {
    this.socket.end();
  }
}

/** The windows of these processes, the front one last. */
async function windowsOf(x: X11, pids: number[]): Promise<number[]> {
  const pidOf = await x.atom('_NET_WM_PID');
  let all: number[] = [];
  for (const list of ['_NET_CLIENT_LIST_STACKING', '_NET_CLIENT_LIST']) if (!all.length) all = await x.numbers(x.root, await x.atom(list));
  if (!all.length) all = await x.children(x.root);
  const own: number[] = [];
  for (const window of all) if (pids.includes((await x.numbers(window, pidOf))[0])) own.push(window);
  return own;
}

/** Asks every window of these processes to close. Returns how many were asked: 0 means there is no X11 window. */
export async function closeX11Windows(pids: number[]): Promise<number> {
  const x = await X11.open();
  if (!x) return 0;
  let asked = 0;
  try {
    const [protocols, bye] = [await x.atom('WM_PROTOCOLS'), await x.atom('WM_DELETE_WINDOW')];
    for (const window of await windowsOf(x, pids)) {
      if (!(await x.numbers(window, protocols)).includes(bye)) continue;
      x.message(window, protocols, [bye]);
      asked++;
    }
    await x.atom('WM_PROTOCOLS'); // an answer means the messages before it got there
  } catch {
    // the server went away: whatever was asked, was asked
  }
  x.end();
  return asked;
}

const SYMBOL: Record<string, number> = { Shift: 0xffe1, Ctrl: 0xffe3, F8: 0xffc5, C: 0x63, Home: 0xff50 };
/** Bits of the modifier state. */
const MODIFIER: Record<string, number> = { Shift: 1, Ctrl: 4 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Brings the program's window to the front and presses the keys there. If another window keeps the focus, nothing is pressed. */
export async function pressX11(pids: number[], keys: string[]): Promise<'ok' | 'no-window' | 'no-focus' | 'error'> {
  const x = await X11.open();
  if (!x) return 'error';
  try {
    const windows = await windowsOf(x, pids);
    if (!windows.length) return 'no-window';
    const front = windows[windows.length - 1];
    const codes = await x.keys(keys.map((k) => SYMBOL[k]));
    const press = await x.keyboard();
    const active = await x.atom('_NET_ACTIVE_WINDOW');
    const there = async () => x.inside(await x.focused(), windows);
    for (let i = 0; i < 10 && !(await there()); i++) {
      if (i < 4) x.message(front, active, [2], x.root);
      else x.focus(front);
      await wait(120);
    }
    await wait(200);
    if (!(await there())) return 'no-focus';
    const mods = keys.reduce((m, k) => m | (MODIFIER[k] || 0), 0);
    let held = 0;
    try {
      for (const [i, c] of codes.entries()) {
        // XWayland takes Shift and Ctrl from the compositor: pressed from here, they do not reach the programs as held.
        if (!MODIFIER[keys[i]] && ((await x.modifiers()) & mods) !== mods) {
          held = mods;
          await x.hold(mods, true);
        }
        press(c, true);
        await wait(40);
      }
      await wait(120);
    } finally {
      for (const c of [...codes].reverse()) press(c, false);
      if (held) await x.hold(held, false);
    }
    await x.focused(); // everything before this got there
    return 'ok';
  } catch {
    return 'error';
  } finally {
    x.end();
  }
}

/** The windows of these processes that fill the screen now. */
export async function fullScreenX11(pids: number[]): Promise<number[]> {
  const x = await X11.open();
  if (!x) return [];
  const full: number[] = [];
  try {
    const [state, fills] = [await x.atom('_NET_WM_STATE'), await x.atom('_NET_WM_STATE_FULLSCREEN')];
    for (const window of await windowsOf(x, pids)) if ((await x.numbers(window, state)).includes(fills)) full.push(window);
  } catch {
    // the server went away
  }
  x.end();
  return full;
}

/** Brings these windows forward and makes them fill the screen again. */
export async function refillX11(windows: number[]): Promise<void> {
  const x = windows.length ? await X11.open() : null;
  if (!x) return;
  try {
    const [state, fills, active] = [await x.atom('_NET_WM_STATE'), await x.atom('_NET_WM_STATE_FULLSCREEN'), await x.atom('_NET_ACTIVE_WINDOW')];
    for (const window of windows) {
      x.message(window, active, [2], x.root);
      x.message(window, state, [1, fills, 0, 2], x.root);
    }
    await x.focused();
  } catch {
    // the server went away
  }
  x.end();
}

/** Ctrl+Shift+Home while an X11 window (the emulators) is in front, also on Wayland. Returns how to stop. */
export function hearHomeShortcut(heard: () => void): () => void {
  let stopped = false;
  let x: X11 | null = null;
  void X11.open().then(async (made) => {
    if (!made) return;
    x = made;
    try {
      const [home] = await made.keys([SYMBOL.Home]);
      if (!stopped) await made.listen(home, 1 | 4, () => !stopped && heard());
    } catch {
      // stopped, or the server went away
    }
    made.end();
  });
  return () => {
    stopped = true;
    x?.end();
  };
}
