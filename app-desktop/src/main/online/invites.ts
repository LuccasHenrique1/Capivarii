// Tailscale API credential and invites.
//
// The credential is a personal API access token (tskey-api-...). The Tailscale API only lets user-owned keys
// create user invites, and does not let OAuth-client tokens create device invites, so an OAuth client cannot
// do this job. API tokens expire (1 to 90 days); we read and show the date.
//
// The token is stored encrypted with Electron safeStorage (DPAPI on Windows) in its own file, outside
// config.json (which the renderer can read). It is never returned to the renderer, never logged, and only ever
// sent to api.tailscale.com.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { INVITE_LINK } from '../../shared/inviteCode.js';

const API = 'https://api.tailscale.com/api/v2';

interface StoredCredential {
  v: 1;
  enc: string;
  keyId: string;
  expires: string | null;
  savedAt: number;
}

export class InviteError extends Error {
  constructor(public readonly code: 'no-credential' | 'invalid' | 'rejected' | 'expired' | 'network' | 'api' | 'encryption' | 'no-device', message: string) {
    super(message);
  }
}

export function parseApiToken(raw: string): { token: string; keyId: string } | null {
  const token = (raw || '').trim();
  const m = token.match(/^tskey-api-([A-Za-z0-9]{4,64})-[A-Za-z0-9]{8,128}$/);
  return m ? { token, keyId: m[1] } : null;
}

function safeApiError(status: number, body: string): string {
  let message = '';
  try {
    message = String(JSON.parse(body)?.message || '');
  } catch {
    message = '';
  }
  // Never echo anything that could contain a key.
  message = message.replace(/tskey-[A-Za-z0-9-]+/g, '[key]').slice(0, 160);
  return `HTTP ${status}${message ? `: ${message}` : ''}`;
}

export class CredentialStore {
  constructor(private readonly file: string) {}

  static forUserData(userData: string) {
    return new CredentialStore(path.join(userData, 'tailscale-api-credential.json'));
  }

  encryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private read(): StoredCredential | null {
    try {
      const v = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (v?.v === 1 && typeof v.enc === 'string') return v;
    } catch {
      // none
    }
    return null;
  }

  view(): { saved: boolean; expires: string | null } {
    const c = this.read();
    return { saved: !!c, expires: c?.expires || null };
  }

  private token(): string {
    const c = this.read();
    if (!c) throw new InviteError('no-credential', 'No Tailscale API credential saved');
    try {
      return safeStorage.decryptString(Buffer.from(c.enc, 'base64'));
    } catch {
      throw new InviteError('encryption', 'The saved credential cannot be decrypted on this Windows account');
    }
  }

  clear() {
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      // nothing saved
    }
  }

  /** Check the token against the API, then store it encrypted. */
  async save(raw: string): Promise<{ expires: string | null }> {
    const parsed = parseApiToken(raw);
    if (!parsed) throw new InviteError('invalid', 'This does not look like a Tailscale API access token (tskey-api-...)');
    if (!this.encryptionAvailable()) throw new InviteError('encryption', 'Windows encryption (safeStorage) is not available');
    const res = await apiFetch(parsed.token, 'GET', `/tailnet/-/keys/${encodeURIComponent(parsed.keyId)}`);
    if (res.status === 401 || res.status === 403) throw new InviteError('rejected', 'Tailscale rejected this token');
    if (!res.ok) throw new InviteError('api', safeApiError(res.status, res.body));
    let expires: string | null = null;
    try {
      const j = JSON.parse(res.body);
      if (j?.invalid) throw new InviteError('expired', 'This token is expired or revoked');
      if (typeof j?.expires === 'string' && !Number.isNaN(Date.parse(j.expires))) expires = new Date(j.expires).toISOString();
    } catch (err) {
      if (err instanceof InviteError) throw err;
    }
    const stored: StoredCredential = {
      v: 1,
      enc: safeStorage.encryptString(parsed.token).toString('base64'),
      keyId: parsed.keyId,
      expires,
      savedAt: Date.now(),
    };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(stored), { encoding: 'utf8', mode: 0o600 });
    return { expires };
  }

  /**
   * The network as its owner sees it. `owns` is false when the token belongs to another network than this PC's: then
   * every invitation would lead to the wrong place.
   */
  async team(nodeId: string): Promise<{ owns: boolean; members: number; pending: number; devices: { id: string; name: string }[] }> {
    const token = this.token();
    const [devices, users, invites] = await Promise.all([
      apiFetch(token, 'GET', '/tailnet/-/devices'),
      apiFetch(token, 'GET', '/tailnet/-/users'),
      apiFetch(token, 'GET', '/tailnet/-/user-invites'),
    ]);
    const list = (r: { ok: boolean; status: number; body: string }, key: string | null): any[] => {
      if (r.status === 401) throw new InviteError('expired', 'This token is expired or revoked');
      if (!r.ok) throw new InviteError('api', safeApiError(r.status, r.body));
      try {
        const j = JSON.parse(r.body);
        const v = key ? j?.[key] : j;
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    };
    const all = list(devices, 'devices').filter((d) => !d.isExternal);
    return {
      owns: all.some((d) => d.nodeId === nodeId),
      members: list(users, 'users').filter((u) => u.type !== 'shared' && u.status !== 'suspended').length,
      pending: list(invites, null).length,
      devices: all.filter((d) => /windows/i.test(String(d.os))).map((d) => ({ id: String(d.nodeId), name: String(d.name || d.hostname).split('.')[0] })),
    };
  }

  /** Was a link used? A user invitation disappears from Tailscale's list once accepted. */
  async inviteUsed(kind: 'member' | 'guest', id: string): Promise<boolean> {
    const res = await apiFetch(this.token(), 'GET', `/${kind === 'member' ? 'user' : 'device'}-invites/${encodeURIComponent(id)}`);
    if (res.status === 404) return true;
    if (!res.ok) return false;
    try {
      return JSON.parse(res.body)?.accepted === true;
    } catch {
      return false;
    }
  }

  async revokeInvite(kind: 'member' | 'guest', id: string): Promise<void> {
    const res = await apiFetch(this.token(), 'DELETE', `/${kind === 'member' ? 'user' : 'device'}-invites/${encodeURIComponent(id)}`);
    if (!res.ok && res.status !== 404) throw new InviteError(res.status === 401 ? 'expired' : 'api', safeApiError(res.status, res.body));
  }

  /** A user invite to my tailnet (no e-mail is sent; we return the link). */
  async createUserInvite(): Promise<NewInvite> {
    const res = await apiFetch(this.token(), 'POST', '/tailnet/-/user-invites', [{ role: 'member' }]);
    return inviteUrlFrom(res);
  }

  /** Share one PC (device invite, single use). */
  async createDeviceInvite(nodeId: string): Promise<NewInvite> {
    if (!/^[A-Za-z0-9]{1,64}$/.test(nodeId)) throw new InviteError('no-device', 'This PC is not in a Tailscale network yet');
    const res = await apiFetch(this.token(), 'POST', `/device/${encodeURIComponent(nodeId)}/device-invites`, [
      { multiUse: false, allowExitNode: false },
    ]);
    return inviteUrlFrom(res);
  }
}

export interface NewInvite {
  id: string;
  url: string;
}

function inviteUrlFrom(res: { ok: boolean; status: number; body: string }): NewInvite {
  if (res.status === 401 || res.status === 403) throw new InviteError('rejected', `Tailscale refused the invite (${safeApiError(res.status, res.body)})`);
  if (!res.ok) throw new InviteError('api', safeApiError(res.status, res.body));
  let url = '';
  let id = '';
  try {
    const j = JSON.parse(res.body);
    url = String((Array.isArray(j) ? j[0] : j)?.inviteUrl || '');
    id = String((Array.isArray(j) ? j[0] : j)?.id || '');
  } catch {
    url = '';
  }
  if (!INVITE_LINK.test(url)) throw new InviteError('api', 'Tailscale did not return an invite link');
  return { id, url };
}

async function apiFetch(token: string, method: 'GET' | 'POST' | 'DELETE', route: string, body?: unknown) {
  try {
    const res = await fetch(`${API}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const text = (await res.text()).slice(0, 1024 * 1024);
    return { ok: res.ok, status: res.status, body: text };
  } catch {
    throw new InviteError('network', 'Could not reach api.tailscale.com');
  }
}
