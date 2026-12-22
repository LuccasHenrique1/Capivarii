// Settings › Online, the network switch and small pieces the other online screens share.
import './onlineStrings.js';
import { esc } from '../html.js';
import { registerTranslations, t, getActiveLanguage } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { openModal } from '../dialogs.js';
import type { FriendView, GuideStep, OnlineView, TailscaleNetwork } from '../../../shared/onlineTypes.js';
import { connected, getOnline, mountLive, onOnline, onlineApi } from './onlineStore.js';

registerTranslations({
  'pt-BR': {
    os_net: 'Rede',
    os_on: 'Conectado a {name}',
    os_on_sub: 'Seus amigos já podem ver você.',
    os_off: 'Fora do ar',
    os_off_sub: 'O Capivarii prepara tudo: você só entra com a sua conta uma vez.',
    os_connect: 'Preparar o online',
    os_switch: 'Trocar de rede',
    os_leave: 'Sair da rede',
    os_leave_sub: 'Este PC sai da sua conta do Tailscale. Dá para entrar de novo quando quiser.',
    os_leave_q: 'Sair da rede agora?',
    os_left: 'Você saiu da rede.',
    os_people: 'Quem está na rede',
    os_members: 'Vagas de membros',
    os_members_sub: 'Membros jogam e podem hospedar. O limite é do plano grátis do Tailscale.',
    os_guests: 'Convidados',
    os_guests_sub: 'Jogam e podem liderar o squad, sem gastar vaga.',
    os_invite: 'Convidar amigo novo',
    os_owner: 'Dono da rede',
    os_owner_sub: 'Só para quem cuida da rede: com a credencial, o Capivarii cria os convites sozinho.',
    os_owner_until: 'Credencial guardada e criptografada neste PC. Vale até {date}.',
    os_owner_old: 'A credencial venceu em {date}. Cole outra para voltar a convidar.',
    os_owner_set: 'Configurar',
    os_owner_new: 'Trocar',
  },
  en: {
    os_net: 'Network',
    os_on: 'Connected to {name}',
    os_on_sub: 'Your friends can see you.',
    os_off: 'Offline',
    os_off_sub: 'Capivarii gets everything ready: you only sign in once.',
    os_connect: 'Get online',
    os_switch: 'Switch network',
    os_leave: 'Leave the network',
    os_leave_sub: 'This PC signs out of your Tailscale account. You can come back any time.',
    os_leave_q: 'Leave the network now?',
    os_left: 'You left the network.',
    os_people: 'Who is in the network',
    os_members: 'Member places',
    os_members_sub: "Members play and can host. The limit comes from Tailscale's free plan.",
    os_guests: 'Guests',
    os_guests_sub: 'They play and can lead the squad, without taking a place.',
    os_invite: 'Invite a new friend',
    os_owner: 'Network owner',
    os_owner_sub: 'Only for whoever runs the network: with the credential, Capivarii creates the invitations by itself.',
    os_owner_until: 'Credential saved and encrypted on this PC. Valid until {date}.',
    os_owner_old: 'The credential expired on {date}. Paste another one to invite again.',
    os_owner_set: 'Set up',
    os_owner_new: 'Replace',
  },
});

export function errText(code: string, detail?: string): string {
  const key = `online_err_${code}`;
  const base = t(key);
  return base === key ? `${t('online_err_unexpected')}${detail ? ` (${detail})` : ''}` : detail && code !== 'rom-missing' ? `${base} (${detail})` : base;
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(getActiveLanguage(), { day: 'numeric', month: 'long', year: 'numeric' });
}

export function copyButtons(step: GuideStep): string {
  if (!step.copy?.length) return '';
  return `<div class="ol-copy-row">${step.copy
    .map(
      (c) => `<button class="ol-copy" data-copy="${esc(c.value)}" title="${esc(t('ol_copy'))}">
        <span class="ol-copy-label">${esc(t(c.labelKey))}</span>
        <code>${esc(c.value)}</code>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
      </button>`
    )
    .join('')}</div>`;
}

export function bindCopy(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy || '');
        sfx.play('confirm');
        b.classList.add('copied');
        toast(t('ol_copied'), 'success', 1500);
        setTimeout(() => b.classList.remove('copied'), 1200);
      } catch {
        // clipboard refused
      }
    })
  );
}

// ------------------------------------------------------------------ switching networks

function showNetworkError(res: any) {
  if (res && !res.ok && res.code) toast(t(`ts_err_${res.code}`), 'error');
}

/** The network this PC was on when the user asked to join another one, to say how it ended. */
let movingFrom: string | null = null;
let leftOld = false;
onOnline((view) => {
  if (view.tailscale.stage !== 'connected') leftOld = true;
  const name = view.tailscale.tailnet;
  if (movingFrom === null || !leftOld || view.tailscale.stage !== 'connected' || view.tailscale.canGoBack || !name) return;
  const same = name === movingFrom;
  movingFrom = null;
  toast(t(same ? 'ol_net_same' : 'ol_net_moved', { name }), same ? 'info' : 'success', same ? 9000 : 4000);
});

export async function openNetworkModal() {
  const api = onlineApi();
  const list: TailscaleNetwork[] = (await api.networks()) || [];
  const signedIn = connected(getOnline());
  const modal = openModal(
    `<h3 class="modal-title">${t('ol_net_title')}</h3>
     <p class="modal-desc">${t('ol_net_body')}</p>
     <div class="ol-net-list">${list
       .map(
         (n) => `<div class="ol-net"><div><strong>${esc(n.tailnet)}</strong>${n.account !== n.tailnet ? `<small>${esc(n.account)}</small>` : ''}</div>
           ${n.selected && signedIn ? `<span class="ol-badge">${t('ol_net_current')}</span>` : `<button class="btn-secondary plate-button" data-net="${esc(n.id)}">${t('ol_net_use')}</button>`}</div>`
       )
       .join('')}</div>
     <h4 class="ol-sub">${t('ol_net_other_title')}</h4>
     <p class="ol-muted">${t('ol_net_other_body')}</p>
     <div class="modal-actions">
       <button class="btn-secondary plate-button" data-action="cancel">${esc(t('cancel'))}</button>
       <button class="btn-primary plate-button" data-action="ok" data-autofocus>${t('ol_net_other_btn')}</button>
     </div>`,
    { width: 500, label: t('ol_net_title') }
  );
  const go = async (action: () => Promise<any>) => {
    sfx.play('confirm');
    modal.close();
    leftOld = false;
    movingFrom = connected(getOnline()) ? getOnline()?.tailscale.tailnet || null : null;
    const res = await action();
    if (!res?.ok) movingFrom = null;
    showNetworkError(res);
  };
  modal.window.querySelector('[data-action="cancel"]')?.addEventListener('click', () => modal.close());
  modal.window.querySelector('[data-action="ok"]')?.addEventListener('click', () => go(() => api.joinOtherNetwork()));
  modal.window.querySelectorAll<HTMLElement>('[data-net]').forEach((b) => b.addEventListener('click', () => go(() => api.switchNetwork(b.dataset.net))));
}

// ------------------------------------------------------------------ friends

export function friendName(f: FriendView): string {
  return f.presence?.name || f.owner || f.device;
}

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Friends in this game right now, alone or in a room (Library tags). My own other devices do not count. */
export function friendsPlaying(view: OnlineView | null, game: { title: string; console: string; titleId?: string | null }): FriendView[] {
  const id = (game.titleId || '').toUpperCase();
  const want = normalize(game.title);
  return (view?.friends || []).filter((f) => {
    if (f.mine || !f.presence) return false;
    const theirs = f.presence.room?.game || (f.presence.status === 'playing' ? f.presence.game : null);
    if (!theirs || theirs.console !== game.console) return false;
    return (!!id && (theirs.titleId || '').toUpperCase() === id) || normalize(theirs.title) === want;
  });
}

// ------------------------------------------------------------------ Settings › Online

function settingsHtml(v: OnlineView | null): string {
  const on = connected(v);
  const cred = v?.credential;
  const old = !!cred?.expires && Date.parse(cred.expires) < Date.now();
  const guests = (v?.friends || []).filter((f) => f.guest).length;
  const row = (title: string, sub: string, right: string) =>
    `<div class="settings-clean-row"><div><div class="settings-label">${esc(title)}</div><div class="settings-sublabel">${esc(sub)}</div></div>${right}</div>`;
  const btn = (act: string, text: string, main = false) => `<button class="${main ? 'btn-primary' : 'btn-secondary'} plate-button" data-act="${act}">${esc(text)}</button>`;
  return `
    <div class="settings-section-header">${esc(t('os_net'))}</div>
    <div class="settings-clean-group">
      ${
        on
          ? row(t('os_on', { name: v!.tailscale.tailnet || '' }), t('os_on_sub'), btn('switch', t('os_switch'))) + row(t('os_leave'), t('os_leave_sub'), btn('leave', t('os_leave')))
          : row(t('os_off'), t('os_off_sub'), btn('setup', t('os_connect'), true))
      }
    </div>
    ${
      on
        ? `<div class="settings-section-header">${esc(t('os_people'))}</div>
    <div class="settings-clean-group">
      ${row(t('os_members'), t('os_members_sub'), `<strong class="os-n">${v!.team.members} / ${v!.team.limit}</strong>`)}
      ${row(t('os_guests'), t('os_guests_sub'), `<strong class="os-n">${guests}</strong>`)}
      ${row(t('os_invite'), '', btn('invite', t('os_invite'), true))}
    </div>`
        : ''
    }
    <div class="settings-section-header">${esc(t('os_owner'))}</div>
    <div class="settings-clean-group">
      ${row(
        t('os_owner'),
        !cred?.saved ? t('os_owner_sub') : old ? t('os_owner_old', { date: formatDate(cred.expires) }) : t('os_owner_until', { date: formatDate(cred.expires) || '?' }),
        `<div class="os-btns">${cred?.saved ? btn('forget', t('ol_cred_remove')) : ''}${btn('owner', t(cred?.saved ? 'os_owner_new' : 'os_owner_set'))}</div>`
      )}
    </div>`;
}

export function mountOnlineSettings(host: HTMLElement): () => void {
  let last = '';
  host.onclick = async (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (!act) return;
    sfx.play('click');
    const setup = await import('./setup.js');
    if (act === 'setup') setup.openSetup();
    else if (act === 'invite') setup.openNewFriend();
    else if (act === 'owner') setup.openOwner();
    else if (act === 'switch') void openNetworkModal();
    else if (act === 'forget') {
      await onlineApi().clearCredential();
      toast(t('ol_cred_removed'), 'info', 2500);
    } else if (act === 'leave') confirmLeave();
  };
  void onlineApi().refreshTeam();
  return mountLive(host, (v) => {
    const html = settingsHtml(v);
    if (html === last) return;
    last = html;
    host.innerHTML = html;
  });
}

function confirmLeave() {
  const modal = openModal(
    `<h3 class="modal-title">${esc(t('os_leave_q'))}</h3><p class="modal-desc">${esc(t('os_leave_sub'))}</p>
     <div class="modal-actions"><button class="btn-secondary plate-button" data-action="cancel" data-autofocus>${esc(t('cancel'))}</button><button class="btn-primary plate-button" data-action="ok">${esc(t('os_leave'))}</button></div>`,
    { width: 440, label: t('os_leave_q') }
  );
  modal.window.querySelector('[data-action="cancel"]')!.addEventListener('click', () => modal.close());
  modal.window.querySelector('[data-action="ok"]')!.addEventListener('click', async () => {
    modal.close();
    const res = await onlineApi().leaveNetwork();
    if (res?.ok) toast(t('os_left'), 'info', 3000);
    else toast(errText(res?.code || 'unexpected', res?.detail), 'error');
  });
}
