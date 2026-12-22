// Capivarii online UI: Tailscale wizard, Friends, Sessions, Settings › Online, Host and Join.
import './onlineStrings.js';
import { store } from '../state.js';
import { esc, initials } from '../html.js';
import { t, tCount, getActiveLanguage } from '../i18n.js';
import { sfx } from '../sfx.js';
import { toast } from '../toast.js';
import { openModal } from '../dialogs.js';
import {
  ONLINE_SUPPORT,
  onlineSupportFor,
  type FriendView,
  type GuideStep,
  type MyRoomView,
  type OnlineMode,
  type OnlineView,
  type TailscaleNetwork,
  type RoomTestResult,
} from '../../../shared/onlineTypes.js';
import { connected, getOnline, mountLive, onOnline, onlineApi, setOnline } from './onlineStore.js';

type Rom = {
  id: string;
  filePath: string;
  displayName: string;
  console: string;
  titleId?: string | null;
  productCode?: string | null;
  discId?: string | null;
  ps2ElfCrc?: string | null;
};

const CONSOLE_NAMES: Record<string, string> = {
  Switch: 'Nintendo Switch',
  '3DS': 'Nintendo 3DS',
  GameCube: 'GameCube',
  Wii: 'Wii',
  PSP: 'PSP',
  PS2: 'PlayStation 2',
  DS: 'Nintendo DS',
};

export function errText(code: string, detail?: string): string {
  const key = `online_err_${code}`;
  const base = t(key);
  return base === key ? `${t('online_err_unexpected')}${detail ? ` (${detail})` : ''}` : detail && code !== 'rom-missing' ? `${base} (${detail})` : base;
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(getActiveLanguage(), { day: 'numeric', month: 'long', year: 'numeric' });
}

function titleFor(rom: Rom): string {
  return store.get().settings.customTitles?.[rom.id] || rom.displayName;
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

function avatar(f: { name: string; avatar?: string | null }, size = 40): string {
  return `<span class="ol-avatar" style="width:${size}px;height:${size}px">${
    f.avatar ? `<img src="${esc(f.avatar)}" alt="" draggable="false">` : initials(f.name)
  }</span>`;
}

// ------------------------------------------------------------------ Tailscale wizard

const networkButton = () => `<button class="btn-secondary plate-button" data-act="network">${t('ol_net_switch')}</button>`;
const goBackButton = () => `<button class="btn-secondary plate-button" data-act="go-back">${t('ol_net_back')}</button>`;

export function renderWizard(view: OnlineView | null, opts: { compact?: boolean } = {}): string {
  const ts = view?.tailscale;
  const stage = ts?.stage || 'checking';
  const steps = `
    <ol class="ol-steps">
      <li class="${['not-installed', 'downloading', 'installing'].includes(stage) ? 'current' : 'done'}">${t('ol_wiz_step_install')}</li>
      <li class="${stage === 'connected' ? 'done' : ['needs-login', 'logging-in', 'stopped'].includes(stage) ? 'current' : ''}">${t('ol_wiz_step_login')}</li>
      <li class="${stage === 'connected' ? 'current' : ''}">${t('ol_wiz_step_invite')}</li>
    </ol>`;
  let body = '';
  let actions = '';
  let tone = 'idle';
  const err = ts?.errorCode ? `<p class="ol-error">${esc(t(`ts_err_${ts.errorCode}`) === `ts_err_${ts.errorCode}` ? t('ol_wiz_error') : t(`ts_err_${ts.errorCode}`))}${ts.message ? `<small>${esc(ts.message)}</small>` : ''}</p>` : '';
  switch (stage) {
    case 'checking':
      body = `<p class="ol-muted">${t('ol_wiz_checking')}</p>`;
      break;
    case 'not-installed':
      body = `<p>${t('ol_wiz_not_installed')}</p>`;
      actions = `<button class="btn-primary plate-button" data-act="install" data-autofocus>${t('ol_wiz_install_btn')}</button>
        <button class="btn-secondary plate-button" data-act="download">${t('ol_wiz_manual_download')}</button>`;
      break;
    case 'downloading':
      tone = 'busy';
      body = `<p>${t('ol_wiz_downloading', { percent: ts?.progress ?? 0 })}</p><div class="ol-progress"><span style="width:${ts?.progress ?? 0}%"></span></div>`;
      break;
    case 'installing':
      tone = 'busy';
      body = `<p>${t('ol_wiz_installing')}</p><div class="ol-progress indeterminate"><span></span></div>`;
      break;
    case 'daemon-down':
      tone = 'warn';
      body = `<p>${t('ol_wiz_daemon_down')}</p>`;
      actions = `<button class="btn-primary plate-button" data-act="open-app">${t('ol_wiz_open_app')}</button>
        <button class="btn-secondary plate-button" data-act="refresh">${t('ol_wiz_retry')}</button>`;
      break;
    case 'stopped':
      tone = 'warn';
      body = `<p>${t('ol_wiz_stopped')}</p>`;
      actions = `<button class="btn-primary plate-button" data-act="login" data-autofocus>${t('ol_wiz_connect_btn')}</button>`;
      break;
    case 'needs-login':
      tone = 'warn';
      body = `<p>${ts?.errorCode === 'machine-auth' ? t('ol_wiz_machine_auth') : t('ol_wiz_needs_login')}</p><p class="ol-note">${t('ol_wiz_own_account')}</p>`;
      actions = `<button class="btn-primary plate-button" data-act="login" data-autofocus>${t('ol_wiz_login_btn')}</button>
        ${ts?.canGoBack ? goBackButton() : networkButton()}`;
      break;
    case 'logging-in':
      tone = 'busy';
      body = `<p>${t(ts?.canGoBack ? 'ol_net_picking' : 'ol_wiz_logging_in')}</p><p class="ol-note">${t('ol_wiz_own_account')}</p>`;
      actions = `${ts?.authUrl ? `<button class="btn-secondary plate-button" data-act="open-again">${t('ol_wiz_open_again')}</button>` : ''}
        <button class="btn-secondary plate-button" data-act="login">${t('ol_wiz_retry')}</button>
        ${ts?.canGoBack ? goBackButton() : ''}`;
      break;
    case 'connected':
      tone = 'ok';
      body = `<p class="ol-connected-line"><strong>${t('ol_wiz_connected')}</strong> · ${esc(t('ol_wiz_connected_sub', { device: ts?.deviceName || '?', ip: ts?.selfIp || '?' }))}</p>
        ${ts?.account ? `<p class="ol-muted">${esc(t('ol_wiz_account', { account: ts.account }))}</p>` : ''}
        ${ts?.tailnet ? `<p class="ol-muted">${esc(t('ol_net_label', { name: ts.tailnet }))}</p>` : ''}
        <p class="ol-muted">${esc(tCount('ol_wiz_peers', ts?.peersOnline || 0))}</p>
        ${
          view?.presence.listening
            ? `<p class="ol-muted">${esc(t('ol_presence_listening', { address: view.presence.address || '' }))}</p>`
            : view?.presence.error
            ? `<p class="ol-error">${esc(t('ol_presence_error', { error: view.presence.error }))}</p>`
            : ''
        }`;
      actions = `<button class="btn-secondary plate-button" data-act="refresh">${t('ol_wiz_refresh')}</button>${networkButton()}`;
      break;
    case 'error':
      tone = 'error';
      body = err || `<p class="ol-error">${t('ol_wiz_error')}</p>`;
      actions = ts?.errorCode?.startsWith('install-')
        ? `<button class="btn-primary plate-button" data-act="install">${t('ol_wiz_retry')}</button>
           <button class="btn-secondary plate-button" data-act="download">${t('ol_wiz_manual_download')}</button>`
        : `<button class="btn-primary plate-button" data-act="refresh">${t('ol_wiz_retry')}</button>`;
      break;
  }
  const firewall =
    stage === 'connected' && view?.firewallNoticePending
      ? `<div class="ol-callout"><strong>${t('ol_firewall_title')}</strong><p>${t('ol_firewall_body')}</p>
         <button class="btn-secondary plate-button" data-act="firewall-ok">${t('ol_firewall_ok')}</button></div>`
      : '';
  return `
    <section class="ol-wizard page-card ${opts.compact ? 'compact' : ''}" data-tone="${tone}">
      <div class="ol-wizard-head">
        <span class="ol-lamp ${tone}"></span>
        <h2>${t('ol_wiz_title')}</h2>
      </div>
      ${stage !== 'connected' && !opts.compact ? `<p class="ol-intro">${t('ol_wiz_intro')}</p>${steps}` : ''}
      <div class="ol-wizard-body">${stage === 'error' ? '' : err}${body}</div>
      ${actions ? `<div class="ol-actions">${actions}</div>` : ''}
      ${firewall}
    </section>`;
}

export function bindWizard(root: HTMLElement) {
  const api = onlineApi();
  root.querySelectorAll<HTMLElement>('.ol-wizard [data-act]').forEach((b) =>
    b.addEventListener('click', async () => {
      sfx.play('click');
      switch (b.dataset.act) {
        case 'install':
          confirmInstall();
          break;
        case 'download':
          api.openAdmin('download');
          break;
        case 'refresh':
          setOnline(await api.refresh());
          break;
        case 'open-app':
          await api.openTailscaleApp();
          setTimeout(async () => setOnline(await api.refresh()), 2500);
          break;
        case 'login': {
          const res = await api.login();
          if (!res?.ok && res?.code) toast(t(`ts_err_${res.code}`), 'error');
          break;
        }
        case 'network':
          void openNetworkModal();
          break;
        case 'go-back':
          movingFrom = null;
          showNetworkError(await api.goBack());
          break;
        case 'open-again':
          api.openLoginAgain();
          break;
        case 'firewall-ok':
          await api.dismissFirewallNotice();
          break;
      }
    })
  );
}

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

function confirmInstall() {
  const modal = openModal(
    `<h3 class="modal-title">${t('ol_install_title')}</h3>
     <p class="modal-desc">${t('ol_install_body')}</p>
     <ul class="ol-list">
       <li>${t('ol_install_b1')}</li>
       <li>${t('ol_install_b2')}</li>
       <li>${t('ol_install_b3')}</li>
     </ul>
     <p class="ol-note">${t('ol_wiz_own_account')}</p>
     <div class="modal-actions">
       <button class="btn-secondary plate-button" data-action="cancel">${esc(t('cancel'))}</button>
       <button class="btn-primary plate-button" data-action="ok" data-autofocus>${t('ol_install_confirm')}</button>
     </div>`,
    { width: 460, label: t('ol_install_title') }
  );
  modal.window.querySelector('[data-action="cancel"]')?.addEventListener('click', () => modal.close());
  modal.window.querySelector('[data-action="ok"]')?.addEventListener('click', async () => {
    sfx.play('confirm');
    modal.close();
    const res = await onlineApi().installTailscale();
    if (res && !res.ok) {
      if (res.code === 'reboot-required') toast(t('online_err_reboot-required'), 'info', 8000);
      else toast(t(`ts_err_${res.code}`) === `ts_err_${res.code}` ? errText(res.code, res.detail) : t(`ts_err_${res.code}`), 'error');
    }
  });
}

// ------------------------------------------------------------------ Friends

export function friendName(f: FriendView): string {
  return f.presence?.name || f.owner || f.device;
}

function friendStatus(f: FriendView): string {
  if (f.guest) return f.tailscaleOnline ? t('ol_status_guest') : t('ol_status_offline');
  if (f.presence) return f.presence.status === 'playing' && f.presence.game ? t('ol_status_playing', { game: f.presence.game.title }) : t('ol_status_menu');
  return f.tailscaleOnline ? t('ol_status_ts_only') : t('ol_status_offline');
}

function roomLine(f: FriendView): string {
  const r = f.presence?.room;
  if (!r) return '';
  return `<div class="ol-room-line">
      <span class="ol-room-dot"></span>
      ${esc(t('ol_room_line', { game: r.game.title, count: r.members.length, max: r.max, emulator: r.emulator }))}
      <span class="ol-badge">${esc(t(r.mode === 'sala' ? 'ol_mode_sala' : 'ol_mode_rede'))}</span>
    </div>`;
}

function friendCard(f: FriendView): string {
  const tags = [
    f.mine ? t('ol_tag_mine') : '',
    f.sharedWithMe ? t('ol_tag_shared') : '',
    f.guest ? t('ol_tag_guest') : '',
    f.fake ? t('ol_tag_fake') : '',
  ].filter(Boolean);
  const state = f.presence ? (f.presence.status === 'playing' ? 'playing' : 'online') : f.tailscaleOnline ? 'ts' : 'offline';
  return `
    <article class="ol-friend" data-state="${state}">
      ${avatar({ name: friendName(f), avatar: f.presence?.avatar })}
      <div class="ol-friend-main">
        <div class="ol-friend-name">${esc(friendName(f))} ${tags.map((tg) => `<span class="ol-badge subtle">${esc(tg)}</span>`).join('')}</div>
        <div class="ol-friend-status"><span class="ol-dot ${state}"></span>${esc(friendStatus(f))}</div>
        <div class="ol-friend-device">${esc(f.device)}${f.owner && f.owner !== friendName(f) ? ` · ${esc(f.owner)}` : ''} · ${esc(f.ip)}</div>
        ${roomLine(f)}
      </div>
      ${
        f.presence?.room
          ? getOnline()?.room?.id === f.presence.room.id
            ? `<span class="ol-badge">${t('ol_in_this_room')}</span>`
            : `<button class="btn-primary plate-button ol-join" data-join="${esc(f.id)}">${t('ol_join')}</button>`
          : ''
      }
    </article>`;
}

function bindJoin(root: HTMLElement, view: OnlineView | null) {
  root.querySelectorAll<HTMLElement>('[data-join]').forEach((b) =>
    b.addEventListener('click', () => {
      sfx.play('click');
      const f = view?.friends.find((x) => x.id === b.dataset.join);
      if (f) void joinFriend(f);
    })
  );
}

function notConnectedBlock(view: OnlineView | null): string {
  return `${renderWizard(view, { compact: true })}
    <p class="ol-muted ol-center">${t('ol_not_connected_hint')}</p>`;
}

export function mountFriendsPage(host: HTMLElement): () => void {
  return mountLive(host, (view) => {
    const fake = view?.fakePeer;
    const friends = view?.friends || [];
    if (!connected(view) && !(fake && friends.length)) {
      host.innerHTML = notConnectedBlock(view);
      bindWizard(host);
      return;
    }
    const groups: [string, FriendView[]][] = [
      ['ol_group_capivarii', friends.filter((f) => f.presence)],
      ['ol_group_tailscale', friends.filter((f) => !f.presence && f.tailscaleOnline)],
      ['ol_group_offline', friends.filter((f) => !f.presence && !f.tailscaleOnline)],
    ];
    host.innerHTML = `
      ${connected(view) ? '' : renderWizard(view, { compact: true })}
      <div class="ol-toolbar">
        <span class="ol-muted">${esc(tCount('ol_pill_friends', friends.filter((f) => f.presence && !f.mine).length))}${
          connected(view) && view?.tailscale.tailnet ? ` · ${esc(t('ol_net_label', { name: view.tailscale.tailnet }))}` : ''
        }</span>
        <div class="ol-toolbar-actions">
          ${connected(view) ? `<button class="btn-secondary plate-button" data-act="network">${t('ol_net_switch')}</button>` : ''}
          <button class="btn-primary plate-button" data-act="invite">${t('ol_friends_invite')}</button>
        </div>
      </div>
      ${
        friends.length === 0
          ? `<p class="ol-empty">${t('ol_friends_empty')}</p>`
          : groups
              .filter(([, list]) => list.length)
              .map(([label, list]) => `<h3 class="ol-group-title">${t(label)} <span>${list.length}</span></h3><div class="ol-friend-list">${list.map(friendCard).join('')}</div>`)
              .join('')
      }`;
    bindWizard(host);
    bindJoin(host, view);
    host.querySelector('.ol-toolbar [data-act="network"]')?.addEventListener('click', () => {
      sfx.play('click');
      void openNetworkModal();
    });
    host.querySelector('[data-act="invite"]')?.addEventListener('click', () => {
      sfx.play('click');
      openInviteModal();
    });
  });
}

// ------------------------------------------------------------------ Sessions

function stepList(steps: GuideStep[], cls: string): string {
  return `<ol class="${cls}">${steps.map((s) => `<li><span>${esc(t(s.key, s.params))}</span>${copyButtons(s)}</li>`).join('')}</ol>`;
}

function myRoomCard(room: MyRoomView): string {
  const title = room.role === 'host' ? t('ol_sessions_hosting') : t('ol_sessions_guest', { name: room.hostName });
  return `
    <section class="page-card ol-room-card">
      <div class="ol-room-head">
        <div>
          <div class="hero-eyebrow">${esc(title)}</div>
          <h2 class="ol-room-title">${esc(room.game.title)}</h2>
          <div class="ol-room-meta">
            <span>${esc(CONSOLE_NAMES[room.console] || room.console)} · ${esc(room.emulator)}</span>
            <span class="ol-badge">${esc(t(room.mode === 'sala' ? 'ol_mode_sala' : 'ol_mode_rede'))}</span>
            ${room.experimental ? `<span class="ol-badge warn">${t('ol_experimental')}</span>` : ''}
          </div>
        </div>
        <button class="btn-secondary plate-button ol-leave" data-act="leave">${room.role === 'host' ? t('ol_sessions_leave_host') : t('ol_sessions_leave')}</button>
      </div>
      ${room.role === 'host' && room.console === 'Switch' && !room.serverRunning && room.steps.every((s) => s.key !== 'step_eden_create_room') ? `<p class="ol-error">${t('ol_sessions_server_down')}</p>` : ''}
      <div class="ol-room-grid">
        <div>
          <h3 class="ol-sub">${t('ol_sessions_address')}</h3>
          ${copyButtons({ key: '', copy: [{ labelKey: 'copy_ip', value: room.hostIp }, { labelKey: 'copy_port', value: String(room.port) }] })}
          <h3 class="ol-sub">${esc(t('ol_sessions_members', { count: room.members.length, max: room.max }))}</h3>
          <ul class="ol-members">
            ${room.members
              .map(
                (m) => `<li>${avatar({ name: m.name }, 28)}<span>${esc(m.name)}</span>
                  ${m.host ? `<span class="ol-badge subtle">${t('ol_sessions_host_badge')}</span>` : ''}
                  ${m.self ? `<span class="ol-badge subtle">${t('ol_sessions_you')}</span>` : ''}</li>`
              )
              .join('')}
          </ul>
          ${room.role === 'host' && room.members.length < 2 ? `<p class="ol-muted">${t('ol_sessions_waiting')}</p>` : ''}
        </div>
        <div>
          ${room.automatic.length ? `<h3 class="ol-sub">${t('ol_sessions_auto')}</h3>${stepList(room.automatic, 'ol-done-list')}` : ''}
          ${room.steps.length ? `<h3 class="ol-sub">${t('ol_sessions_todo')}</h3>${stepList(room.steps, 'ol-todo-list')}` : ''}
        </div>
      </div>
    </section>`;
}

export function mountSessionsPage(host: HTMLElement): () => void {
  return mountLive(host, (view) => {
    const rooms = (view?.friends || []).filter((f) => f.presence?.room);
    if (!connected(view) && !view?.room && !rooms.length) {
      host.innerHTML = notConnectedBlock(view);
      bindWizard(host);
      return;
    }
    // Keep a scroll/focus-friendly update: skip re-render when nothing visible changed.
    const signature = JSON.stringify([view?.room, rooms.map((f) => [f.id, f.presence?.room]), view?.tailscale.stage]);
    if (host.dataset.sig === signature) return;
    host.dataset.sig = signature;
    host.innerHTML = `
      ${view?.room ? `<h3 class="ol-group-title">${t('ol_sessions_my_room')}</h3>${myRoomCard(view.room)}` : ''}
      <h3 class="ol-group-title">${t('ol_sessions_friends_rooms')} <span>${rooms.length}</span></h3>
      ${rooms.length ? `<div class="ol-friend-list">${rooms.map(friendCard).join('')}</div>` : `<p class="ol-empty">${t('ol_sessions_none')}</p>`}`;
    bindCopy(host);
    bindJoin(host, view);
    host.querySelector('[data-act="leave"]')?.addEventListener('click', async () => {
      sfx.play('click');
      await onlineApi().leave();
      toast(t('ol_left'), 'info', 2500);
    });
  });
}

// ------------------------------------------------------------------ Invites

export function openInviteModal(initial: OnlineMode = 'rede') {
  const view = getOnline();
  let kind: OnlineMode = initial;
  const hasCred = !!view?.credential.saved;
  const modal = openModal(`<div class="ol-invite"></div>`, { width: 520, label: t('ol_invite_title') });
  const root = modal.window.querySelector<HTMLElement>('.ol-invite')!;
  const render = (link?: string) => {
    const device = view?.tailscale.deviceName || t('ol_this_pc');
    root.innerHTML = `
      <h3 class="modal-title">${t('ol_invite_title')}</h3>
      <p class="modal-desc">${t('ol_invite_choose')}</p>
      <div class="ol-mode-pick">
        ${(['rede', 'sala'] as OnlineMode[])
          .map(
            (m) => `<button class="ol-mode ${kind === m ? 'active' : ''}" data-kind="${m}" aria-pressed="${kind === m}">
              <strong>${t(m === 'rede' ? 'ol_mode_rede' : 'ol_mode_sala')}</strong>
              <small>${t(m === 'rede' ? 'ol_mode_rede_sub' : 'ol_mode_sala_sub')}</small>
            </button>`
          )
          .join('')}
      </div>
      ${
        link
          ? `<p class="ol-muted">${t('ol_invite_link')}</p>${copyButtons({ key: '', copy: [{ labelKey: 'ol_invite_title', value: link }] })}`
          : hasCred
          ? ''
          : `<h4 class="ol-sub">${t('ol_invite_manual_title')}</h4>
             <ol class="ol-todo-list">
               ${(kind === 'rede' ? ['ol_invite_manual_rede_1', 'ol_invite_manual_rede_2', 'ol_invite_manual_rede_3'] : ['ol_invite_manual_sala_1', 'ol_invite_manual_sala_2', 'ol_invite_manual_sala_3'])
                 .map((k) => `<li><span>${esc(t(k, { device }))}</span></li>`)
                 .join('')}
             </ol>
             <p class="ol-note">${t('ol_wiz_own_account')}</p>
             <p class="ol-muted">${t('ol_invite_api_hint')}</p>`
      }
      <div class="modal-actions">
        <button class="btn-secondary plate-button" data-action="cancel">${esc(t('close'))}</button>
        ${
          hasCred
            ? `<button class="btn-primary plate-button" data-action="generate" data-autofocus>${t('ol_invite_generate')}</button>`
            : `<button class="btn-primary plate-button" data-action="admin" data-autofocus>${t(kind === 'rede' ? 'ol_invite_open_users' : 'ol_invite_open_machines')}</button>`
        }
      </div>`;
    bindCopy(root);
    root.querySelectorAll<HTMLElement>('[data-kind]').forEach((b) =>
      b.addEventListener('click', () => {
        sfx.play('toggle');
        kind = b.dataset.kind as OnlineMode;
        render();
      })
    );
    root.querySelector('[data-action="cancel"]')?.addEventListener('click', () => modal.close());
    root.querySelector('[data-action="admin"]')?.addEventListener('click', () => onlineApi().openAdmin(kind === 'rede' ? 'users' : 'machines'));
    root.querySelector<HTMLButtonElement>('[data-action="generate"]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      const res = await onlineApi().invite(kind);
      btn.disabled = false;
      if (res?.ok) {
        sfx.play('confirm');
        render(res.url);
      } else toast(errText(res?.code || 'api', res?.detail), 'error');
    });
  };
  render();
}

// ------------------------------------------------------------------ Settings › Online

function supportTable(): string {
  const rows = Object.entries(ONLINE_SUPPORT)
    .filter(([c]) => c !== 'Wii')
    .map(
      ([c, s]) => `<tr>
        <td>${esc(c === 'GameCube' ? 'GameCube / Wii' : CONSOLE_NAMES[c] || c)}</td>
        <td>${esc(s.emulator)}${s.experimental ? ` <span class="ol-badge warn">${t('ol_experimental')}</span>` : ''}</td>
        <td class="ol-yes">✓</td>
        <td class="${s.sala ? 'ol-yes' : 'ol-no'}">${s.sala ? '✓' : '—'}</td>
      </tr>`
    )
    .join('');
  return `<table class="ol-table">
    <thead><tr><th>${t('ol_support_head_console')}</th><th>${t('ol_support_head_emulator')}</th><th>${t('ol_mode_rede')}</th><th>${t('ol_mode_sala')}</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

function renderTestResult(res: RoomTestResult | null, running: boolean): string {
  if (running) return `<p class="ol-muted">${t('ol_test_running')}</p>`;
  if (!res) return '';
  return `<div class="ol-test ${res.ok ? 'ok' : 'fail'}">
    <strong>${res.ok ? t('ol_test_ok') : t('ol_test_fail')}</strong>
    <ul>${res.steps
      .map((s) => `<li class="${s.ok ? 'ok' : 'fail'}"><span class="ol-check">${s.ok ? '✓' : '✗'}</span>${esc(t(s.key, s.params))}${s.detail ? `<small>${esc(s.detail)}</small>` : ''}</li>`)
      .join('')}</ul></div>`;
}

let lastTest: RoomTestResult | null = null;
let testRunning = false;

export function mountOnlineSettings(host: HTMLElement): () => void {
  return mountLive(host, (view) => {
    // Do not wipe what the user is typing in the credential field.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && host.contains(active) && active.id === 'olCredInput' && active.value) return;
    const cred = view?.credential;
    const expired = cred?.expires ? Date.parse(cred.expires) < Date.now() : false;
    const edenCli = !!(store.get().settings as any).edenCliJoin;
    host.innerHTML = `
      ${renderWizard(view)}

      <div class="settings-section-header">${t('ol_modes_title')}</div>
      <div class="ol-mode-pick static">
        <div class="ol-mode"><strong>${t('ol_mode_rede')}</strong><small>${t('ol_mode_rede_sub')}</small></div>
        <div class="ol-mode"><strong>${t('ol_mode_sala')}</strong><small>${t('ol_mode_sala_sub')}</small></div>
      </div>
      ${supportTable()}

      <div class="settings-section-header">${t('ol_invites_title')}</div>
      <div class="settings-clean-group">
        <div class="settings-clean-row ol-wrap">
          <div>
            <div class="settings-label">${t('ol_cred_title')}</div>
            <div class="settings-sublabel">${t('ol_cred_sub')}</div>
            ${
              cred?.saved
                ? `<div class="ol-cred-state ${expired ? 'bad' : ''}">${t('ol_cred_saved')} · ${esc(
                    expired ? t('ol_cred_expired', { date: formatDate(cred.expires) }) : cred.expires ? t('ol_cred_expires', { date: formatDate(cred.expires) }) : t('ol_cred_expires_unknown')
                  )}</div>`
                : ''
            }
          </div>
          <div class="ol-cred-actions">
            ${
              cred?.saved
                ? `<button class="btn-secondary plate-button" data-act="cred-remove">${t('ol_cred_remove')}</button>`
                : `<input type="password" id="olCredInput" class="cloud-input" placeholder="${esc(t('ol_cred_placeholder'))}" autocomplete="off" spellcheck="false" maxlength="200" ${cred && !cred.encryptionAvailable ? 'disabled' : ''}>
                   <button class="btn-primary plate-button" data-act="cred-save">${t('ol_cred_save')}</button>`
            }
            <button class="btn-secondary plate-button" data-act="cred-keys">${t('ol_cred_open_keys')}</button>
          </div>
        </div>
        <div class="settings-clean-row">
          <div>
            <div class="settings-label">${t('ol_invite_title')}</div>
            <div class="settings-sublabel">${cred?.saved ? t('ol_invite_link') : t('ol_invite_api_hint')}</div>
          </div>
          <button class="btn-primary plate-button" data-act="invite">${t('ol_friends_invite')}</button>
        </div>
      </div>

      <div class="settings-section-header">${t('ol_test_title')}</div>
      <div class="settings-clean-group">
        <div class="settings-clean-row ol-wrap">
          <div>
            <div class="settings-label">${t('ol_test_title')}</div>
            <div class="settings-sublabel">${t('ol_test_sub')}</div>
          </div>
          <button class="btn-primary plate-button" data-act="test" ${testRunning ? 'disabled' : ''}>${t('ol_test_btn')}</button>
        </div>
        <div class="ol-test-host">${renderTestResult(lastTest, testRunning)}</div>
      </div>

      <div class="settings-section-header">${t('ol_privacy_title')}</div>
      <div class="settings-clean-group">
        <label class="settings-clean-row">
          <div>
            <div class="settings-label">${t('share_last_game')}</div>
            <div class="settings-sublabel">${t('share_last_game_sub')}</div>
          </div>
          <span class="clean-switch"><input type="checkbox" id="olShareGame" ${store.get().settings.shareLastGame !== false ? 'checked' : ''}><span class="slider"></span></span>
        </label>
      </div>

      <div class="settings-section-header">${t('ol_eden_title')}</div>
      <div class="settings-clean-group">
        <label class="settings-clean-row">
          <div>
            <div class="settings-label">${t('ol_eden_cli')} <span class="ol-badge warn">${t('ol_experimental')}</span></div>
            <div class="settings-sublabel">${t('ol_eden_cli_sub')}</div>
          </div>
          <span class="clean-switch"><input type="checkbox" id="olEdenCli" ${edenCli ? 'checked' : ''}><span class="slider"></span></span>
        </label>
      </div>`;
    bindWizard(host);
    const api = onlineApi();
    host.querySelector('[data-act="cred-keys"]')?.addEventListener('click', () => api.openAdmin('keys'));
    host.querySelector('[data-act="invite"]')?.addEventListener('click', () => openInviteModal());
    host.querySelector('[data-act="cred-remove"]')?.addEventListener('click', async () => {
      await api.clearCredential();
      toast(t('ol_cred_removed'), 'info', 2500);
    });
    const save = async () => {
      const input = host.querySelector<HTMLInputElement>('#olCredInput');
      if (!input?.value.trim()) return;
      const value = input.value;
      input.value = '';
      const res = await api.saveCredential(value);
      if (res?.ok) {
        sfx.play('confirm');
        toast(t('ol_cred_saved_toast'), 'success');
      } else toast(errText(res?.code || 'api', res?.detail), 'error');
      setOnline(await api.getState());
    };
    host.querySelector('[data-act="cred-save"]')?.addEventListener('click', save);
    host.querySelector('#olCredInput')?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') save();
    });
    host.querySelector('[data-act="test"]')?.addEventListener('click', async () => {
      sfx.play('click');
      testRunning = true;
      lastTest = null;
      setOnline(getOnline());
      try {
        lastTest = await api.testRoom();
      } finally {
        testRunning = false;
      }
      sfx.play(lastTest?.ok ? 'confirm' : 'pop');
      setOnline(await api.getState());
    });
    host.querySelector<HTMLInputElement>('#olShareGame')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      sfx.play('toggle');
      await (window as any).emufii.config.updateSettings({ shareLastGame: checked });
      store.set({ settings: { ...store.get().settings, shareLastGame: checked } as any });
    });
    host.querySelector<HTMLInputElement>('#olEdenCli')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      sfx.play('toggle');
      await (window as any).emufii.config.updateSettings({ edenCliJoin: checked });
      store.set({ settings: { ...store.get().settings, edenCliJoin: checked } as any });
    });
  });
}

// ------------------------------------------------------------------ Host & Join

export function openHostDialog(rom: Rom) {
  const view = getOnline();
  const support = onlineSupportFor(rom.console);
  const title = titleFor(rom);
  let mode: OnlineMode = 'rede';
  const modal = openModal(`<div class="ol-host"></div>`, { width: 540, label: t('ol_host_title', { game: title }) });
  const root = modal.window.querySelector<HTMLElement>('.ol-host')!;
  const render = () => {
    const ok = !!support && connected(getOnline());
    root.innerHTML = `
      <h3 class="modal-title">${esc(t('ol_host_title', { game: title }))}</h3>
      ${
        !support
          ? `<p class="ol-error">${t('ol_host_unsupported')}</p>`
          : `<div class="ol-mode-pick">
              ${(['rede', 'sala'] as OnlineMode[])
                .map((m) => {
                  const disabled = m === 'sala' && !support.sala;
                  return `<button class="ol-mode ${mode === m ? 'active' : ''}" data-mode="${m}" aria-pressed="${mode === m}" ${disabled ? 'disabled' : ''}>
                    <strong>${t(m === 'rede' ? 'ol_mode_rede' : 'ol_mode_sala')}</strong>
                    <small>${disabled ? esc(t('ol_mode_sala_no', { emulator: support.emulator })) : t(m === 'rede' ? 'ol_mode_rede_sub' : 'ol_mode_sala_sub')}</small>
                  </button>`;
                })
                .join('')}
            </div>
            <p class="ol-muted">${rom.console === 'Switch' ? t('ol_host_eden_note') : esc(t('ol_host_other_note', { emulator: support.emulator }))}</p>`
      }
      ${support && !connected(getOnline()) ? renderWizard(getOnline(), { compact: true }) : ''}
      <div class="modal-actions">
        <button class="btn-secondary plate-button" data-action="cancel">${esc(t('cancel'))}</button>
        <button class="btn-primary plate-button" data-action="ok" ${ok ? 'data-autofocus' : 'disabled'}>${t('ol_host_btn')}</button>
      </div>`;
    bindWizard(root);
    root.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        sfx.play('toggle');
        mode = b.dataset.mode as OnlineMode;
        render();
      })
    );
    root.querySelector('[data-action="cancel"]')?.addEventListener('click', () => modal.close());
    root.querySelector<HTMLButtonElement>('[data-action="ok"]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.disabled = true;
      const res = await onlineApi().host({
        romPath: rom.filePath,
        console: rom.console,
        title,
        titleId: rom.titleId || rom.productCode || null,
        discId: rom.discId || rom.titleId || null,
        ps2ElfCrc: rom.ps2ElfCrc || null,
        mode,
      });
      if (res?.ok) {
        sfx.play('confirm');
        modal.close();
        toast(t('ol_host_started', { game: title }), 'success');
        store.navigate('sessions');
      } else {
        btn.disabled = false;
        sfx.play('pop');
        toast(errText(res?.code || 'unexpected', res?.detail), 'error');
      }
    });
  };
  render();
  // Follow Tailscale while the dialog is open (e.g. the user signs in from it); it unsubscribes once closed.
  let lastStage = view?.tailscale.stage;
  mountLive(root, (v) => {
    if (v?.tailscale.stage !== lastStage) {
      lastStage = v?.tailscale.stage;
      render();
    }
  });
}

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** The local copy of the host's game: same title ID first, then the same (normalized) title. */
export function findLocalRom(game: { title: string; console: string; titleId?: string | null }): Rom | null {
  const roms = (store.get().roms || []) as Rom[];
  const same = roms.filter((r) => r.console === game.console);
  const id = (game.titleId || '').toUpperCase();
  if (id) {
    const byId = same.find((r) => (r.titleId || r.productCode || '').toUpperCase() === id);
    if (byId) return byId;
  }
  const want = normalize(game.title);
  return (
    same.find((r) => normalize(titleFor(r)) === want || normalize(r.displayName) === want) ||
    same.find((r) => want.length >= 4 && (normalize(titleFor(r)).includes(want) || want.includes(normalize(titleFor(r))))) ||
    null
  );
}

export async function joinFriend(f: FriendView) {
  const room = f.presence?.room;
  if (!room) return;
  let rom = findLocalRom(room.game);
  let romPath = rom?.filePath || null;
  if (!romPath) {
    romPath = await pickRomFor(room.game.title);
    if (!romPath) return;
  }
  toast(t('ol_joining', { name: f.presence!.name }), 'info', 2500);
  const res = await onlineApi().join({
    friendId: f.id,
    romPath,
    console: room.console,
    title: rom ? titleFor(rom) : room.game.title,
    titleId: rom?.titleId || rom?.productCode || room.game.titleId || null,
    discId: rom?.discId || rom?.titleId || null,
    ps2ElfCrc: rom?.ps2ElfCrc || null,
  });
  if (res?.ok) {
    sfx.play('confirm');
    toast(t('ol_joined', { name: f.presence!.name }), 'success');
    store.navigate('sessions');
  } else {
    sfx.play('pop');
    toast(errText(res?.code || 'unexpected', res?.detail), 'error');
  }
}

function pickRomFor(title: string): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const modal = openModal(
      `<h3 class="modal-title">${esc(t('ol_join_pick_title', { game: title }))}</h3>
       <p class="modal-desc">${t('ol_join_pick_body')}</p>
       <div class="modal-actions">
         <button class="btn-secondary plate-button" data-action="cancel">${esc(t('cancel'))}</button>
         <button class="btn-primary plate-button" data-action="ok" data-autofocus>${t('ol_join_pick_btn')}</button>
       </div>`,
      { width: 440, onClose: () => resolve(result) }
    );
    modal.window.querySelector('[data-action="cancel"]')?.addEventListener('click', () => modal.close());
    modal.window.querySelector('[data-action="ok"]')?.addEventListener('click', async () => {
      result = (await (window as any).emufii.dialog.selectRomFile()) || null;
      modal.close();
    });
  });
}

/** Friends hosting a room for this game: same console, then the same title ID or (normalized) title. */
export function roomsForGame(view: OnlineView | null, game: { title: string; console: string; titleId?: string | null }): FriendView[] {
  const id = (game.titleId || '').toUpperCase();
  const want = normalize(game.title);
  return (view?.friends || []).filter((f) => {
    const r = f.presence?.room;
    if (!r || r.console !== game.console) return false;
    return (id && (r.game.titleId || '').toUpperCase() === id) || normalize(r.game.title) === want;
  });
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

/** Rooms friends are hosting for this game (Information sheet). */
export function mountGameRooms(host: HTMLElement, game: { title: string; console: string; titleId?: string | null }): () => void {
  return mountLive(host, (view) => {
    const rooms = roomsForGame(view, game);
    const sig = JSON.stringify(rooms.map((f) => [f.id, f.presence?.room]));
    if (host.dataset.sig === sig) return;
    host.dataset.sig = sig;
    host.innerHTML = rooms.length
      ? `<div class="ol-friend-list">${rooms.map(friendCard).join('')}</div>`
      : `<p class="ol-muted">${t('ol_game_online_none')}</p>`;
    bindJoin(host, view);
  });
}
