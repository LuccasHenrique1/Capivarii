// The code "Convidar amigo novo" makes and the friend's Capivarii reads: Tailscale's own invitation links, plus what
// the app needs to notice by itself that they were accepted. Whoever has the code can use it once.
export interface InviteCode {
  kind: 'member' | 'guest';
  /** Who invites. */
  from: string;
  /** 'member': the network the friend's PC must end up in. */
  net: string;
  /** Links to accept, in order. A guest gets one per machine that can host. */
  links: { url: string; device: string }[];
}

export const CODE_PREFIX = 'CAPI-';
// Only the two invitation pages. The same site also has pages that let someone ELSE's machine into your account
// (/a/...), and the app opens these links by itself.
export const INVITE_LINK = /^https:\/\/login\.tailscale\.com\/(?:admin\/invite|uinv)\/[A-Za-z0-9_-]{1,200}$/;
// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');

const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

export function packInvite(c: InviteCode): string {
  return CODE_PREFIX + toBase64(JSON.stringify({ v: 1, k: c.kind, f: c.from, n: c.net, l: c.links.map((l) => [l.url, l.device]) }));
}

/** Reads a code, also from the middle of a pasted message. Only Tailscale's own links are let through. */
export function readInvite(text: string): InviteCode | null {
  const m = String(text || '').slice(0, 8000).match(/CAPI-([A-Za-z0-9_-]{20,6000})/);
  if (!m) return null;
  try {
    const v = JSON.parse(fromBase64(m[1]));
    if (v?.v !== 1 || (v.k !== 'member' && v.k !== 'guest') || !Array.isArray(v.l)) return null;
    const links = v.l
      .slice(0, 8)
      .map((l: unknown) => (Array.isArray(l) ? { url: String(l[0]), device: clean(l[1], 64) } : { url: '', device: '' }))
      .filter((l: { url: string }) => INVITE_LINK.test(l.url));
    if (!links.length) return null;
    return { kind: v.k === 'guest' ? 'guest' : 'member', from: clean(v.f, 32) || 'Capivarii', net: clean(v.n, 120), links };
  } catch {
    return null;
  }
}
