// Online play switches for Capivarii.
//
// EMUFII_ONLINE_ENABLED guards everything inherited from Emufii that talked to its coordinator
// (coord.emufii.xyz) and its WireGuard relay. It stays false for good: Capivarii never calls those
// servers. Every etapa-1 gate was renamed to this flag, so none of that code wakes up again.
//
// ONLINE_ENABLED is Capivarii's own online play (etapa 2): friends meet over their Tailscale network,
// each Capivarii serves a tiny presence endpoint on its Tailscale IP, and rooms run on the host's PC.
// There is no Capivarii server anywhere.
//
// This file is imported by the main process, the preload and the renderer, so the three agree.
export const EMUFII_ONLINE_ENABLED = false;
export const ONLINE_ENABLED = true;

/** Shown wherever an action of the old Emufii backend used to be. */
export const ONLINE_DISABLED_MESSAGE = 'Função do servidor do Emufii desativada no Capivarii';

/** Domains of the original Emufii backend. Requests to them are refused even if some code path slips through. */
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

/** Fixed TCP port of the presence endpoint each Capivarii serves on its Tailscale IP. */
export const PRESENCE_PORT = 47860;

/** Default Eden (yuzu) multiplayer room port, UDP. */
export const EDEN_ROOM_PORT = 24872;
