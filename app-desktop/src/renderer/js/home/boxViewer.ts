// Drives the Emufii 3.0 box viewer (vendor/box/inspect.html) in an iframe, through its postMessage protocol only:
//   commands  open(payload) · set(state) · insert() · close()   (+ 'reveal' from Capivarii's bridge)
//   events    ready · unavailable · state · cue · inserted        (+ 'tap' and 'key' from the bridge)
// The page is loaded once, hidden, when the app starts, so opening a box does not wait for 30 MB of models.

export type BoxEvent =
  | { event: 'cue'; name: string }
  | { event: 'inserted' }
  | { event: 'tap' }
  | { event: 'key'; key: string }
  | { event: 'state'; state: Record<string, unknown> };

export interface BoxPayload {
  console: string;
  title: string;
  reducedMotion: boolean;
  artwork: { front?: string; media?: string };
}

type Listener = (e: BoxEvent) => void;

const SRC = './vendor/box/inspect.html';

class BoxViewer {
  private frame: HTMLIFrameElement | null = null;
  private loaded: Promise<void> | null = null;
  private token: string | null = null;
  private waiters = new Map<string, (r: 'ready' | 'unavailable') => void>();
  private listener: Listener | null = null;
  private seq = 0;

  /** Creates the hidden iframe inside `host` and starts loading the viewer. Safe to call more than once. */
  preload(host: HTMLElement): HTMLIFrameElement {
    if (this.frame) {
      if (this.frame.parentElement !== host) host.appendChild(this.frame);
      return this.frame;
    }
    const frame = document.createElement('iframe');
    frame.className = 'box-frame';
    frame.title = 'box';
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    this.loaded = new Promise((resolve) => frame.addEventListener('load', () => resolve(), { once: true }));
    frame.src = SRC;
    host.appendChild(frame);
    this.frame = frame;
    window.addEventListener('message', this.onMessage);
    return frame;
  }

  get element(): HTMLIFrameElement | null {
    return this.frame;
  }

  on(listener: Listener | null) {
    this.listener = listener;
  }

  private onMessage = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow) return;
    const m = e.data;
    if (!m || m.type !== 'emufii-inspect-event' || typeof m.event !== 'string') return;
    if (m.event === 'ready' || m.event === 'unavailable') {
      // 'unavailable' may also come later (lost WebGL context) with no token of its own.
      const key = typeof m.token === 'string' ? m.token : this.token;
      const done = key ? this.waiters.get(key) : null;
      if (key && done) {
        this.waiters.delete(key);
        done(m.event);
        return;
      }
    }
    if (m.token && m.token !== this.token) return;
    if (!this.listener) return;
    if (m.event === 'cue') this.listener({ event: 'cue', name: String(m.name || '') });
    else if (m.event === 'inserted') this.listener({ event: 'inserted' });
    else if (m.event === 'tap') this.listener({ event: 'tap' });
    else if (m.event === 'key' && typeof m.key === 'string') this.listener({ event: 'key', key: m.key.slice(0, 16) });
    else if (m.event === 'state' && m.state && typeof m.state === 'object') this.listener({ event: 'state', state: m.state });
  };

  private send(command: string, payload?: unknown) {
    if (!this.frame?.contentWindow || !this.token) return;
    // The viewer is a file:// page: its origin is opaque, so '*' is the only target that reaches it.
    // Nothing secret travels here (a title and cover images); the viewer checks the message comes from its parent.
    this.frame.contentWindow.postMessage({ type: 'emufii-inspect', token: this.token, command, payload }, '*');
  }

  /** Opens a box. Resolves 'ready' when the case is on screen (still hidden until reveal), else 'unavailable'. */
  async open(payload: BoxPayload, timeoutMs = 12000): Promise<'ready' | 'unavailable'> {
    if (!this.frame || !this.loaded) return 'unavailable';
    await this.loaded;
    const token = `cap-${Date.now().toString(36)}-${++this.seq}`;
    this.token = token;
    const result = new Promise<'ready' | 'unavailable'>((resolve) => {
      this.waiters.set(token, resolve);
      setTimeout(() => {
        if (this.waiters.delete(token)) resolve('unavailable');
      }, timeoutMs);
    });
    this.send('open', { ...payload, host: 'capivarii' });
    return result;
  }

  reveal(shown: boolean, ms = 0) {
    this.send('reveal', { shown, ms });
  }

  set(state: { open?: boolean; extracted?: boolean; autoRotate?: boolean }) {
    this.send('set', state);
  }

  insert() {
    this.send('insert');
  }

  close() {
    this.send('close');
    this.reveal(false);
    this.token = null;
  }
}

export const boxViewer = new BoxViewer();
