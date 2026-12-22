// Invitations made here and the one being used here. Both files hold links that let someone in, so they are encrypted
// like the owner's credential.
import { safeStorage } from 'electron';
import fs from 'node:fs';
import type { InviteCode } from '../../shared/inviteCode.js';

export class SecretFile<T> {
  constructor(private readonly file: string) {}

  read(): T | null {
    try {
      return JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file)));
    } catch {
      return null;
    }
  }

  write(value: T | null) {
    if (value === null) return fs.rmSync(this.file, { force: true });
    if (!safeStorage.isEncryptionAvailable()) return;
    fs.writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(value)), { mode: 0o600 });
  }
}

export interface SentInvite {
  id: string;
  name: string;
  kind: 'member' | 'guest';
  code: string;
  at: number;
  /** Tailscale's ids of the links inside. */
  links: string[];
}

export interface Joining {
  code: InviteCode;
  /** The link that is open in the browser, or -1. */
  opened: number;
  openedAt: number;
}

export interface JoinFacts {
  connected: boolean;
  /** The network's DNS suffix. Its name would be the owner's e-mail. */
  net: string | null;
  /** First label of the DNS name (or the host name) of machines other people shared with this PC. */
  shared: string[];
}

/** How far the friend is. `accepted` counts links; `done`: this PC can reach whoever invited. */
export function joinProgress(j: Joining, f: JoinFacts): { accepted: number; done: boolean; next: number } {
  if (j.code.kind === 'member') {
    const done = f.connected && !!j.code.net && f.net === j.code.net;
    return { accepted: done ? 1 : 0, done, next: done ? -1 : 0 };
  }
  const have = new Set(f.shared.map((s) => s.toLowerCase()));
  const missing = j.code.links.map((l, i) => (f.connected && have.has(l.device.toLowerCase()) ? -1 : i)).filter((i) => i >= 0);
  return { accepted: j.code.links.length - missing.length, done: !missing.length, next: missing[0] ?? -1 };
}
