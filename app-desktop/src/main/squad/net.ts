// The squad's connections. Every app opens one stream to each Capivarii it can reach and keeps it open; messages for
// that app come down it. Nothing here ever connects to a guest: guests are only known by the streams they open.
import http from 'node:http';
import { RateLimiter, type CallerIdentity } from '../online/guard.js';
import { PRESENCE_PORT } from '../../shared/online.js';
import { SQUAD_PROTO } from '../../shared/squad.js';
import { COMMAND_MAX_BYTES, COMMAND_PATH, isId, LINE_MAX_BYTES, parseDown, parseUp, STREAM_PATH, type Down, type Up } from './wire.js';
import type { Reply } from './engine.js';

/** Someone this app may connect to. */
export interface SquadPeer {
  id: string;
  ip: string;
  nodeId: string;
}

export interface SquadNetDeps {
  me: () => string;
  onStream: (id: string) => void;
  onUp: (id: string, msg: Up, who: CallerIdentity, ip: string) => Reply;
  onDown: (id: string, msg: Down) => void;
  /** Source address for outgoing connections (two apps on one PC, dev only). */
  localAddress?: () => string | undefined;
}

const PING_MS = 4000;
const SILENCE_MS = 13_000;

interface Outgoing {
  peer: SquadPeer;
  req: http.ClientRequest;
  open: boolean;
  last: number;
}

export class SquadNet {
  private incoming = new Map<string, http.ServerResponse>();
  private outgoing = new Map<string, Outgoing>();
  private retryAt = new Map<string, number>();
  /** Squad id → Tailscale node. The first node to use an id keeps it: nobody can speak as someone else. */
  private owners = new Map<string, string>();
  private limiter = new RateLimiter(600);
  private timer: NodeJS.Timeout;

  constructor(private readonly deps: SquadNetDeps) {
    this.timer = setInterval(() => this.beat(), PING_MS);
    this.timer.unref?.();
  }

  private bind(id: string, nodeId: string): boolean {
    const owner = this.owners.get(id);
    if (owner) return owner === nodeId;
    if (id === this.deps.me()) return false;
    if (this.owners.size > 2000) this.owners.clear();
    this.owners.set(id, nodeId);
    return true;
  }

  // ------------------------------------------------------------------ server side

  /** Requests under /capivarii/v2/. The caller was already checked against Tailscale. */
  handle(req: http.IncomingMessage, res: http.ServerResponse, who: CallerIdentity, ip: string): boolean {
    if (req.url !== STREAM_PATH && req.url !== COMMAND_PATH) return false;
    const refuse = (status: number) => {
      req.resume();
      res.writeHead(status, { Connection: 'close' }).end();
      return true;
    };
    // A page in someone's browser must never be able to talk to this.
    if (req.headers.origin || req.headers['sec-fetch-site']) return refuse(403);
    if (!this.limiter.allow(who.nodeId || ip)) return refuse(429);
    const id = req.headers['x-capivarii-id'];
    if (!isId(id) || !this.bind(id, who.nodeId || ip)) return refuse(403);

    if (req.url === STREAM_PATH) {
      if (req.method !== 'GET') return refuse(405);
      this.incoming.get(id)?.end();
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' });
      this.incoming.set(id, res);
      const gone = () => {
        if (this.incoming.get(id) === res) this.incoming.delete(id);
      };
      res.on('close', gone);
      res.on('error', gone);
      this.write(res, { t: 'ping' });
      this.deps.onStream(id);
      return true;
    }

    if (req.method !== 'POST' || !/^application\/json\b/.test(req.headers['content-type'] || '')) return refuse(405);
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > COMMAND_MAX_BYTES) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      let reply: Reply = { ok: false, code: 'bad-request' };
      try {
        const msg = parseUp(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        if (msg) reply = this.deps.onUp(id, msg, who, ip);
      } catch {
        // not JSON
      }
      const text = JSON.stringify(reply);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), Connection: 'close' }).end(text);
    });
    req.on('error', () => res.destroy());
    return true;
  }

  private write(res: http.ServerResponse, msg: Down) {
    // Someone who stopped reading does not get to fill this PC's memory.
    if (res.writableLength > 4 * LINE_MAX_BYTES) res.destroy();
    else res.write(`${JSON.stringify({ v: SQUAD_PROTO, ...msg })}\n`);
  }

  push(id: string, msg: Down): boolean {
    const res = this.incoming.get(id);
    if (!res || res.destroyed || res.writableEnded) return false;
    this.write(res, msg);
    return true;
  }

  // ------------------------------------------------------------------ client side

  /** Keep a stream open to exactly these people. */
  sync(peers: SquadPeer[]) {
    const want = new Map(peers.map((p) => [p.id, p]));
    for (const [id, out] of this.outgoing) if (want.get(id)?.ip !== out.peer.ip) this.drop(id);
    for (const p of peers) {
      this.bind(p.id, p.nodeId);
      if (!this.outgoing.has(p.id) && Date.now() >= (this.retryAt.get(p.id) || 0)) this.open(p);
    }
  }

  private headers(): Record<string, string> {
    return { 'X-Capivarii-Id': this.deps.me() };
  }

  private open(peer: SquadPeer) {
    const req = http.get({ host: peer.ip, port: PRESENCE_PORT, path: STREAM_PATH, headers: this.headers(), agent: false, localAddress: this.deps.localAddress?.() });
    const out: Outgoing = { peer, req, open: false, last: Date.now() };
    this.outgoing.set(peer.id, out);
    const fail = () => {
      if (this.outgoing.get(peer.id) !== out) return;
      this.outgoing.delete(peer.id);
      this.retryAt.set(peer.id, Date.now() + 2000);
    };
    req.on('error', fail);
    req.on('response', (res) => {
      if (res.statusCode !== 200) {
        req.destroy();
        return fail();
      }
      out.open = true;
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (text: string) => {
        out.last = Date.now();
        buffer += text;
        if (buffer.length > LINE_MAX_BYTES) return void req.destroy();
        const lines = buffer.split('\n');
        buffer = lines.pop()!;
        for (const line of lines) {
          try {
            const msg = parseDown(JSON.parse(line));
            if (msg) this.deps.onDown(peer.id, msg);
          } catch (err) {
            console.warn('squad: dropped a message', String(err).slice(0, 120));
          }
        }
      });
      res.on('close', fail);
      res.on('error', fail);
    });
  }

  private drop(id: string) {
    const out = this.outgoing.get(id);
    this.outgoing.delete(id);
    out?.req.destroy();
  }

  private beat() {
    for (const res of this.incoming.values()) this.write(res, { t: 'ping' });
    for (const [id, out] of this.outgoing) if (Date.now() - out.last > SILENCE_MS) this.drop(id);
  }

  /** People this app has a working stream to. */
  reach(): string[] {
    return [...this.outgoing].filter(([, o]) => o.open).map(([id]) => id);
  }

  ipOf(id: string): string | null {
    return this.outgoing.get(id)?.peer.ip || null;
  }

  post(id: string, msg: Up): Promise<Reply> {
    const ip = this.ipOf(id);
    if (!ip) return Promise.resolve({ ok: false, code: 'unreachable' });
    return new Promise((resolve) => {
      const body = JSON.stringify({ v: SQUAD_PROTO, ...msg });
      const fail = () => resolve({ ok: false, code: 'unreachable' });
      const req = http.request(
        {
          host: ip, port: PRESENCE_PORT, path: COMMAND_PATH, method: 'POST', agent: false, timeout: 5000, localAddress: this.deps.localAddress?.(),
          headers: { ...this.headers(), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (c: string) => {
            if (text.length < 4096) text += c;
          });
          res.on('end', () => {
            try {
              const r = JSON.parse(text);
              resolve(r.ok === true ? { ok: true } : { ok: false, code: /^[a-z-]{1,30}$/.test(r.code) ? r.code : 'refused' });
            } catch {
              resolve({ ok: false, code: 'refused' });
            }
          });
          res.on('error', fail);
        }
      );
      req.on('timeout', () => req.destroy());
      req.on('error', fail);
      req.end(body);
    });
  }

  /** Another network or no network: every connection is over. */
  reset() {
    for (const id of [...this.outgoing.keys()]) this.drop(id);
    for (const res of this.incoming.values()) res.destroy();
    this.incoming.clear();
    this.owners.clear();
    this.retryAt.clear();
  }

  close() {
    clearInterval(this.timer);
    this.reset();
  }
}
