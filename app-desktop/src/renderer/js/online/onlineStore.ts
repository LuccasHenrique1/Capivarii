import type { OnlineView } from '../../../shared/onlineTypes.js';

type Listener = (view: OnlineView) => void;

let current: OnlineView | null = null;
const listeners = new Set<Listener>();

export function onlineApi(): any {
  return (window as any).emufii.online;
}

function set(view: OnlineView) {
  current = view;
  for (const l of [...listeners]) l(view);
}

export function initOnline() {
  const api = onlineApi();
  if (!api) return;
  api.onUpdate(set);
  api.getState().then(set).catch(() => {});
}

export function getOnline(): OnlineView | null {
  return current;
}

export function onOnline(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setOnline(view: OnlineView | null | undefined) {
  if (view && typeof view === 'object' && 'tailscale' in view) set(view);
}

/**
 * Render now and on every update while `host` stays in the document. Unsubscribes itself once the host is
 * gone (screens replace their innerHTML on navigation), and returns a cleanup for callers that know when.
 */
export function mountLive(host: HTMLElement, render: (view: OnlineView | null) => void): () => void {
  let off = () => {};
  const run = (view: OnlineView | null) => {
    if (!host.isConnected && view !== null) {
      off();
      return;
    }
    render(view);
  };
  off = onOnline(run);
  run(current);
  return () => off();
}

export function connected(view: OnlineView | null): boolean {
  return view?.tailscale.stage === 'connected';
}

/** Friends with Capivarii open right now (my own other devices excluded). */
export function capivariiFriendsOnline(view: OnlineView | null): number {
  return (view?.friends || []).filter((f) => f.presence && !f.mine).length;
}
