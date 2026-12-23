// Modo Steam in the squad: the texts and panels of a game that runs on the host's screen, the way out by Parsec, and
// the Steam account in the profile.
import type { SquadView } from '../../../shared/squadView.js';
import type { Round } from '../../../shared/squad.js';
import { STEAM_TOOL, type SteamAccount } from '../../../shared/steam.js';
import { playsOnHost } from '../../../shared/players.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { store } from '../state.js';
import { openModal } from '../dialogs.js';
import { copyButtons } from '../online/OnlineUi.js';
import { nameOf, namesOf } from './store.js';

const api = () => (window as any).emufii;

/** The round being played on somebody's screen, while I am in it. */
export function screenRound(v: SquadView | null): Round | null {
  const r = v?.state?.round;
  return r && playsOnHost(r.game.console) && r.phase === 'playing' && r.players.includes(v!.me) && !r.out.includes(v!.me) ? r : null;
}

/** Playing on another person's screen: nothing is open on this PC. */
export const isViewer = (v: SquadView | null) => {
  const r = screenRound(v);
  return !!r && r.host !== v!.me;
};

function who(r: Round, me = ''): string {
  const s = r.stream;
  if (s?.stage === 'manual') return ''; // nobody tells Capivarii who comes in this way
  const others = r.players.filter((id) => id !== r.host && id !== me && !r.out.includes(id));
  const inside = others.filter((id) => s?.joined.includes(id));
  const missing = others.filter((id) => !s?.joined.includes(id));
  const parts = [
    inside.length ? t(inside.length > 1 ? 'sm_in_n' : 'sm_in', { names: namesOf(inside) }) : '',
    s?.others ? t('sm_in_unknown', { n: s.others }) : '',
    missing.length ? t(missing.length > 1 ? 'sm_missing_n' : 'sm_missing', { names: namesOf(missing) }) : '',
  ];
  return parts.filter(Boolean).join(' ');
}

const step = (html: string) => `<div class="sq-step">${html}</div>`;
const button = (a: string, text: string, cls = '') => `<button class="sq-btn ${cls}" data-vote="${a}">${esc(text)}</button>`;

/** On the Home while the game is open, for the host and for the others. */
export function streamPanel(v: SquadView): string {
  const r = screenRound(v);
  if (!r) return '';
  const s = r.stream;
  if (r.host !== v.me) {
    const link = s?.links[v.me];
    const joined = s?.joined.includes(v.me);
    const text = joined ? t('sm_you_in') : s?.sent.includes(v.me) ? t(link ? 'sm_in_chat_link' : 'sm_in_chat') : link ? t('sm_open_link') : s?.stage === 'inviting' || !s ? t('sm_link_soon') : t('sm_by_hand', { name: nameOf(r.host) });
    return `<section class="sq-panel now">
      <div class="sq-head"><div><strong>${esc(joined ? r.game.title : t('sm_enter', { name: nameOf(r.host) }))}</strong><span>${esc([joined ? '' : r.game.title, who(r, v.me)].filter(Boolean).join(' · '))}</span></div>
        ${link && !joined ? button('invite', t('sm_open'), 'main') : ''}${button('exit', t('sq_now_exit'), joined || !link ? 'main' : '')}</div>
      ${step(esc(text))}
      ${link && !joined ? step(copyButtons({ key: '', copy: [{ labelKey: 'sm_link', value: link }] })) : ''}</section>`;
  }
  const manual = s?.stage === 'manual';
  const left = manual ? [] : r.players.filter((id) => id !== r.host && !r.out.includes(id) && !s?.links[id] && !s?.sent.includes(id) && !s?.joined.includes(id));
  const code = v.screen?.code;
  return `<section class="sq-panel now">
    <div class="sq-head"><div><strong>${esc(r.game.title)}</strong><span>${esc(s?.stage === 'inviting' || !s ? t('sm_inviting') : who(r))}</span></div>
      ${button('back', t('sq_back_game'))}${button('exit', t('sq_now_exit'), 'main')}</div>
    ${manual ? step(esc(t(code === 'methods-missing' ? 'sm_manual_changed' : 'sm_manual'))) + step(esc(t('sm_manual_1'))) + step(esc(t('sm_manual_2'))) : ''}
    ${s?.stage === 'ready' && left.length ? step(esc(t('sm_left', { names: namesOf(left) }))) : ''}
    ${code === 'watch-only' ? step(esc(t('sm_watch_only'))) : ''}
    ${step(`<span>${esc(t('sm_whole_screen'))}</span>${button('parsec', t('sm_plan_b'), 'small')}`)}</section>`;
}

/** The game failed, or Steam did: how to play the same way without it. Nothing is downloaded from here. */
export function openParsec() {
  const modal = openModal(
    `<h2 class="sq-h">${esc(t('sm_parsec_title'))}</h2><p class="sq-sub">${esc(t('sm_parsec_sub'))}</p>
     <ol class="sm-steps">${[1, 2, 3, 4].map((n) => `<li>${esc(t(`sm_parsec_${n}`))}</li>`).join('')}</ol>
     <div class="sq-row"><button class="sq-btn" data-a="site">${esc(t('sm_parsec_site'))}</button><button class="sq-btn main" data-a="ok" data-autofocus>${esc(t('sq_ok'))}</button></div>`,
    { width: 520, label: t('sm_parsec_title') }
  );
  modal.window.classList.add('sq-dialog');
  modal.window.querySelector('[data-a="site"]')?.addEventListener('click', () => void api().openExternal('https://parsec.app/downloads'));
  modal.window.querySelector('[data-a="ok"]')?.addEventListener('click', () => modal.close());
}

export const openLink = (url: string) => void api().openExternal(url);
export const openToolPage = () => openLink(STEAM_TOOL.page);

// ------------------------------------------------------------------ the profile

export function steamProfileRow(): string {
  const steam = (store.get().profile as any).steam as SteamAccount | null | undefined;
  return `<div class="profile-row">
      <div><div class="profile-row-title">${esc(t('sm_account'))}</div>
        <div class="profile-row-sub">${esc(steam ? steam.name || steam.id : t('sm_account_sub'))}</div></div>
      <button class="btn-secondary plate-button btn-small" id="btnSteamAccount">${esc(t(steam ? 'sm_unlink' : 'sm_link_account'))}</button>
    </div>`;
}

export function bindSteamProfile(panel: HTMLElement, redraw: () => void) {
  panel.querySelector('#btnSteamAccount')?.addEventListener('click', async () => {
    const save = async (account: SteamAccount | string | null) => {
      const res = await api().steam.link(account);
      if (!res?.ok) return toast(t('sm_bad_id'), 'info', 4000), false;
      store.set({ profile: { ...store.get().profile, steam: res.steam } as any });
      sfx.play('confirm');
      redraw();
      return true;
    };
    if ((store.get().profile as any).steam) return void save(null);
    const accounts: SteamAccount[] = await api().steam.accounts().catch(() => []);
    const modal = openModal(
      `<h2 class="sq-h">${esc(t('sm_pick_title'))}</h2><span class="sq-sub">${esc(t('sm_pick_sub'))}</span>
       <div class="sq-list">${accounts.map((a, i) => `<button class="sq-item" data-i="${i}" ${i ? '' : 'data-autofocus'}><div><strong>${esc(a.name || a.id)}</strong><span>${esc(a.id)}</span></div></button>`).join('')}</div>
       <span class="sq-sub">${esc(t('sm_pick_other'))}</span>
       <input type="text" class="cloud-input" maxlength="80" placeholder="7656119…" aria-label="SteamID64" spellcheck="false">
       <div class="sq-row"><button class="sq-btn" data-a="no">${esc(t('sq_cancel'))}</button><button class="sq-btn main" data-a="yes">${esc(t('sm_link_account'))}</button></div>`,
      { width: 460, label: t('sm_pick_title') }
    );
    modal.window.classList.add('sq-dialog');
    const input = modal.window.querySelector('input')!;
    const done = async (a: SteamAccount | string) => {
      if (await save(a)) modal.close();
    };
    modal.window.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => b.addEventListener('click', () => void done(accounts[Number(b.dataset.i)])));
    modal.window.querySelector('[data-a="no"]')?.addEventListener('click', () => modal.close());
    modal.window.querySelector('[data-a="yes"]')?.addEventListener('click', () => void done(input.value));
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void done(input.value));
  });
}
