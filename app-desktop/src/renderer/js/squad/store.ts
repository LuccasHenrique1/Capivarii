// The window's copy of the squad (main/squad/service.ts sends it) and the way to act on it.
import './strings.js';
import type { SquadView } from '../../../shared/squadView.js';
import { memberOf, type SquadMember, type VersionGroup } from '../../../shared/squad.js';
import { t } from '../i18n.js';
import { toast } from '../toast.js';
import { sfx } from '../sfx.js';

type Listener = (view: SquadView, before: SquadView | null) => void;
let current: SquadView | null = null;
const listeners = new Set<Listener>();
const api = () => (window as any).emufii.squad;

export const getSquad = () => current;

export function onSquad(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(view: SquadView) {
  const before = current;
  current = view;
  for (const l of [...listeners]) l(view, before);
}

export function initSquad() {
  if (!api()) return;
  api().onUpdate(set);
  api().getState().then(set).catch(() => {});
}

export function errorText(code: string): string {
  const key = `sq_err_${code}`;
  const text = t(key);
  return text === key ? t('sq_err_other') : text;
}

/** Sends an action; says what went wrong, if anything did. */
export async function act(action: Record<string, unknown>): Promise<boolean> {
  let res: { ok: boolean; code?: string };
  try {
    res = await api().act(action);
  } catch {
    res = { ok: false, code: 'other' };
  }
  if (!res.ok) {
    sfx.synth('back');
    toast(errorText(res.code || 'other'), 'info', 3500);
  }
  return res.ok;
}

export const isLeader = (v = current) => !!v?.state && v.state.leader === v.me;

export function nameOf(id: string): string {
  return memberOf(current?.state || null, id)?.name || '?';
}

/** "Ana", "Ana e Bia", "Ana, Bia e Caio". */
export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] || '';
  return names.slice(0, -1).join(', ') + t('sq_and') + names[names.length - 1];
}
export const namesOf = (ids: string[]) => listNames(ids.map(nameOf));

export function versionText(g: VersionGroup, all: VersionGroup[]): string {
  const region = g.region ? t(`sq_rg_${g.region}`) : g.code || '?';
  // Two groups of one region differ by the revision or by the code: say that too.
  const twins = all.filter((x) => x !== g && x.region === g.region);
  if (!twins.length) return region;
  if (twins.some((x) => x.revision !== g.revision) && g.revision !== null) return `${region} · ${t('sq_rev', { n: g.revision })}`;
  return g.region && g.code ? `${region} · ${g.code}` : region;
}

export const meMember = (v = current): SquadMember | null => memberOf(v?.state || null, v?.me || '');
