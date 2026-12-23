// The squad on the Home (docs/design-squad/Squad.dc.html): the pill at the top, the vote under the games and, while
// a game is open, what is still to click.
import type { RomItem } from '../../../main/library/scanner.js';
import { sameGame, topSuggestion, SQUAD_LIMIT, type Suggestion } from '../../../shared/squad.js';
import { capabilityOf, codeOf, playsOnHost, squadMax } from '../../../shared/players.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';
import { sfx } from '../sfx.js';
import { store } from '../state.js';
import { nav } from '../navigation.js';
import { labelText } from '../players/labels.js';
import { copyButtons, bindCopy } from '../online/OnlineUi.js';
import { renderArtwork } from '../screens/LibraryScreen.js';
import { icon } from '../home/icons.js';
import { act, getSquad, isLeader, nameOf, namesOf, onSquad, versionText } from './store.js';
import { face, pictureOf } from './parts.js';
import { openCall, openPeople, openPicker } from './dialogs.js';
import { openVoted, showExit } from './overlay.js';
import { openLink, openParsec, streamPanel } from './steam.js';

const localCopy = (g: Suggestion['game']) => store.get().roms.find((r) => sameGame({ console: r.console, title: r.displayName, titleId: codeOf(r) }, g)) || null;

let lastLeader = '';

function pill(focus: RomItem | null): string {
  const v = getSquad();
  const s = v?.state;
  const me = store.get().profile;
  const myName = me.name || t('home_you');
  const add = `<button class="sq-add" data-top="call" aria-label="${esc(t('sq_call_label'))}" title="${esc(t('sq_call_label'))}">${icon('plus', 24)}</button>`;
  const max = focus ? squadMax(focus.console, focus.players) : SQUAD_LIMIT;
  const count = (n: number) => (max > 1 ? t('sq_count', { n, max: Math.min(max, SQUAD_LIMIT) }) : t('sq_count_any', { n }));
  if (!v || !s) {
    return `<div class="sq-pill">${face(myName, 52, { picture: me.avatarDataUrl, ring: 'var(--plate-bg-low)' })}${add}
      <div class="sq-text"><strong>${esc(count(1))}</strong><span>${esc(t('sq_alone'))}</span></div></div>`;
  }
  const pop = lastLeader !== s.leader;
  lastLeader = s.leader;
  // Before a game is open, the host is whoever the rules would pick: any member; the leader when they are one.
  const leader = s.members.find((m) => m.id === s.leader);
  const host = s.round ? s.round.host : leader?.guest ? s.members.find((m) => !m.guest)?.id : s.leader;
  const line = !host ? t('sq_lead_nohost', { name: nameOf(s.leader) }) : host === s.leader ? t('sq_lead_hosts', { name: nameOf(s.leader) }) : t('sq_lead_other', { name: nameOf(s.leader), host: nameOf(host) });
  return `<div class="sq-pill">
      ${s.members.map((m) => face(m.name, 52, { leader: m.id === s.leader, pop, guest: m.guest, ring: 'var(--plate-bg-low)', picture: m.id === v.me ? me.avatarDataUrl : pictureOf(m.id) })).join('')}
      ${s.members.length < SQUAD_LIMIT ? add : ''}
      <button class="sq-text" data-top="people"><strong>${esc(count(s.members.length))}</strong><span>${esc(line)}</span></button></div>
    ${isLeader(v) && s.members.length > 1 ? `<button class="sq-btn" data-top="people">${esc(t('sq_pass'))}</button>` : ''}`;
}

function warning(g: Suggestion): string {
  const v = getSquad()!;
  const c = v.checks[g.game.key];
  if (!c || !g.players.squad) return '';
  if (playsOnHost(g.game.console) && !c.host && !c.waiting.length) {
    if (c.steam.includes(v.me)) return t('sm_warn_me');
    return c.steam.length ? t(c.steam.length > 1 ? 'sm_warn_n' : 'sm_warn', { names: namesOf(c.steam) }) : t('sm_warn_nohost');
  }
  if (c.missing.includes(v.me)) return t('sq_warn_missing_me');
  if (c.missing.length) return t(c.missing.length > 1 ? 'sq_warn_missing_n' : 'sq_warn_missing', { names: namesOf(c.missing) });
  const odd = c.groups.slice(1);
  if (odd.length) return odd.map((o) => t('sq_warn_version', { names: namesOf(o.who), region: versionText(o, c.groups) })).join(' ');
  if (c.guests.length) return t('sq_warn_guests', { emulator: capabilityOf(g.game.console).emulator, names: namesOf(c.guests) });
  if (c.max && v.state!.members.length > c.max) return t('sq_warn_max', { max: c.max });
  return '';
}

/** Not a problem: how this person is going to play it. */
function screenNote(g: Suggestion): string {
  const v = getSquad()!;
  const host = playsOnHost(g.game.console) ? v.checks[g.game.key]?.host : null;
  if (!host || v.state!.members.length < 2) return '';
  return host === v.me ? t('sm_note_host') : t('sm_note', { name: nameOf(host) });
}

function nowPlaying(): string {
  const v = getSquad();
  const onScreen = v && streamPanel(v);
  if (onScreen) return onScreen;
  const r = v?.state?.round;
  if (v?.playing) {
    const steps = v.screen?.stage === 'open' ? v.screen.steps : [];
    return `<section class="sq-panel now">
      <div class="sq-head"><div><strong>${esc(v.playing.title)}</strong>
        <span>${esc(t('sq_now'))}${v.screen ? ` · ${esc(steps.length ? t('sq_now_step', { emulator: capabilityOf(v.playing.console).emulator }) : t('sq_now_ready'))}` : ''}</span></div>
        <button class="sq-btn" data-vote="back">${esc(t('sq_back_game'))}</button><button class="sq-btn main" data-vote="exit">${esc(t('sq_now_exit'))}</button></div>
      ${steps.map((s) => `<div class="sq-step">${esc(t(s.key, s.params))}${copyButtons(s)}</div>`).join('')}</section>`;
  }
  if (r?.phase === 'playing') return `<section class="sq-panel now"><div class="sq-head"><div><strong>${esc(t('sq_now_out', { title: r.game.title }))}</strong></div></div></section>`;
  return '';
}

function vote(): string {
  const v = getSquad();
  const s = v?.state;
  if (!v || !s) return '';
  const lead = isLeader(v);
  const top = topSuggestion(s);
  const rows = s.suggestions
    .map((g) => {
      const able = g.players.squad;
      const mine = g.votes.includes(v.me);
      const warn = warning(g);
      const note = warn ? '' : screenNote(g);
      const rom = localCopy(g.game);
      const key = esc(g.game.key);
      return `<div class="sq-vote ${mine ? 'mine' : ''} ${able ? '' : 'no'}">
        <span class="sq-thumb">${rom ? renderArtwork(rom, 'rom-artwork') : icon('device-gamepad', 22)}</span>
        <div class="sq-vmain"><strong>${esc(g.game.title)}</strong>
          <span>${esc(t('sq_by', { name: nameOf(g.by) }))} · <b class="pl-ink ${g.players.label}">${esc(labelText(g.players))}</b></span>
          ${warn ? `<span class="sq-warn">${esc(warn)}</span>` : ''}${note ? `<span class="sq-note">${esc(note)}</span>` : ''}</div>
        <div class="sq-faces">${g.votes.map((id) => face(nameOf(id), 28, { picture: pictureOf(id) })).join('')}</div>
        <button class="sq-btn small ${mine ? 'main' : ''}" data-vote="v:${key}" ${able ? '' : 'disabled'}>${esc(t(!able ? 'sq_no_vote' : mine ? 'sq_my_vote' : 'sq_vote'))}</button>
        ${g.by === v.me || lead ? `<button class="sq-x" data-vote="x:${key}" aria-label="${esc(t('sq_remove'))}" title="${esc(t('sq_remove'))}">${icon('x', 16)}</button>` : ''}
      </div>`;
    })
    .join('');
  const can = lead && !!top && !s.round;
  return `<section class="sq-panel">
    <div class="sq-head"><div><strong>${esc(t('sq_vote_title'))}</strong><span>${esc(t('sq_vote_sub'))}</span></div>
      <button class="sq-btn" data-vote="suggest">${esc(t('sq_suggest'))}</button>
      <button class="sq-btn ${can ? 'main' : 'off'}" data-vote="open" ${can ? '' : 'disabled'}>${esc(t(lead ? 'sq_open_top' : 'sq_only_leader'))}</button></div>
    <div class="sq-votes">${rows || `<p class="sq-sub">${esc(t('sq_vote_empty'))}</p>`}</div></section>`;
}

export interface HomeSquad {
  setFocus(rom: RomItem | null): void;
  /** Next to the title of the game in focus: "Todos no squad têm o jogo". */
  note(rom: RomItem): string;
  topButtons(): HTMLElement[];
  /** Buttons of the panel, row by row. */
  rows(): HTMLElement[][];
  stop(): void;
}

export function mountHomeSquad(top: HTMLElement, panel: HTMLElement, changed: () => void): HomeSquad {
  let focus: RomItem | null = null;
  const html = new WeakMap<HTMLElement, string>();
  const put = (host: HTMLElement, next: string, attr: string) => {
    if (html.get(host) === next) return;
    html.set(host, next);
    const a = document.activeElement as HTMLElement | null;
    const key = a && host.contains(a) ? a.getAttribute(attr) : null;
    host.innerHTML = next;
    if (key && nav.getModality() !== 'mouse') host.querySelector<HTMLElement>(`[${attr}="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  };
  const draw = () => {
    put(top, pill(focus), 'data-top');
    // With my game open there is nothing to vote on, and its banner needs the room.
    put(panel, nowPlaying() || vote(), 'data-vote');
    bindCopy(panel);
    panel.closest('.home')?.classList.toggle('squad-on', !!panel.firstChild);
    changed();
  };
  top.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-top]')?.dataset.top;
    if (!a) return;
    sfx.synth('popUp');
    if (a === 'call') openCall();
    else openPeople();
  };
  panel.onclick = (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-vote]')?.dataset.vote;
    const s = getSquad()?.state;
    if (!a) return;
    if (a === 'exit') return showExit();
    if (a === 'parsec') return openParsec();
    if (a === 'invite') {
      const link = s?.round?.stream?.links[getSquad()!.me];
      if (link) openLink(link);
      return;
    }
    if (a === 'back') return void act({ type: 'back-to-game' });
    if (a === 'suggest') {
      sfx.synth('popUp');
      return openPicker();
    }
    if (a === 'open') {
      const g = s && topSuggestion(s);
      if (g) openVoted(g.game.key);
      return;
    }
    const key = a.slice(2);
    if (a.startsWith('x:')) {
      sfx.synth('back');
      return void act({ type: 'unsuggest', key });
    }
    sfx.synth('enter');
    const mine = s?.suggestions.find((g) => g.game.key === key)?.votes.includes(getSquad()!.me);
    void act({ type: 'vote', key: mine ? null : key });
  };
  const off = onSquad(draw);
  draw();
  return {
    setFocus(rom) {
      if (rom === focus) return;
      focus = rom;
      put(top, pill(focus), 'data-top');
    },
    note(rom) {
      const v = getSquad();
      if (!v?.state || v.state.members.length < 2) return '';
      const g = v.state.suggestions.find((x) => sameGame({ console: rom.console, title: rom.displayName, titleId: codeOf(rom) }, x.game));
      if (g && playsOnHost(rom.console)) return screenNote(g);
      const c = g && v.checks[g.game.key];
      return c && !c.missing.length && !c.waiting.length ? t('sq_everyone_has') : '';
    },
    topButtons: () => Array.from(top.querySelectorAll<HTMLElement>('button')),
    rows: () =>
      Array.from(panel.querySelectorAll<HTMLElement>('.sq-head, .sq-step, .sq-vote'))
        .map((r) => Array.from(r.querySelectorAll<HTMLElement>('button:not([disabled])')))
        .filter((r) => r.length),
    stop: off,
  };
}
