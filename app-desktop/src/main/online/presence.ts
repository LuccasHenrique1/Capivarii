// Presence over Tailscale, with no server of ours anywhere.
//
// Each Capivarii listens on <its Tailscale IP>:47860 (and nowhere else) and answers one read-only request:
// GET /capivarii/v1/presence, plus the squad's requests (squad/net.ts). The caller must come from a Tailscale
// address that my own tailscaled can name (tailscale whois). A request also tells who asked, which is how a shared
// PC, which cannot open connections to its guests, finds them.
import http from 'node:http';
import {
  PRESENCE_MAX_BYTES,
  PRESENCE_PATH,
  type PresenceDoc,
} from '../../shared/onlineTypes.js';
import { PRESENCE_PORT } from '../../shared/online.js';
import { cleanText, evaluateCaller, isRoomId, parsePresence, RateLimiter, type CallerIdentity } from './guard.js';

export interface Visitor {
  ip: string;
  who: CallerIdentity;
  /** Capivarii profile name the caller sent (X-Capivarii-Name), sanitized. */
  name: string;
  /** Room id the caller says it is in (X-Capivarii-Room), when it matches my room. */
  roomId: string | null;
  lastSeen: number;
  /** A guest sends its presence, because nobody can ask for it. */
  presence?: PresenceDoc | null;
}

export interface PresenceServerDeps {
  whois: (ip: string) => Promise<CallerIdentity | null>;
  presence: () => PresenceDoc;
  currentRoomId: () => string | null;
  onVisitor: (v: Visitor) => void;
  log?: (line: string) => void;
  /** Squad requests (/capivarii/v2/…). Returns false when the request is not one. */
  squad?: (req: http.IncomingMessage, res: http.ServerResponse, who: CallerIdentity, ip: string) => boolean;
  /** Dev builds only: which source addresses count as "the network". */
  allowed?: (ip: string) => boolean;
}

export class PresenceServer {
  private server: http.Server | null = null;
  private boundIp: string | null = null;
  private limiter = new RateLimiter(60);
  error: string | null = null;

  constructor(private readonly deps: PresenceServerDeps) {}

  get address(): string | null {
    return this.server && this.boundIp ? `${this.boundIp}:${PRESENCE_PORT}` : null;
  }

  get listening(): boolean {
    return !!this.server?.listening;
  }

  /** Listen on exactly this Tailscale IP. Rebinds if the IP changed; closes when ip is null. */
  async bind(ip: string | null, port = PRESENCE_PORT): Promise<void> {
    if (ip === this.boundIp && (this.server?.listening || !ip)) return;
    await this.close();
    if (!ip) return;
    const server = http.createServer({ maxHeaderSize: 4096 }, (req, res) => this.handle(req, res));
    server.headersTimeout = 5000;
    server.requestTimeout = 5000;
    server.keepAliveTimeout = 2000;
    server.maxConnections = 64;
    await new Promise<void>((resolve) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        this.error = err.code === 'EADDRINUSE' ? `port ${port} is already in use` : err.code === 'EADDRNOTAVAIL' ? 'Tailscale address not available yet' : err.message;
        this.server = null;
        this.boundIp = null;
        resolve();
      });
      server.listen({ host: ip, port, exclusive: true }, () => {
        this.server = server;
        this.boundIp = ip;
        this.error = null;
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    const s = this.server;
    this.server = null;
    this.boundIp = null;
    if (s) {
      const done = new Promise<void>((r) => s.close(() => r()));
      s.closeAllConnections(); // squad streams never end by themselves
      await done;
    }
  }

  /** Exposed for tests: the whole request path, guard included. */
  async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const reply = (status: number, body?: object) => {
      const text = body ? JSON.stringify(body) : '';
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        Connection: 'close',
        'Content-Length': Buffer.byteLength(text),
      });
      res.end(text);
    };
    try {
      const verdict = await evaluateCaller(req.socket.remoteAddress, this.deps.whois, this.deps.allowed);
      if (!verdict.ok) {
        this.deps.log?.(`presence: refused ${verdict.reason}`);
        req.resume();
        return reply(verdict.status, { error: 'forbidden' });
      }
      if (this.deps.squad?.(req, res, verdict.who, verdict.ip)) return;
      if (!this.limiter.allow(verdict.ip)) return reply(429, { error: 'slow down' });
      if (req.method !== 'GET') return reply(405, { error: 'method not allowed' });
      if (req.url !== PRESENCE_PATH) return reply(404, { error: 'not found' });
      const length = Number(req.headers['content-length'] || 0);
      if (length > 0 || req.headers['transfer-encoding']) return reply(400, { error: 'no body allowed' });

      const roomHeader = req.headers['x-capivarii-room'];
      const claimedRoom = typeof roomHeader === 'string' && isRoomId(roomHeader) ? roomHeader : null;
      const myRoom = this.deps.currentRoomId();
      this.deps.onVisitor({
        ip: verdict.ip,
        who: verdict.who,
        name: cleanText(decodeHeader(req.headers['x-capivarii-name']), 32) || verdict.who.displayName || verdict.who.device,
        roomId: claimedRoom && claimedRoom === myRoom ? claimedRoom : null,
        lastSeen: Date.now(),
      });
      reply(200, this.deps.presence());
    } catch {
      reply(500, { error: 'internal' });
    }
  }
}

function decodeHeader(v: string | string[] | undefined): string {
  if (typeof v !== 'string' || v.length > 200) return '';
  try {
    return decodeURIComponent(v);
  } catch {
    return '';
  }
}

/** Ask one peer for its presence. Resolves null when it has no Capivarii (or anything goes wrong). */
export function fetchPresence(
  ip: string,
  headers: Record<string, string>,
  timeoutMs = 2500,
  port = PRESENCE_PORT,
  localAddress?: string
): Promise<{ doc: PresenceDoc | null; reachable: boolean }> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (doc: PresenceDoc | null, reachable: boolean) => {
      if (settled) return;
      settled = true;
      resolve({ doc, reachable });
    };
    const req = http.get(
      { host: ip, port, path: PRESENCE_PATH, headers: { Accept: 'application/json', ...headers }, timeout: timeoutMs, agent: false, localAddress },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return done(null, true);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > PRESENCE_MAX_BYTES) {
            req.destroy();
            return done(null, true);
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            done(parsePresence(JSON.parse(Buffer.concat(chunks).toString('utf8'))), true);
          } catch {
            done(null, true);
          }
        });
        res.on('error', () => done(null, true));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      done(null, false);
    });
    req.on('error', () => done(null, false));
  });
}
