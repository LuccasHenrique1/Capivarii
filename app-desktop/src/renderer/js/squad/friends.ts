// What a friend is doing and what can be asked of them: the same in "Chamar para o squad" and on the Friends screen.
import type { FriendView } from '../../../shared/onlineTypes.js';
import { capabilityOf } from '../../../shared/players.js';
import type { SquadView } from '../../../shared/squadView.js';
import { memberOf, SQUAD_PROTO } from '../../../shared/squad.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { act } from './store.js';

export type FriendAction = 'call' | 'called' | 'in' | 'ask' | 'asked' | 'old';

export interface FriendState {
  action: FriendAction;
  /** One line: in the squad, on the menu, playing X… */
  status: string;
}

export function friendState(f: FriendView, v: SquadView | null): FriendState {
  const doc = f.presence!;
  const s = v?.state || null;
  if (!doc.id || (doc.proto || 0) < SQUAD_PROTO) return { action: 'old', status: t('sq_st_old') };
  if (doc.proto! > SQUAD_PROTO) return { action: 'old', status: t('sq_st_new') };
  const member = memberOf(s, doc.id);
  if (member) return { action: 'in', status: t('sq_in') };
  if (s?.invited.some((i) => i.id === doc.id)) return { action: 'called', status: t(f.member ? 'sq_st_wait' : 'sq_st_guest_wait') };
  const other = doc.squad && doc.squad.id !== s?.id && doc.squad.count > 1 ? doc.squad : null;
  if (other) return { action: v?.asked === other.id ? 'asked' : 'ask', status: t('sq_st_other', { name: other.leader }) };
  const game = doc.status === 'playing' ? doc.game : null;
  return { action: 'call', status: game ? t('sq_st_solo', { game: game.title }) : t('sq_st_menu') };
}

export async function friendAct(f: FriendView, action: FriendAction) {
  sfx.synth('enter');
  if (action === 'call') await act({ type: 'invite', friend: f.id });
  else if (action === 'ask' && (await act({ type: 'ask', friend: f.id }))) toast(t('sq_asked'), 'info', 4000);
}

export const consoleEmulator = (console: string) => capabilityOf(console).emulator;
