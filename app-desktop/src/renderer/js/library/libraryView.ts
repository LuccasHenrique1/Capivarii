// The Library (etapa 4), "Todos os jogos": a side bar of big buttons and a scrolling page of sections, each opening
// with a wavy band. Searching, or picking a console, swaps the sections for one sorted grid.
import type { RomItem } from '../../../main/library/scanner.js';
import { store, type AppState, type LibrarySort } from '../state.js';
import { sfx } from '../sfx.js';
import { esc, initials } from '../html.js';
import { codeOf } from '../../../shared/players.js';
import { t, gamesLabel, getActiveLanguage } from '../i18n.js';
import { nav, isEditable, type PadButton } from '../navigation.js';
import { openContextMenu, openContextMenuAt, type MenuEntry } from '../contextMenu.js';
import type { OnlineView } from '../../../shared/onlineTypes.js';
import { playerPill, aboutText } from '../players/labels.js';
import { connected, getOnline, onOnline } from '../online/onlineStore.js';
import { friendName, friendsPlaying } from '../online/OnlineUi.js';
import { toggleFloatingPanel, isFloatingPanelOpen } from '../components/FloatingPanel.js';
import { openSettingsView } from '../screens/SettingsScreen.js';
import {
  visibleRoms,
  consoleGroups,
  consoleOf,
  getConsoleFriendlyName,
  romTitle,
  renderArtwork,
  romMenu,
  renameRom,
  hideRom,
  addRomFiles,
  addRomFolder,
  rescanLibrary,
} from '../screens/LibraryScreen.js';
import { openGame, isBoxOpen } from '../home/openFlow.js';
import { openInfo, closeInfo, isInfoOpen } from '../home/infoSheet.js';
import { icon, type IconName } from '../home/icons.js';

const NEW_MS = 7 * 24 * 60 * 60 * 1000;
/** A section shows this many games and a "Ver todos" tile; the full list opens as a grid that grows as it scrolls. */
const SHORT_SECTION = 12;
const CONSOLE_SECTION = 24;
const PAGE = 60;
/** Value of consoleFilter for "every game that plays online". */
const ONLINE_FILTER = '@online';

const WAVES: Record<string, [string, string]> = {
  recent: ['#D08A45', '#B9702F'],
  online: ['#35A56B', '#237F50'],
  added: ['#8A6FD6', '#6B50B8'],
  '3DS': ['#CB4B52', '#A93239'],
  DS: ['#6D7F98', '#526178'],
  GBA: ['#6C66B8', '#514B98'],
  Switch: ['#DE5560', '#BC3843'],
  GameCube: ['#7059DC', '#543EBB'],
  Wii: ['#2C9CC4', '#1B7A9D'],
  WiiU: ['#0E9AA7', '#0A737D'],
  PS2: ['#3C62B4', '#294A92'],
  PSP: ['#4A6A9C', '#34507D'],
};

interface Section {
  id: string;
  title: string;
  icon: IconName;
  roms: RomItem[];
  total: number;
  /** consoleFilter that lists the whole section. */
  all?: string;
}

let searchOpen = false;
let lastKey: string | null = null;
let lastScroll = 0;

const listing = (state: AppState) => searchOpen || state.consoleFilter !== 'ALL' || !!state.searchQuery.trim();

/** Opens the Library at its sections (Home's tile and dock). */
export function openLibrary() {
  searchOpen = false;
  lastKey = null;
  lastScroll = 0;
  store.set({ consoleFilter: 'ALL', searchQuery: '' });
  store.navigate('library');
}

/** Ⓑ: leaves the search first. False when there is nothing to leave. */
export function leaveSearch(): boolean {
  if (!listing(store.get())) return false;
  searchOpen = false;
  lastKey = null;
  lastScroll = 0;
  sfx.synth('back');
  const { consoleFilter, searchQuery } = store.get();
  if (consoleFilter !== 'ALL' || searchQuery) store.set({ consoleFilter: 'ALL', searchQuery: '' });
  else redraw?.();
  return true;
}

let redraw: (() => void) | null = null;

export function openSearch() {
  const focus = () => {
    const input = document.getElementById('librarySearch') as HTMLInputElement | null;
    input?.focus({ preventScroll: true });
    input?.select();
  };
  searchOpen = true;
  if (store.get().currentScreen === 'library') {
    sfx.synth('popUp');
    redraw?.();
    focus();
  } else {
    store.navigate('library');
    setTimeout(focus, 260);
  }
}

// ------------------------------------------------------------------ what to show

const gameRef = (rom: RomItem) => ({ title: romTitle(rom), console: rom.console, titleId: codeOf(rom) });

/** Known to play online with the squad: a game nobody has data about does not count. */
const playsOnline = (rom: RomItem) => !!rom.players?.squad && rom.players.label !== 'unknown';

function sorted(roms: RomItem[], sort: LibrarySort): RomItem[] {
  const history = store.get().settings.playHistory || {};
  const byTitle = (a: RomItem, b: RomItem) => romTitle(a).localeCompare(romTitle(b), getActiveLanguage(), { numeric: true });
  const value = (r: RomItem) => (sort === 'played' ? history[r.filePath] || 0 : r.addedAt);
  return [...roms].sort((a, b) => (sort === 'az' ? 0 : value(b) - value(a)) || byTitle(a, b));
}

function sections(state: AppState): Section[] {
  const roms = visibleRoms(state);
  const history = state.settings.playHistory || {};
  const view = getOnline();
  const played = sorted(roms.filter((r) => history[r.filePath]), 'played');
  const withFriend = (r: RomItem) => (friendsPlaying(view, gameRef(r)).length ? 1 : 0);
  const online = sorted(roms.filter(playsOnline), 'played').sort((a, b) => withFriend(b) - withFriend(a));
  const added = sorted(roms, 'date');
  const list: Section[] = [
    { id: 'recent', title: t('lib_sec_recent'), icon: 'history', roms: played.slice(0, SHORT_SECTION), total: 0 },
    { id: 'online', title: t('lib_sec_online'), icon: 'world', roms: online.slice(0, SHORT_SECTION), total: online.length, all: ONLINE_FILTER },
    ...consoleGroups(state).map((g) => ({
      id: g.console,
      title: getConsoleFriendlyName(g.console),
      icon: 'device-gamepad' as IconName,
      roms: sorted(g.roms, state.settings.librarySort).slice(0, CONSOLE_SECTION),
      total: g.roms.length,
      all: g.console,
    })),
    { id: 'added', title: t('lib_sec_added'), icon: 'sparkles', roms: added.slice(0, SHORT_SECTION), total: 0 },
  ];
  return list.filter((s) => s.roms.length);
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function results(state: AppState): RomItem[] {
  const words = fold(state.searchQuery).split(/\s+/).filter(Boolean);
  const list = visibleRoms(state).filter((r) => {
    if (state.consoleFilter === ONLINE_FILTER ? !playsOnline(r) : state.consoleFilter !== 'ALL' && consoleOf(r) !== state.consoleFilter) return false;
    if (!words.length) return true;
    const text = fold([romTitle(r), r.displayName, r.fileName, r.console, getConsoleFriendlyName(r.console), r.titleId, r.productCode].filter(Boolean).join(' '));
    return words.every((w) => text.includes(w));
  });
  return sorted(list, state.settings.librarySort);
}

// ------------------------------------------------------------------ markup

function tags(rom: RomItem, view: OnlineView | null): string {
  const friend = friendsPlaying(view, gameRef(rom))[0];
  const tag = (cls: string, key: string, params?: Record<string, string>) =>
    `<span class="lib-tag ${cls}" title="${esc(t(`${key}_tip`, params))}">${esc(t(key))}</span>`;
  const main =
    `<span class="lib-tag-pl" title="${esc(aboutText(rom.players, rom.console))}">${playerPill(rom.players, true)}</span>` +
    (friend ? tag('friend', 'lib_tag_friend', { name: friendName(friend) }) : '');
  return main + (Date.now() - rom.addedAt < NEW_MS ? tag('new', 'lib_tag_new') : '');
}

function cards(roms: RomItem[], section: string): string {
  const view = getOnline();
  return roms
    .map((r) => {
      const title = romTitle(r);
      return `
      <div class="lib-card" data-rom-id="${esc(r.id)}" data-key="${esc(`${section}:${r.id}`)}" role="button" tabindex="-1" aria-label="${esc(title)}">
        <div class="lib-cover">
          ${renderArtwork(r, 'rom-artwork')}
          <div class="lib-tags">${tags(r, view)}</div>
          <button class="lib-info" tabindex="-1" aria-label="${esc(t('info_title'))}" title="${esc(t('info_title'))} (+)">${icon('plus', 16)}</button>
        </div>
        <div class="lib-name" title="${esc(title)}">${esc(title)}</div>
      </div>`;
    })
    .join('');
}

/** Drops around the band: [x %, y px, radius]. Negative x counts from the right. */
const DROPS = [
  [46, 16, 5], [52, 34, 9], [61, 12, 3.5], [70, 30, 6], [78, 14, 10], [87, 34, 4.5], [94, 16, 7],
];
const FALLING = [
  [8, 6, 4], [9.6, 15, 2.2], [37, 9, 5], [64, 7, 3], [65.4, 17, 4.4], [90, 8, 3.6],
];
const dots = (list: number[][]) => list.map(([x, y, r]) => `<circle cx="${x}%" cy="${y}" r="${r}"/>`).join('');

function wave(id: string, name: IconName, title: string, count: number): string {
  const [a, b] = WAVES[id] || WAVES.recent;
  return `
    <header class="lib-wave" style="--w1:${a};--w2:${b}">
      <svg class="lib-drops" aria-hidden="true">${dots(DROPS)}</svg>
      <span class="lib-wave-icon">${icon(name, 22)}</span>
      <h2>${esc(title)}</h2>
      <span class="lib-count">${esc(gamesLabel(count))}</span>
      <svg class="lib-falling" aria-hidden="true">${dots(FALLING)}</svg>
    </header>`;
}

function sectionHtml(s: Section): string {
  const more = s.all && s.total > s.roms.length;
  return `
    <section class="lib-section" aria-label="${esc(s.title)}">
      ${wave(s.id, s.icon, s.title, s.total || s.roms.length)}
      <div class="lib-grid">
        ${cards(s.roms, s.id)}
        ${
          more
            ? `<div class="lib-card lib-more" data-all="${esc(s.all)}" data-key="${esc(`${s.id}:all`)}" role="button" tabindex="-1">
                 <div class="lib-cover">${icon('layout-grid', 34)}<span>${esc(t('lib_see_all'))}</span><b>${s.total}</b></div>
                 <div class="lib-name">&nbsp;</div>
               </div>`
            : ''
        }
      </div>
    </section>`;
}

function emptyHtml(): string {
  return `
    <div class="lib-empty">
      <svg class="lib-empty-art" viewBox="0 0 260 170" aria-hidden="true">
        <g class="lib-empty-bubbles"><circle cx="34" cy="60" r="9"/><circle cx="54" cy="32" r="5"/><circle cx="222" cy="44" r="11"/><circle cx="200" cy="18" r="5"/><circle cx="240" cy="78" r="4"/></g>
        <g class="lib-empty-cases"><rect x="76" y="26" width="46" height="66" rx="8" transform="rotate(-12 99 59)"/><rect x="138" y="22" width="46" height="66" rx="8" transform="rotate(11 161 55)"/><rect x="106" y="12" width="48" height="70" rx="8"/></g>
        <path class="lib-empty-box" d="M52 84h156l-12 66a14 14 0 0 1-14 12H78a14 14 0 0 1-14-12z"/>
        <path class="lib-empty-lip" d="M44 78h172a8 8 0 0 1 8 8v6a8 8 0 0 1-8 8H44a8 8 0 0 1-8-8v-6a8 8 0 0 1 8-8z"/>
      </svg>
      <h2>${esc(t('lib_empty_title'))}</h2>
      <p>${esc(t('lib_empty_body'))}</p>
      <button class="btn-primary plate-button lib-empty-add" data-act="add" data-autofocus>${icon('plus', 22)}${esc(t('lib_add'))}</button>
      <small>${esc(t('lib_empty_formats'))}</small>
    </div>`;
}

function noResultsHtml(state: AppState): string {
  const query = state.searchQuery.trim();
  return `
    <div class="lib-none">
      ${icon('search', 40)}
      <h3>${esc(query ? t('no_match', { query }) : t('no_games'))}</h3>
      <button class="btn-secondary plate-button" data-act="clear">${esc(t(query ? 'clear_search' : 'show_all_games'))}</button>
    </div>`;
}

const SIDE: { act: string; key: PadButton; icon: IconName; label: string }[] = [
  { act: 'home', key: 'B', icon: 'home', label: 'lib_home' },
  { act: 'search', key: 'Y', icon: 'search', label: 'lib_search' },
  { act: 'add', key: 'X', icon: 'plus', label: 'lib_add' },
  { act: 'settings', key: '-', icon: 'settings', label: 'lib_settings' },
];

function skeleton(lang: string): string {
  return `
    <div class="lib" data-lang="${lang}">
      <aside class="lib-side" aria-label="${esc(t('lib_side_label'))}">
        <button class="lib-user" data-act="profile" title="${esc(t('your_profile'))}"><span class="home-av"></span><span class="lib-user-name"></span></button>
        ${SIDE.map(
          (s) => `
          <button class="lib-plate" data-act="${s.act}">
            <span class="lib-plate-icon">${icon(s.icon, 26)}</span>
            <span class="lib-plate-label">${esc(t(s.label))}</span>
            <kbd>${s.key === '-' ? '−' : s.key}</kbd>
          </button>`
        ).join('')}
        <div class="lib-hints"><span><kbd>A</kbd>${esc(t('lib_hint_open'))}</span><span><kbd>+</kbd>${esc(t('info_title'))}</span></div>
      </aside>
      <div class="lib-page">
        <div class="lib-search" id="libSearch" hidden>
          <div class="lib-search-row">
            <label class="lib-field">${icon('search', 22)}
              <input type="search" id="librarySearch" placeholder="${esc(t('search_games'))}" autocomplete="off" spellcheck="false">
            </label>
            <div class="lib-sort" role="group" aria-label="${esc(t('sort_games'))}">
              ${(['az', 'played', 'date'] as const)
                .map((s) => `<button data-sort="${s}">${esc(t({ az: 'sort_az', played: 'lib_sort_played', date: 'sort_date' }[s]))}</button>`)
                .join('')}
            </div>
            <button class="lib-close" data-act="close-search" aria-label="${esc(t('lib_close_search'))}" title="${esc(t('lib_close_search'))}">${icon('x', 20)}</button>
          </div>
          <div class="lib-chips" role="group" aria-label="${esc(t('lib_chips'))}"></div>
        </div>
        <div class="lib-main" id="libMain"></div>
      </div>
    </div>`;
}

// ------------------------------------------------------------------ the screen

export function renderLibraryScreen(container: HTMLElement): () => void {
  const lang = getActiveLanguage();
  // The frame (and the search field someone may be typing in) stays while the games redraw.
  if (container.querySelector<HTMLElement>('.lib')?.dataset.lang !== lang) container.innerHTML = skeleton(lang);
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => container.querySelector<T>(sel)!;
  const main = q('#libMain');
  const side = q('.lib-side');
  const bar = q('#libSearch');
  const input = q<HTMLInputElement>('#librarySearch');
  const abort = new AbortController();
  const on = (target: EventTarget, type: string, fn: (e: any) => void, opts: AddEventListenerOptions = {}) =>
    target.addEventListener(type, fn, { ...opts, signal: abort.signal });

  let list: RomItem[] = [];
  let shown = 0;
  let sentinel: IntersectionObserver | null = null;
  let hovered: Element | null = null;

  const romById = (id?: string | null) => store.get().roms.find((r) => r.id === id) || null;
  const cardOf = (el: EventTarget | null) => (el as HTMLElement | null)?.closest?.<HTMLElement>('.lib-card') || null;
  const allCards = () => Array.from(main.querySelectorAll<HTMLElement>('.lib-card'));
  const column = (el: HTMLElement) => (el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0);

  /** Adds the next page of the full grid. False when it is all there. */
  const showMore = (): boolean => {
    const grid = main.querySelector('.lib-grid.full');
    if (!grid || shown >= list.length) return false;
    grid.insertAdjacentHTML('beforeend', cards(list.slice(shown, shown + PAGE), 'all'));
    shown = Math.min(list.length, shown + PAGE);
    return true;
  };

  const drawUser = () => {
    const { profile } = store.get();
    const name = profile.name || t('player');
    const av = side.querySelector<HTMLElement>('.home-av')!;
    const html = `${profile.avatarDataUrl ? `<img src="${esc(profile.avatarDataUrl)}" alt="" draggable="false">` : initials(name)}${connected(getOnline()) ? '<i></i>' : ''}`;
    if (av.dataset.html !== html) {
      av.dataset.html = html;
      av.innerHTML = html;
    }
    side.querySelector('.lib-user-name')!.textContent = name;
  };

  const drawBar = (state: AppState, open: boolean) => {
    bar.hidden = !open;
    side.querySelector('[data-act="search"]')?.classList.toggle('active', open);
    if (input.value !== state.searchQuery) input.value = state.searchQuery;
    bar.querySelectorAll<HTMLElement>('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === state.settings.librarySort)));
    const groups = consoleGroups(state);
    const chips = [
      ['ALL', t('lib_chip_all')],
      ...(groups.some((g) => g.roms.some(playsOnline)) ? [[ONLINE_FILTER, t('lib_chip_online')]] : []),
      ...groups.map((g) => [g.console, getConsoleFriendlyName(g.console)]),
    ];
    const host = bar.querySelector<HTMLElement>('.lib-chips')!;
    const key = JSON.stringify(chips);
    if (host.dataset.key !== key) {
      host.dataset.key = key;
      host.innerHTML = chips.map(([id, label]) => `<button data-chip="${esc(id)}">${esc(label)}</button>`).join('');
    }
    host.querySelectorAll<HTMLElement>('[data-chip]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.chip === state.consoleFilter)));
  };

  const draw = () => {
    const state = store.get();
    const open = listing(state);
    const focused = main.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key || null : null;
    const viewKey = `${open}|${state.consoleFilter}|${state.searchQuery}|${state.settings.librarySort}`;
    const scroll = main.dataset.view === viewKey ? main.scrollTop : main.dataset.view ? 0 : lastScroll;
    main.dataset.view = viewKey;
    sentinel?.disconnect();
    sentinel = null;
    drawUser();
    const empty = visibleRoms(state).length === 0;
    drawBar(state, open && !empty);

    if (empty) {
      main.innerHTML = emptyHtml();
    } else if (open) {
      list = results(state);
      // Redrawn in place (a cover changed, a game was renamed): keep as many as were on screen.
      const pages = Math.max(PAGE, scroll > 0 ? shown : 0);
      shown = Math.min(list.length, pages);
      const id = state.consoleFilter === ONLINE_FILTER ? 'online' : state.consoleFilter === 'ALL' ? 'recent' : state.consoleFilter;
      const title =
        state.consoleFilter === ONLINE_FILTER ? t('lib_sec_online') : state.consoleFilter === 'ALL' ? t('lib_results') : getConsoleFriendlyName(state.consoleFilter);
      main.innerHTML = list.length
        ? `<section class="lib-section">${wave(id, 'layout-grid', title, list.length)}<div class="lib-grid full">${cards(list.slice(0, shown), 'all')}</div></section><div class="lib-end"></div>`
        : noResultsHtml(state);
      const end = main.querySelector('.lib-end');
      if (end) {
        sentinel = new IntersectionObserver(
          (entries) => {
            if (!entries.some((e) => e.isIntersecting) || !showMore()) return;
            // Still in reach after growing (tall window): ask again.
            sentinel?.unobserve(end);
            sentinel?.observe(end);
          },
          { root: main, rootMargin: '900px 0px' }
        );
        sentinel.observe(end);
      }
    } else {
      main.innerHTML = sections(state).map(sectionHtml).join('');
    }

    main.scrollTop = scroll;
    const want = focused || lastKey;
    const start = (want && main.querySelector<HTMLElement>(`[data-key="${CSS.escape(want)}"]`)) || main.querySelector<HTMLElement>('.lib-card');
    if (start) {
      start.tabIndex = 0;
      start.dataset.autofocus = '';
      if (focused) start.focus({ preventScroll: true });
    }
  };

  /** Tags follow the friends without redrawing (focus and scroll stay put). */
  const refreshTags = () => {
    drawUser();
    const view = getOnline();
    for (const card of allCards()) {
      const rom = romById(card.dataset.romId);
      const host = card.querySelector<HTMLElement>('.lib-tags');
      if (!rom || !host) continue;
      const next = tags(rom, view);
      if (host.dataset.html !== next) {
        host.innerHTML = next;
        host.dataset.html = next;
      }
    }
  };

  // ---------------- actions

  const goHome = () => {
    sfx.synth('back');
    lastKey = null;
    lastScroll = 0;
    store.set({ currentScreen: 'home', screenHistory: [] });
  };

  const addMenu = (anchor: HTMLElement) => {
    sfx.synth('popUp');
    const entries: MenuEntry[] = [
      { label: t('add_game_files'), icon: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z"/>', action: addRomFiles },
      { label: t('add_a_folder'), icon: '<path d="M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2"/>', action: addRomFolder },
      'separator',
      { label: t('lib_rescan'), hint: 'F5', icon: '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>', action: () => void rescanLibrary(true) },
    ];
    openContextMenuAt(anchor, entries);
  };

  const run = (act: string, from?: HTMLElement) => {
    if (act === 'home') goHome();
    else if (act === 'search') listing(store.get()) && !input.matches(':focus') ? openSearch() : listing(store.get()) ? leaveSearch() : openSearch();
    else if (act === 'close-search' || act === 'clear') leaveSearch();
    else if (act === 'add') addMenu(from || side.querySelector<HTMLElement>('[data-act="add"]')!);
    else if (act === 'settings') {
      sfx.synth('enter');
      openSettingsView('library');
    } else if (act === 'profile') {
      sfx.play('click');
      toggleFloatingPanel('profile');
    }
  };

  const openCard = (card: HTMLElement) => {
    if (card.dataset.all) {
      sfx.synth('enter');
      lastKey = null;
      lastScroll = 0;
      store.set({ consoleFilter: card.dataset.all });
      focusCard(main.querySelector<HTMLElement>('.lib-card'), false);
      return;
    }
    const rom = romById(card.dataset.romId);
    if (rom) void openGame(rom);
  };

  // ---------------- focus

  const focusCard = (card: HTMLElement | null, sound = true) => {
    if (!card) return;
    main.querySelectorAll<HTMLElement>('.lib-card[tabindex="0"]').forEach((c) => (c.tabIndex = -1));
    card.tabIndex = 0;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest', behavior: document.body.classList.contains('reduce-motion') ? 'auto' : 'smooth' });
    if (sound) sfx.synth('nav', column(card));
  };

  const sideButtons = () => Array.from(side.querySelectorAll<HTMLElement>('button'));
  const focusSide = (i: number) => {
    const buttons = sideButtons();
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, i))];
    if (!next || next === document.activeElement) return;
    next.focus({ preventScroll: true });
    sfx.synth('dock', buttons.indexOf(next));
  };

  /** Moves among the cards by their place on the page. Returns false to let the generic navigation do it. */
  const move = (dir: 'L' | 'R' | 'U' | 'D'): boolean => {
    const active = document.activeElement as HTMLElement | null;
    const lastCard = () => (lastKey && main.querySelector<HTMLElement>(`[data-key="${CSS.escape(lastKey)}"]`)) || main.querySelector<HTMLElement>('.lib-card');
    if (active && side.contains(active)) {
      if (dir === 'R') {
        const card = lastCard();
        if (!card) return false;
        focusCard(card);
      } else if (dir !== 'L') focusSide(sideButtons().indexOf(active) + (dir === 'D' ? 1 : -1));
      return true;
    }
    const card = cardOf(active);
    if (!card) {
      if (dir === 'D' && active?.closest('.lib-chips')) {
        const below = lastCard();
        if (below) focusCard(below);
        return !!below;
      }
      if (active && active !== document.body && container.contains(active)) return false;
      const start = lastCard();
      if (start) focusCard(start);
      return !!start;
    }
    if (dir === 'L' || dir === 'R') {
      const next = (dir === 'R' ? card.nextElementSibling : card.previousElementSibling) as HTMLElement | null;
      if (next && next.offsetTop === card.offsetTop) focusCard(next);
      else if (dir === 'L') focusSide(1 + SIDE.findIndex((s) => s.act === (listing(store.get()) ? 'search' : 'home')));
      return true;
    }
    const pick = () => {
      const down = dir === 'D';
      let row = down ? Infinity : -Infinity;
      let best: HTMLElement | null = null;
      let distance = Infinity;
      for (const c of allCards()) {
        const top = c.offsetTop;
        if (down ? top <= card.offsetTop : top >= card.offsetTop) continue;
        const closer = down ? top < row : top > row;
        const d = Math.abs(c.offsetLeft - card.offsetLeft);
        if (closer || (top === row && d < distance)) {
          row = top;
          best = c;
          distance = d;
        }
      }
      return best;
    };
    let next = pick();
    if (!next && dir === 'D' && showMore()) next = pick();
    if (next) focusCard(next);
    else if (dir === 'U') {
      main.scrollTo({ top: 0, behavior: 'smooth' });
      if (!bar.hidden) input.focus({ preventScroll: true });
    }
    return true;
  };

  const focusedRom = () => romById(cardOf(document.activeElement)?.dataset.romId);

  const press = (b: PadButton): boolean => {
    if (isBoxOpen() || isFloatingPanelOpen() || document.querySelector('.modal-backdrop, .context-menu, dialog[open]')) return false;
    if (isInfoOpen()) {
      if (b !== 'B' && b !== '+') return false;
      closeInfo();
      return true;
    }
    if (b === 'L' || b === 'R' || b === 'U' || b === 'D') return move(b);
    if (b === 'A') return false; // clicks what has the focus
    if (b === 'B') {
      if (leaveSearch()) focusCard(main.querySelector<HTMLElement>('.lib-card'), false);
      else goHome();
    } else if (b === '+') {
      const rom = focusedRom();
      if (rom) openInfo(rom);
    } else if (b === 'Y') openSearch();
    else run(b === 'X' ? 'add' : 'settings');
    return true;
  };

  const KEYS: Record<string, PadButton> = {
    ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', Escape: 'B', Backspace: 'B',
    '+': '+', '=': '+', i: '+', I: '+', y: 'Y', Y: 'Y', x: 'X', X: 'X', '-': '-',
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    if (isEditable(target) || target.closest?.('.modal-backdrop, .context-menu')) return;
    // On the Information sheet only the keys that close it are ours.
    if (isInfoOpen() && !['Escape', '+', '='].includes(e.key)) return;
    const card = isInfoOpen() || isBoxOpen() ? null : cardOf(target);
    const rom = card && romById(card.dataset.romId);
    if (rom && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) openContextMenuAt(card, romMenu(rom));
    else if (rom && e.key === 'F2') void renameRom(rom);
    else if (rom && e.key === 'Delete') void hideRom(rom);
    else {
      const b = KEYS[e.key];
      if (!b) return;
      if (e.key.startsWith('Arrow') || e.key === 'Escape') document.body.dataset.input = 'keyboard';
      if (!press(b)) return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  // ---------------- wiring

  on(window, 'keydown', onKey, { capture: true });
  const offPad = nav.addPadHook(press);

  on(side, 'click', (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (b) run(b.dataset.act!, b);
  });
  on(bar, 'click', (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-chip], [data-sort]');
    if (!b) return;
    if (b.dataset.act) return run(b.dataset.act, b);
    sfx.play('toggle');
    if (b.dataset.chip) {
      searchOpen = true; // back to "Todos" keeps the search open
      if (store.get().consoleFilter !== b.dataset.chip) store.set({ consoleFilter: b.dataset.chip });
    } else {
      const librarySort = b.dataset.sort as LibrarySort;
      (window as any).emufii.config.updateSettings({ librarySort });
      store.set({ settings: { ...store.get().settings, librarySort } });
    }
  });
  on(input, 'input', () => {
    searchOpen = true;
    store.set({ searchQuery: input.value });
  });
  on(input, 'keydown', (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const first = main.querySelector<HTMLElement>('.lib-card');
    if (e.key === 'Escape') {
      if (input.value) store.set({ searchQuery: '' });
      else {
        leaveSearch();
        focusCard(main.querySelector<HTMLElement>('.lib-card'), false);
      }
    } else if (e.key === 'ArrowDown') focusCard(first);
    else if (e.key === 'Enter') {
      if (!first) return;
      focusCard(first, false);
      if (input.value.trim()) first.click();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });

  on(main, 'click', (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const act = target.closest<HTMLElement>('[data-act]');
    if (act) return run(act.dataset.act!, act);
    const card = cardOf(target);
    if (!card) return;
    const rom = romById(card.dataset.romId);
    if (target.closest('.lib-info') && rom) {
      card.focus({ preventScroll: true });
      openInfo(rom);
    } else openCard(card);
  });
  on(main, 'contextmenu', (e: MouseEvent) => {
    const card = cardOf(e.target);
    const rom = romById(card?.dataset.romId);
    if (!card || !rom) return;
    e.preventDefault();
    card.focus({ preventScroll: true });
    openContextMenu(e.clientX, e.clientY, romMenu(rom));
  });
  on(main, 'focusin', (e: FocusEvent) => {
    const card = cardOf(e.target);
    if (card) lastKey = card.dataset.key || null;
  });
  on(main, 'pointerover', (e: PointerEvent) => {
    const card = cardOf(e.target);
    if (card && card !== hovered && e.pointerType === 'mouse') sfx.synth('nav', column(card));
    hovered = card;
  });
  on(main, 'pointerleave', () => (hovered = null));
  on(main, 'scroll', () => (lastScroll = main.scrollTop), { passive: true });

  redraw = draw;
  draw();
  const offOnline = onOnline(refreshTags);
  const offStore = store.subscribe(() => drawUser());

  return () => {
    abort.abort();
    sentinel?.disconnect();
    offPad();
    offOnline();
    offStore();
    if (redraw === draw) redraw = null;
  };
}
