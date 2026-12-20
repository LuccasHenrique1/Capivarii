// Online play switch for Capivarii.
//
// Etapa 1: everything that talked to the Emufii coordinator (coord.emufii.xyz) and its WireGuard relay is
// turned off. Etapa 2 replaces that backend with Tailscale; until then the app is a local launcher and must
// not make a single request to the emufii.xyz / emufii.eu domains.
//
// This file is imported by the main process, the preload and the renderer, so the three agree.
export const ONLINE_ENABLED = false;

/** Shown wherever an online action used to be. */
export const ONLINE_DISABLED_MESSAGE = 'Online chega em breve';

/** Domains of the original Emufii backend. Requests to them are cancelled even if some code path slips through. */
export const BLOCKED_HOST_SUFFIXES = ['emufii.xyz', 'emufii.eu'];

export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return BLOCKED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

export class OnlineDisabledError extends Error {
  constructor() {
    super(ONLINE_DISABLED_MESSAGE);
    this.name = 'OnlineDisabledError';
  }
}
