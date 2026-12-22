// Dialogs the person opens: call someone, pick a game to suggest, the squad's people.
import type { RomItem } from '../../../main/library/scanner.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { store } from '../state.js';
import { openModal } from '../dialogs.js';
import { playerPill } from '../players/labels.js';
import { friendName } from '../online/OnlineUi.js';
import { connected, getOnline, onOnline } from '../online/onlineStore.js';
import { openSetup, openNewFriend } from '../online/setup.js';
import { romTitle, renderArtwork, visibleRoms } from '../screens/LibraryScreen.js';
import { act, getSquad, isLeader, onSquad } from './store.js';
import { face, pictureOf } from './parts.js';
import { friendAct, friendState } from './friends.js';

/** Redraws `host` when the squad or the friends change, keeping the focused button. */
function live(host: HTMLElement, draw: () => string) {
  let last = '';
  const run = () => {
    const html = draw();
    if (html === last) return;
    last = html;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.key;
    host.innerHTML = html;
    if (focused) host.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  };
  run();
  const offs = [onSquad(run), onOnline(run)];
  return () => offs.forEach((off) => off());
}

export function openCall() {
  if (!connected(getOnline())) {
    openSetup();
    return;
  }
  let off = () => {};
  const modal = openModal(
    `<h2 class="sq-h">${esc(t('sq_call_title'))}</h2><span class="sq-sub">${esc(t('sq_call_sub'))}</span>
     <div class="sq-list"></div>
     <button class="sq-btn" data-act="new">${esc(t('sq_new_friend'))}</button>`,
    { width: 440, label: t('sq_call_title'), onClose: () => off() }
  );
  modal.window.classList.add('sq-dialog');
  const list = modal.window.querySelector<HTMLElement>('.sq-list')!;
  const people = () => (getOnline()?.friends || []).filter((f) => f.presence);
  off = live(list, () =>
    people()
      .map((f) => {
        const st = friendState(f, getSquad());
        const label = { call: 'sq_call', called: 'sq_called', in: 'sq_in', ask: 'fr_ask', asked: 'fr_asked', old: 'sq_call' }[st.action];
        const on = st.action === 'call' || st.action === 'ask';
        return `<div class="sq-item">${face(friendName(f), 44, { picture: f.presence?.avatar })}
          <div><strong>${esc(friendName(f))}</strong><span>${esc(st.status)}</span></div>
          <button class="sq-btn small ${on ? 'main' : 'off'}" data-key="${esc(f.id)}" data-do="${st.action}" ${on ? '' : 'disabled'}>${esc(t(label))}</button></div>`;
      })
      .join('') || `<p class="sq-sub">${esc(t('sq_call_none'))}</p>`
  );
  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
    const f = people().find((x) => x.id === b?.dataset.key);
    if (f && b) void friendAct(f, b.dataset.do as any);
  });
  modal.window.querySelector('[data-act="new"]')?.addEventListener('click', () => {
    modal.close();
    openNewFriend();
  });
}

export async function suggest(rom: RomItem): Promise<boolean> {
  const ok = await act({ type: 'suggest', romPath: rom.filePath });
  if (ok) {
    sfx.synth('enter');
    toast(t('sq_suggested', { title: romTitle(rom) }), 'success', 2500);
  }
  return ok;
}

export function openPicker() {
  const roms = visibleRoms({ ...store.get(), searchQuery: '', consoleFilter: null } as any)
    .slice()
    .sort((a, b) => Number(!!b.players?.squad) - Number(!!a.players?.squad) || romTitle(a).localeCompare(romTitle(b)));
  const modal = openModal(
    `<h2 class="sq-h">${esc(t('sq_pick_title'))}</h2><span class="sq-sub">${esc(t('sq_pick_sub'))}</span>
     <input type="search" class="cloud-input" data-autofocus placeholder="${esc(t('sq_pick_search'))}" aria-label="${esc(t('sq_pick_search'))}" spellcheck="false">
     <div class="sq-list pick"></div>`,
    { width: 560, label: t('sq_pick_title') }
  );
  modal.window.classList.add('sq-dialog');
  const input = modal.window.querySelector('input')!;
  const list = modal.window.querySelector<HTMLElement>('.sq-list')!;
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const draw = () => {
    const q = plain(input.value.trim());
    const found = roms.filter((r) => plain(romTitle(r)).includes(q)).slice(0, 60);
    list.innerHTML =
      found
        .map(
          (r) => `<button class="sq-item" data-rom="${esc(r.id)}"><span class="sq-thumb">${renderArtwork(r, 'rom-artwork')}</span>
            <div><strong class="${r.players?.label === 'solo' ? 'struck' : ''}">${esc(romTitle(r))}</strong>${playerPill(r.players)}</div></button>`
        )
        .join('') || `<p class="sq-sub">${esc(t('sq_pick_none'))}</p>`;
  };
  draw();
  input.addEventListener('input', draw);
  list.addEventListener('click', async (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-rom]')?.dataset.rom;
    const rom = roms.find((r) => r.id === id);
    if (rom && (await suggest(rom))) modal.close();
  });
}

/** The people in the squad: pass the crown, leave. */
export function openPeople() {
  let off = () => {};
  const modal = openModal(`<div class="sq-people"></div>`, { width: 460, label: t('sq_pass'), onClose: () => off() });
  modal.window.classList.add('sq-dialog');
  const host = modal.window.querySelector<HTMLElement>('.sq-people')!;
  off = live(host, () => {
    const v = getSquad();
    const s = v?.state;
    if (!v || !s) return '';
    const lead = isLeader(v);
    return `<h2 class="sq-h">${esc(lead && s.members.length > 1 ? t('sq_pass') : `Squad · ${s.members.length}`)}</h2>
      ${lead && s.members.length > 1 ? `<span class="sq-sub">${esc(t('sq_pass_sub'))}</span>` : ''}
      <div class="sq-list">${s.members
        .map((m) => {
          const is = m.id === s.leader;
          return `<div class="sq-item tall">${face(m.name, 52, { leader: is, pop: true, picture: pictureOf(m.id), guest: m.guest })}
            <div><strong ${is ? 'style="color:var(--sq-gold)"' : ''}>${esc(m.name)}</strong></div>
            ${is ? `<span class="sq-tag gold">${esc(t('sq_is_leader'))}</span>` : lead ? `<button class="sq-btn small main" data-key="${m.id}" data-give="${m.id}">${esc(t('sq_give'))}</button>` : ''}</div>`;
        })
        .join('')}</div>
      <button class="sq-btn" data-key="leave" data-leave>${esc(t('sq_leave'))}</button>`;
  });
  host.addEventListener('click', async (e) => {
    const el = e.target as HTMLElement;
    const give = el.closest<HTMLElement>('[data-give]')?.dataset.give;
    if (give) await act({ type: 'transfer', to: give });
    else if (el.closest('[data-leave]')) {
      modal.close();
      confirmLeave();
    }
  });
}

function confirmLeave() {
  const alone = (getSquad()?.state?.members.length || 0) < 2;
  if (alone) return void act({ type: 'leave' });
  const modal = openModal(
    `<h2 class="sq-h">${esc(t('sq_leave_q'))}</h2><p class="sq-sub">${esc(t('sq_leave_sub'))}</p>
     <div class="sq-row"><button class="sq-btn" data-a="no" data-autofocus>${esc(t('sq_cancel'))}</button><button class="sq-btn main" data-a="yes">${esc(t('sq_leave'))}</button></div>`,
    { width: 400, label: t('sq_leave_q') }
  );
  modal.window.classList.add('sq-dialog');
  modal.window.querySelector('[data-a="no"]')?.addEventListener('click', () => modal.close());
  modal.window.querySelector('[data-a="yes"]')?.addEventListener('click', () => {
    modal.close();
    void act({ type: 'leave' });
  });
}
