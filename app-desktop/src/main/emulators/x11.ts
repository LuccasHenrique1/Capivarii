// Asks X11 windows to close, as their X button does. It also covers Wayland desktops for the emulators that run through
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

  message(window: number, type: number, value: number) {
    const b = this.request(25, 0, 44);
    b.writeUInt32LE(window, 4);
    b[12] = 33; // ClientMessage
    b[13] = 32;
    b.writeUInt32LE(window, 16);
    b.writeUInt32LE(type, 20);
    b.writeUInt32LE(value, 24);
    this.socket.write(b);
  }

  end() {
    this.socket.end();
  }
}

/** Asks every window of these processes to close. Returns how many were asked: 0 means there is no X11 window. */
export async function closeX11Windows(pids: number[]): Promise<number> {
  const x = await X11.open();
  if (!x) return 0;
  let asked = 0;
  try {
    const [pidOf, clients, protocols, bye] = [await x.atom('_NET_WM_PID'), await x.atom('_NET_CLIENT_LIST'), await x.atom('WM_PROTOCOLS'), await x.atom('WM_DELETE_WINDOW')];
    const listed = await x.numbers(x.root, clients);
    for (const window of listed.length ? listed : await x.children(x.root)) {
      const [pid] = await x.numbers(window, pidOf);
      if (!pids.includes(pid) || !(await x.numbers(window, protocols)).includes(bye)) continue;
      x.message(window, protocols, bye);
      asked++;
    }
    await x.atom('WM_PROTOCOLS'); // an answer means the messages before it got there
  } catch {
    // the server went away: whatever was asked, was asked
  }
  x.end();
  return asked;
}
