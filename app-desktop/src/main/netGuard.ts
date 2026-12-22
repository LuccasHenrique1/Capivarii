// Main-process network guard.
//
// session.webRequest only sees requests made by Chromium (renderer, net.fetch through a session).
// Node's global fetch, and http/https, go around it. Wrap them so no code path in the main process can
// reach the old Emufii servers, whatever flag it forgets to check.
import http from 'node:http';
import https from 'node:https';
import { net } from 'electron';
import { isBlockedHost } from '../shared/online.js';

function hostOf(input: unknown): string | null {
  try {
    if (typeof input === 'string') return new URL(input).hostname;
    if (input instanceof URL) return input.hostname;
    if (input && typeof input === 'object') {
      const o = input as { url?: string; hostname?: string; host?: string };
      if (typeof o.url === 'string') return new URL(o.url).hostname;
      if (typeof o.hostname === 'string') return o.hostname;
      if (typeof o.host === 'string') return o.host.split(':')[0];
    }
  } catch {
    // Not a URL: let the real call report it.
  }
  return null;
}

function refuse(host: string): Error {
  return new Error(`Blocked request to ${host}: Capivarii never contacts the Emufii servers.`);
}

export function installNetGuard(): void {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: any, init?: any) => {
    const host = hostOf(input);
    if (host && isBlockedHost(host)) throw refuse(host);
    return realFetch(input, init);
  }) as typeof fetch;

  const realNetFetch = net.fetch.bind(net);
  (net as any).fetch = async (input: any, init?: any) => {
    const host = hostOf(input);
    if (host && isBlockedHost(host)) throw refuse(host);
    return realNetFetch(input, init);
  };

  for (const mod of [http, https] as any[]) {
    for (const name of ['request', 'get']) {
      const real = mod[name].bind(mod);
      mod[name] = (...args: any[]) => {
        const host = hostOf(args[0]) ?? hostOf(args[1]);
        if (host && isBlockedHost(host)) throw refuse(host);
        return real(...args);
      };
    }
  }
}
