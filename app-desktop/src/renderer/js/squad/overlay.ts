// Everything the squad shows on top of any screen (docs/design-squad/SquadConvite and SquadJogar): invitation,
// requests to come in, countdown, what stopped a game, "Sair de X?" and "Salve no jogo antes de sair". One layer, one
// thing at a time, the most urgent first.
import type { SquadView } from '../../../shared/squadView.js';
import { memberOf, type Problem, type SquadState } from '../../../shared/squad.js';
import { capabilityOf, playsOnHost } from '../../../shared/players.js';
import { STEAM_TOOL } from '../../../shared/steam.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';
import { toast } from '../toast.js';
import { sfx } from '../sfx.js';
import { nav, type PadButton } from '../navigation.js';
import { act, getSquad, isLeader, listNames, meMember, nameOf, namesOf, onSquad, versionText } from './store.js';
import { crown, face, pictureOf } from './parts.js';
import { isViewer, openParsec, openToolPage, screenRound } from './steam.js';
import { store } from '../state.js';

interface Card {
  /** Same key: same dialog, keep the focus. */
  key: string;
  role: 'dialog' | 'alertdialog' | 'status';
  label: string;
  cls?: string;
  html: string;
  /** What Ⓑ / Esc does. */
  escape?: string;
}

let layer: HTMLElement | null = null;
let shown: Card | null = null;
let unhook: (() => void) | null = null;
let returnFocus: HTMLElement | null = null;
let exitOpen = false;
let hiddenProblem = '';

const btn = (a: string, text: string, cls = '', focus = false) => `<button class="sq-btn ${cls}" data-sq="${esc(a)}" ${focus ? 'data-autofocus' : ''}>${esc(text)}</button>`;
const faces = (ids: string[], size = 34) => `<div class="sq-faces">${ids.map((id) => face(nameOf(id), size, { picture: pictureOf(id) })).join('')}</div>`;
const emulatorOf = (console: string) => capabilityOf(console).emulator || 'emulador';

function askCard(v: SquadView): Card | null {
  if (!v.ask) return null;
  return {
    key: `save:${v.ask.title}`,
    role: 'alertdialog',
    label: t('sq_save_title'),
    cls: 'warn',
    html: `<h2>${esc(t('sq_save_title'))}</h2>
      <p>${esc(t(v.ask.why === 'failed' ? 'sq_save_failed' : 'sq_save_none', { emulator: v.ask.emulator }))}</p>
      <div class="sq-row">${btn('save-back', t('sq_save_back'), '', true)}${btn('save-done', t('sq_save_done'), 'main')}</div>
      <small>${esc(t('sq_save_hint'))}</small>`,
  };
}

/** Someone's yes before Capivarii downloads a program or closes Steam, and then what it is doing. */
function steamCard(v: SquadView): Card | null {
  const s = v.steamSetup;
  if (!s) return null;
  if (s.stage) {
    const label = t('sm_setup_title');
    return { key: 'steam:doing', role: 'dialog', label, cls: 'count', escape: 'cancel', html: `<h2>${esc(label)}</h2><div class="sq-spin"></div><p>${esc(t(`sm_stage_${s.stage}`))}</p>${btn('cancel', t('sq_cancel'), '', true)}` };
  }
  const items = [
    s.needs.tool ? `<li><strong>${esc(t('sm_need_tool', { tool: STEAM_TOOL.name }))}</strong><span>${esc(t('sm_need_tool_sub', { by: STEAM_TOOL.by }))}</span></li>` : '',
    s.needs.shortcuts ? `<li><strong>${esc(t('sm_need_list'))}</strong><span>${esc(t(s.needs.restart ? 'sm_need_restart' : 'sm_need_list_sub'))}</span></li>` : '',
  ];
  return {
    key: 'steam:ask',
    role: 'alertdialog',
    label: t('sm_setup_title'),
    cls: 'accent',
    escape: 'steam-no',
    html: `<h2>${esc(t('sm_setup_title'))}</h2><p>${esc(t('sm_setup_sub', { title: s.title }))}</p>
      <ul class="sm-needs">${items.join('')}</ul>
      <small>${esc(t('sm_whole_screen'))}</small>
      <div class="sq-row">${btn('steam-yes', t('sm_setup_yes'), 'main grow', true)}${btn('steam-no', t('sq_cancel'))}</div>
      ${s.needs.tool ? btn('tool-page', t('sm_tool_page'), 'ghost') : ''}`,
  };
}

const big = (a: string, title: string, sub: string, cls = '', focus = false) =>
  `<button class="sq-big ${cls}" data-sq="${a}" ${focus ? 'data-autofocus' : ''}><strong>${esc(title)}</strong><span>${esc(sub)}</span></button>`;

/** Leaving a game that runs on one person's PC: what closes, and for whom. */
function screenExitCard(v: SquadView): Card | null {
  const r = screenRound(v);
  if (!r) return null;
  const host = r.host === v.me;
  const title = t('sq_exit_title', { title: r.game.title });
  return {
    key: 'exit',
    role: 'dialog',
    label: title,
    escape: host ? 'back-to-game' : 'exit-close',
    html: `<h2>${esc(title)}</h2>
      ${isLeader(v) ? big('exit-all', t('sq_exit_all'), t('sm_exit_all_sub', { name: nameOf(r.host) }), 'main') : ''}
      ${host ? (isLeader(v) ? '' : big('exit-alone', t('sq_exit'), t('sm_exit_host_sub'), 'main')) : big('exit-alone', t('sq_exit_alone'), t('sq_exit_alone_sub'), isLeader(v) ? '' : 'main')}
      ${host ? btn('back-to-game', t('sq_back_game'), 'ghost', true) : btn('exit-close', t('sq_cancel'), 'ghost', true)}
      ${host || isLeader(v) ? `<small>${esc(t('sq_exit_nosave', { emulator: emulatorOf(r.game.console) }))}</small>` : ''}`,
  };
}

function exitCard(v: SquadView): Card | null {
  if (!exitOpen) return null;
  if (screenRound(v)) return screenExitCard(v);
  if (!v.playing) return null;
  const round = v.state?.round;
  const together = !!round && round.phase === 'playing' && round.players.includes(v.me) && !round.out.includes(v.me);
  const save = t(v.playing.save === 'state' ? 'sq_exit_save' : 'sq_exit_nosave', { emulator: emulatorOf(v.playing.console) });
  return {
    key: 'exit',
    role: 'dialog',
    label: t('sq_exit_title', { title: v.playing.title }),
    escape: 'back-to-game',
    html: `<h2>${esc(t('sq_exit_title', { title: v.playing.title }))}</h2>
      ${together && isLeader(v) ? big('exit-all', t('sq_exit_all'), t('sq_exit_all_sub'), 'main') : ''}
      ${together ? big('exit-alone', t('sq_exit_alone'), t('sq_exit_alone_sub')) : big('exit-alone', t('sq_exit'), save, 'main')}
      ${btn('back-to-game', t('sq_back_game'), 'ghost', true)}
      ${together ? `<small>${esc(save)}</small>` : ''}`,
  };
}

function roundCard(v: SquadView): Card | null {
  const s = v.state;
  const r = s?.round;
  if (!s || !r) return null;
  const mine = r.players.includes(v.me) && !r.out.includes(v.me);
  const title = r.game.title;
  const onHost = playsOnHost(r.game.console);
  if (r.phase === 'waiting') {
    const slow = (onHost ? [r.host] : r.players)
      .map((id) => ({ id, copy: s.reports[id]?.games[r.game.key] }))
      .filter((x) => x.copy && (x.copy.emulator === 'downloading' || x.copy.emulator === 'missing'));
    return {
      key: `round:${r.id}`,
      role: 'dialog',
      label: t('sq_wait_title', { title }),
      escape: 'cancel',
      html: `<h2>${esc(t('sq_wait_title', { title }))}</h2>
        ${
          slow.length
            ? slow
                .map(
                  ({ id, copy }) => `<div class="sq-dl"><strong>${esc(t('sq_wait_dl', { name: nameOf(id), emulator: emulatorOf(r.game.console), percent: copy!.percent }))}</strong>
                    <div class="sq-bar"><span style="width:${copy!.percent}%"></span></div></div>`
                )
                .join('') + `<small>${esc(t('sq_wait_sub'))}</small>`
            : `<p>${esc(onHost ? t('sm_wait', { name: nameOf(r.host) }) : t('sq_wait_check'))}</p>`
        }
        <div class="sq-row">${btn('cancel', t('sq_cancel'), '', true)}</div>`,
    };
  }
  if (r.phase === 'countdown') {
    const out = r.without.includes(v.me);
    return {
      key: `round:${r.id}`,
      role: 'dialog',
      label: `${t('sq_opening', { name: nameOf(r.by) })} ${title}`,
      cls: 'count',
      escape: 'cancel',
      html: `<span class="sq-lead">${esc(t('sq_opening', { name: nameOf(r.by) }))}</span>
        <strong class="sq-game">${esc(title)}</strong>
        <span class="sq-num" aria-live="assertive">${r.left > 0 ? r.left : esc(t('sq_go'))}</span>
        ${faces(r.players)}
        <small>${esc(out ? t('sq_count_without', { why: onHost ? t('sm_without') : t('sq_p_missing_me', { title }) }) : onHost ? t('sm_count_sub', { name: nameOf(r.host) }) : t('sq_count_sub'))}</small>
        ${btn('cancel', t('sq_cancel'), '', true)}`,
    };
  }
  if (!mine) return null;
  if (r.phase === 'closing') {
    return { key: `closing:${r.id}`, role: 'status', label: t('sq_closing', { title }), html: `<h2>${esc(t('sq_closing', { title }))}</h2><div class="sq-spin"></div><small>${esc(t('sq_closing_sub'))}</small>`, cls: 'count' };
  }
  // The countdown ended: until this PC's game is on the screen (or failed), say what is going on.
  if (v.screen?.stage === 'open' || v.screen?.stage === 'failed') return null;
  const host = r.host === v.me;
  if (onHost && r.phase === 'playing') return null;
  const sub = onHost ? t(host ? 'sm_launching_host' : 'sm_launching', { name: nameOf(r.host) }) : host ? t('sq_launching_host') : t(r.phase === 'playing' ? 'sq_entering' : 'sq_launching_guest', { name: nameOf(r.host) });
  return { key: `launch:${r.id}`, role: 'status', label: t('sq_launching', { title }), cls: 'count', html: `<h2>${esc(t('sq_launching', { title }))}</h2><div class="sq-spin"></div><small>${esc(sub)}</small>` };
}

function inviteCard(v: SquadView): Card | null {
  const i = v.invites[0];
  if (!i) return null;
  const there = i.names.length ? t(i.names.length === 1 ? 'sq_inv_one' : 'sq_inv_many', { names: listNames(i.names), n: i.count }) : t('sq_inv_alone');
  return {
    key: `invite:${i.squad}`,
    role: 'alertdialog',
    label: t('sq_inv_title', { name: i.leader }),
    cls: 'accent',
    escape: `decline:${i.squad}`,
    html: `<div class="sq-who">${face(i.leader, 60, { leader: true })}<div><h3>${esc(t('sq_inv_title', { name: i.leader }))}</h3><span>${esc(there)}</span></div></div>
      <p>${esc(t('sq_inv_body'))}</p>
      <div class="sq-row">${btn(`accept:${i.squad}`, t('sq_inv_yes'), 'main grow', true)}${btn(`decline:${i.squad}`, t('sq_inv_no'))}</div>`,
  };
}

function askingCard(v: SquadView): Card | null {
  const a = isLeader(v) ? v.state!.asking[0] : null;
  if (!a) return null;
  return {
    key: `asking:${a.id}`,
    role: 'alertdialog',
    label: t('sq_ask_title', { name: a.name }),
    cls: 'accent',
    escape: `answer-no:${a.id}`,
    html: `<div class="sq-who">${face(a.name, 60)}<div><h3>${esc(t('sq_ask_title', { name: a.name }))}</h3></div></div>
      <div class="sq-row">${btn(`answer-yes:${a.id}`, t('sq_ask_yes'), 'main grow', true)}${btn(`answer-no:${a.id}`, t('sq_inv_no'))}</div>`,
  };
}

function problemText(p: Problem, v: SquadView): { title: string; body: string; extra?: string; without?: string[] } {
  const names = namesOf(p.who);
  const many = p.who.length > 1;
  const title = p.game.title;
  const emulator = emulatorOf(p.game.console);
  const me = p.who.includes(v.me);
  switch (p.kind) {
    case 'missing':
      return me
        ? { title: t('sq_p_missing_me', { title }), body: t('sq_p_missing_me_body') }
        : { title: t(many ? 'sq_p_missing_n' : 'sq_p_missing', { names, title }), body: t('sq_p_missing_body'), without: p.who };
    case 'version':
      return {
        title: t('sq_p_version', { title }),
        body: t(many ? 'sq_p_version_body_n' : 'sq_p_version_body', { names }),
        extra: `<ul class="sq-groups">${(p.groups || []).map((g, i) => `<li class="${i ? 'odd' : ''}">${esc(`${g.who.map(nameOf).join(', ')} · ${versionText(g, p.groups!)}`)}</li>`).join('')}</ul>`,
        without: p.who,
      };
    case 'emulator':
      return p.detail === 'no-answer'
        ? { title: t('sq_p_noanswer', { names }), body: t('sq_p_noanswer_body'), without: p.who }
        : { title: t('sq_p_emulator', { names, emulator }), body: t(p.game.console === 'Switch' && !navigator.userAgent.includes('Linux') ? 'sq_p_emulator_switch' : 'sq_p_emulator_body'), without: p.who };
    case 'guests':
      return { title: t('sq_p_guests', { emulator, names }), body: t(capabilityOf(p.game.console).guests === 'duo' ? 'sq_p_guests_duo' : 'sq_p_guests_body'), without: p.who };
    case 'too-many':
      return { title: t('sq_p_max', { max: p.max || 0, title }), body: t('sq_p_max_body') };
    case 'steam':
      return { title: t(me ? 'sm_p_steam_me' : 'sm_p_steam', { names }), body: t('sm_p_steam_body') };
    case 'no-host':
      return { title: t('sq_p_nohost'), body: t(playsOnHost(p.game.console) ? 'sm_warn_nohost' : 'sq_p_nohost_body') };
    case 'launch':
      return { title: t('sq_p_launch', { names }), body: failureText(p.detail || '') };
    default:
      return { title: t('sq_p_solo', { title }), body: '' };
  }
}

function failureText(code: string): string {
  for (const key of [`sm_fail_${code}`, `online_err_${code}`]) if (t(key) !== key) return t(key);
  return t('sq_err_other');
}

function problemCard(v: SquadView): Card | null {
  const p = v.state?.problem;
  if (!p || p.kind === 'canceled' || p.id === hiddenProblem) return null;
  const lead = isLeader(v);
  const x = problemText(p, v);
  const without = (x.without || []).filter((id) => id !== v.me && memberOf(v.state, id));
  const canSkip = lead && without.length > 0 && without.length === (x.without || []).length;
  // The person who has to do something, and the leader, see it highlighted.
  const mine = lead || p.who.includes(v.me);
  return {
    key: `problem:${p.id}`,
    role: 'alertdialog',
    label: x.title,
    cls: mine ? 'warn' : '',
    escape: lead ? 'dismiss' : `hide:${p.id}`,
    html: `<h3>${esc(x.title)}</h3>${x.extra || ''}${x.body ? `<p>${esc(x.body)}</p>` : ''}
      <div class="sq-row">
        ${canSkip ? btn('without', t('sq_without', { names: listNames(without.map(nameOf)) }), 'main grow', true) : ''}
        ${lead ? btn('dismiss', t('sq_other'), canSkip ? '' : 'main', !canSkip) : btn(`hide:${p.id}`, t('sq_ok'), 'main', true)}
      </div>
      ${p.kind === 'launch' && playsOnHost(p.game.console) ? btn('parsec', t('sm_plan_b'), 'ghost') : ''}`,
  };
}

function pick(v: SquadView): Card | null {
  return askCard(v) || steamCard(v) || exitCard(v) || roundCard(v) || inviteCard(v) || askingCard(v) || problemCard(v);
}

// ------------------------------------------------------------------ the layer

async function run(action: string) {
  const [name, arg] = action.split(/:(.*)/s);
  const v = getSquad();
  if (!v) return;
  sfx.synth(/^(decline|hide|dismiss|cancel|answer-no|back|steam-no|exit-close)/.test(name) ? 'back' : 'enter');
  switch (name) {
    case 'accept':
      if ((await act({ type: 'accept', squad: arg })) && ['friends', 'settings'].includes(store.get().currentScreen)) store.navigate('home');
      return;
    case 'decline':
      return void act({ type: 'decline', squad: arg });
    case 'answer-yes':
    case 'answer-no':
      return void act({ type: 'answer', id: arg, ok: name === 'answer-yes' });
    case 'cancel':
      return void act({ type: 'cancel' });
    case 'dismiss':
      return void act({ type: 'dismiss-problem' });
    case 'hide':
      hiddenProblem = arg;
      return render();
    case 'without': {
      const p = v.state?.problem;
      const before = v.state?.round ? [] : lastWithout;
      if (p) {
        lastWithout = [...new Set([...before, ...p.who])];
        void act({ type: 'open', key: p.game.key, without: lastWithout });
      }
      return;
    }
    case 'steam-yes':
    case 'steam-no':
      return void act({ type: 'steam-setup', ok: name === 'steam-yes' });
    case 'tool-page':
      return openToolPage();
    case 'parsec':
      hiddenProblem = v.state?.problem?.id || '';
      render();
      return openParsec();
    case 'exit-close':
      exitOpen = false;
      return render();
    case 'exit-all':
    case 'exit-alone':
      exitOpen = false;
      render();
      return void act({ type: name });
    case 'back-to-game':
      exitOpen = false;
      render();
      return void act({ type: 'back-to-game' });
    case 'save-back':
      return void act({ type: 'back-to-game' });
    case 'save-done':
      return void act({ type: 'answer-save', ok: true });
  }
}

/** "Abrir sem X" and then "Abrir sem Y" leaves both out. A new attempt from the vote starts over. */
let lastWithout: string[] = [];
export function openVoted(key: string) {
  lastWithout = [];
  hiddenProblem = '';
  void act({ type: 'open', key });
}

function press(b: PadButton): boolean {
  if (!layer) return false;
  if (b === 'B') {
    if (shown?.escape) void run(shown.escape);
    return true;
  }
  return b === '+' || b === '-' || b === 'X' || b === 'Y'; // A and the arrows: the usual focus navigation
}

function onKey(e: KeyboardEvent) {
  if (!layer) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (shown?.escape) void run(shown.escape);
  } else if (e.key === 'Tab') {
    const items = Array.from(layer.querySelectorAll<HTMLElement>('button'));
    if (!items.length) return e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    e.stopImmediatePropagation();
    items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
  }
}

function render() {
  const v = getSquad();
  const card = v ? pick(v) : null;
  if (!card) {
    if (!layer) return;
    const old = layer;
    layer = null;
    shown = null;
    unhook?.();
    unhook = null;
    old.classList.add('leaving');
    old.inert = true;
    setTimeout(() => old.remove(), 160);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    return;
  }
  const same = shown?.key === card.key;
  if (same && shown!.html === card.html) return;
  if (!layer) {
    returnFocus = document.activeElement as HTMLElement | null;
    layer = document.createElement('div');
    layer.className = 'modal-backdrop squad-layer';
    layer.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-sq]')?.dataset.sq;
      if (a) void run(a);
    });
    document.body.appendChild(layer);
    unhook = nav.addPadHook(press);
  }
  const focused = same ? (document.activeElement as HTMLElement | null)?.dataset?.sq : null;
  layer.innerHTML = `<div class="modal-window sq-dialog ${card.cls || ''} ${same ? 'still' : ''}" role="${card.role}" ${card.role === 'status' ? '' : 'aria-modal="true"'} aria-label="${esc(card.label)}" tabindex="-1">${card.html}</div>`;
  shown = card;
  const win = layer.firstElementChild as HTMLElement;
  const target = (focused && win.querySelector<HTMLElement>(`[data-sq="${CSS.escape(focused)}"]`)) || win.querySelector<HTMLElement>('[data-autofocus]') || win;
  target.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ sounds and short notices

function sounds(v: SquadView, before: SquadView | null) {
  const known = new Set((before?.invites || []).map((i) => i.squad));
  if (v.invites.some((i) => !known.has(i.squad))) sfx.synth('invite');
  const asked = new Set((before?.state?.asking || []).map((a) => a.id));
  if (isLeader(v) && v.state!.asking.some((a) => !asked.has(a.id))) sfx.synth('invite');
  const now = v.state?.round;
  const was = before?.state?.round;
  if (now?.phase === 'countdown' && (was?.id !== now.id || was.phase !== 'countdown' || was.left !== now.left)) sfx.synth(now.left > 0 ? 'count' : 'go', 3 - now.left);
}

function leaderNotice(state: SquadState, v: SquadView) {
  const me = state.leader === v.me;
  const name = nameOf(state.leader);
  const host = state.members.find((m) => !m.guest);
  const guest = !!memberOf(state, state.leader)?.guest;
  const el = document.createElement('div');
  el.className = 'sq-notice';
  el.setAttribute('role', 'status');
  el.innerHTML = `${crown(60).replace(/style="[^"]*"/, '')}<div><strong>${esc(me ? t('sq_n_leader_me') : t('sq_n_leader', { name }))}</strong><span>${esc(guest && host ? t('sq_n_leader_host', { host: host.name }) : t('sq_n_leader_sub'))}</span></div>`;
  document.querySelector('.sq-notice')?.remove();
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('leaving'), 4600);
  setTimeout(() => el.remove(), 4900);
}

function notices(v: SquadView, before: SquadView | null) {
  const n = v.notice;
  if (n && before && n.id !== before.notice?.id) {
    if (n.kind === 'leader') {
      sfx.synth('sparkle');
      if (v.state) leaderNotice(v.state, v);
    } else if (n.kind === 'over') {
      if (n.reason !== 'removed') toast(t(`sq_n_over_${n.reason}`), 'info', 4500);
    } else if (!(n.kind === 'joined' && n.name === meMember(v)?.name)) {
      toast(t(`sq_n_${n.kind}`, { name: n.name }), 'info', 3000);
      if (n.kind === 'joined') sfx.synth('popUp');
    }
  }
  const p = v.state?.problem;
  if (p && p.id !== before?.state?.problem?.id) {
    if (p.kind === 'canceled') {
      if (!p.who.includes(v.me)) toast(t('sq_p_canceled', { name: namesOf(p.who) }), 'info', 3000);
    } else sfx.synth('back');
  }
}

/** The Home button (or its keyboard shortcut) while a game is open. */
export function showExit() {
  if (!getSquad()?.playing && !isViewer(getSquad())) return;
  exitOpen = true;
  render();
}

export function initSquadOverlay() {
  window.addEventListener('keydown', onKey, true);
  onSquad((v, before) => {
    if (!v.playing && !isViewer(v)) exitOpen = false;
    sounds(v, before);
    render();
    notices(v, before);
  });
}
