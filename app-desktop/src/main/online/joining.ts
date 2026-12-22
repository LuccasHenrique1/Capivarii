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
  /** Links already opened in the browser. */
  opened: number;
  openedAt: number;
}

export interface JoinFacts {
  connected: boolean;
  tailnet: string | null;
  /** First label of the DNS name (or the host name) of machines other people shared with this PC. */
  shared: string[];
}

/** How far the friend is. `accepted` counts links; `done`: this PC can reach whoever invited. */
export function joinProgress(j: Joining, f: JoinFacts): { accepted: number; done: boolean } {
  if (j.code.kind === 'member') {
    const done = f.connected && !!j.code.net && f.tailnet === j.code.net;
    return { accepted: done ? 1 : 0, done };
  }
  const have = new Set(f.shared.map((s) => s.toLowerCase()));
  const accepted = f.connected ? j.code.links.filter((l) => have.has(l.device.toLowerCase())).length : 0;
  return { accepted, done: accepted === j.code.links.length };
}
