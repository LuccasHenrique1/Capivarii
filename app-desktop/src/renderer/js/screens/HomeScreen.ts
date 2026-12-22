// Início (etapa 3), after the approved prototype (docs/prototipo-inicio): session bar, a row of the 12 games
// played last as covers of one height plus "Todos os jogos", a dock of round buttons and the input hints.
import type { RomItem } from '../../../main/library/scanner.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { esc, initials } from '../html.js';
import { t, tCount, getActiveLanguage } from '../i18n.js';
import { nav, type PadButton } from '../navigation.js';
import { resolveTheme } from '../theme.js';
import { connected, getOnline, mountLive } from '../online/onlineStore.js';
import { openInviteModal } from '../online/OnlineUi.js';
import { caseOf } from '../shelf3d.js';
import { openSettingsView } from './SettingsScreen.js';
import { visibleRoms, romTitle, renderArtwork, romMenu, addRomFolder } from './LibraryScreen.js';
import { openLibrary } from '../library/libraryView.js';
import { openContextMenu } from '../contextMenu.js';
import { openGame, isBoxOpen } from '../home/openFlow.js';
import { openInfo, closeInfo, isInfoOpen } from '../home/infoSheet.js';
import { icon, type IconName } from '../home/icons.js';

let selected = 0;
let zone: 'shelf' | 'dock' = 'shelf';
let dockSel = 0;

const DOCK: { icon: IconName; label: string; color: string; run: () => void }[] = [
  { icon: 'users', label: 'home_dock_friends', color: '#ff8a5c', run: () => store.navigate('friends') },
  { icon: 'layout-grid', label: 'home_dock_library', color: '#4cb8f5', run: () => openLibrary() },
  { icon: 'broadcast', label: 'home_dock_sessions', color: '#b48cff', run: () => store.navigate('sessions') },
  { icon: 'cpu', label: 'home_dock_emulators', color: '#6fcf5a', run: () => openSettingsView('emulators') },
  { icon: 'palette', label: 'home_dock_theme', color: '#f5c242', run: () => toggleTheme() },
  { icon: 'settings', label: 'home_dock_settings', color: '#9aa3ad', run: () => store.navigate('settings') },
  { icon: 'power', label: 'home_dock_quit', color: '#ff6b6b', run: () => (window as any).emufii.window.close() },
];

async function toggleTheme() {
  const settings = store.get().settings;
  const next = resolveTheme(settings.theme || 'dark') === 'light' ? 'dark' : 'light';
  await (window as any).emufii.config.updateSettings({ theme: next });
  store.set({ settings: { ...store.get().settings, theme: next } });
}

/** The 12 games played last; when nothing was played yet, the ones added last. */
export function recentGames(): RomItem[] {
  const state = store.get();
  const history = state.settings.playHistory || {};
  const roms = visibleRoms(state);
  const played = roms.filter((r) => history[r.filePath]).sort((a, b) => history[b.filePath] - history[a.filePath]);
  const rest = roms.filter((r) => !history[r.filePath]).sort((a, b) => b.addedAt - a.addedAt);
  return [...played, ...rest].slice(0, 12);
}

function sessionLine(): string {
  const view = getOnline();
  const room = view?.room;
  if (room) {
    const mode = t(room.mode === 'sala' ? 'home_mode_sala' : 'home_mode_rede');
    return `${esc(tCount('home_session_count', room.members.length))} · <span class="home-accent">${esc(mode)}</span>`;
  }
  if (connected(view)) {
    const friends = (view?.friends || []).filter((f) => f.presence).length;
    return friends
      ? `${esc(tCount('home_session_friends', friends))} · <span class="home-accent">${esc(t('home_mode_rede'))}</span>`
      : `${esc(t('home_session_alone'))} · <span class="home-accent">${esc(t('home_mode_rede'))}</span>`;
  }
  return esc(t('home_session_alone'));
}

function avatars(): string {
  const state = store.get();
  const view = getOnline();
  const me = `<span class="home-av" title="${esc(t('home_you'))}">${
    state.profile.avatarDataUrl ? `<img src="${esc(state.profile.avatarDataUrl)}" alt="" draggable="false">` : initials(state.profile.name || t('home_you'))
  }${connected(view) ? '<i></i>' : ''}</span>`;
  const others = (view?.room?.members || [])
    .filter((m) => !m.self)
    .slice(0, 5)
    .map((m) => `<span class="home-av alt" title="${esc(m.name)}">${initials(m.name)}<i></i></span>`)
    .join('');
  return me + others;
}

/** Width / height of the covers already seen, so a redraw starts with the right widths. */
const seenAspects = new Map<string, number>();

function coverAspect(rom: RomItem): number {
  // Until the cover loads: the shape of the console's box, or a square for Switch, whose art is square.
  return seenAspects.get(rom.artworkUrl || rom.id) ?? (rom.console === 'Switch' ? 1 : caseOf(rom) || 1);
}

export function renderHomeScreen(container: HTMLElement): () => void {
  const games = recentGames();
  if (selected > games.length) selected = 0;
  const cleanups: (() => void)[] = [];

  container.innerHTML = `
    <div class="home">
      <header class="home-top">
        <div class="home-people">
          <span class="home-avs" id="homeAvatars">${avatars()}</span>
          <button class="home-add" id="homeInvite" aria-label="${esc(t('home_invite'))}" title="${esc(t('home_invite'))}">${icon('plus', 24)}</button>
          <span class="home-session" id="homeSession">${sessionLine()}</span>
          <div class="home-pop" id="homePop" role="dialog" aria-label="${esc(t('home_invite_title'))}"></div>
        </div>
        <div class="home-status">
          <span class="home-net" id="homeNet"><b></b><span></span></span>
          <span class="home-clock" id="homeClock">--:--</span>
        </div>
      </header>

      <main class="home-center">
        ${
          games.length
            ? `<p class="home-gtitle" id="homeTitle"></p>
               <div class="home-shelf" id="homeShelf" data-own-arrows="x">
                 <div class="home-track" id="homeTrack">
                   ${games
                     .map(
                       (r, i) => `<div class="home-tile" data-i="${i}" style="--a:${coverAspect(r)}" role="button" tabindex="-1" aria-label="${esc(romTitle(r))}">
                         <div class="home-flat">${renderArtwork(r, 'rom-artwork')}</div>
                       </div>`
                     )
                     .join('')}
                   <div class="home-tile home-all" data-i="${games.length}" role="button" tabindex="-1" aria-label="${esc(t('home_all_games'))}">
                     <div>${icon('layout-grid', 52)}<span>${esc(t('home_all_games_tile')).replace('\n', '<br>')}</span></div>
                   </div>
                 </div>
               </div>`
            : `<div class="home-empty">
                 <h2>${esc(t('home_empty_title'))}</h2>
                 <p>${esc(t('home_empty_sub'))}</p>
                 <button class="btn-primary plate-button" id="homeAddGames">${esc(t('home_add_games'))}</button>
               </div>`
        }
      </main>

      <div class="home-dockwrap">
        <nav class="home-dock" id="homeDock" aria-label="Menu" data-own-arrows="x">
          ${DOCK.map(
            (d, i) =>
              `<button class="home-db" data-i="${i}" aria-label="${esc(t(d.label))}" style="color:${d.color}" tabindex="-1">${icon(d.icon, 32)}</button>`
          ).join('')}
        </nav>
        <div class="home-dlabel" id="homeDockLabel"></div>
      </div>

      <footer class="home-hints">
        <span id="homePad"></span>
        <span><kbd>A</kbd>${esc(t('home_hint_open'))}<kbd>+</kbd>${esc(t('home_hint_info'))}</span>
      </footer>
    </div>`;

  const q = <T extends HTMLElement = HTMLElement>(sel: string) => container.querySelector<T>(sel);
  const shelfEl = q('#homeShelf');
  const track = q('#homeTrack');
  const tiles = track ? Array.from(track.children) as HTMLElement[] : [];
  const dockBtns = Array.from(container.querySelectorAll<HTMLElement>('.home-db'));
  if (!games.length) zone = 'dock';

  let shift = 0;
  /** `byMouse`: the row only slides when the clicked game is cut off, so a second click finds it under the pointer. */
  const render = (sound = false, byMouse = false) => {
    tiles.forEach((tile, i) => tile.classList.toggle('sel', zone === 'shelf' && i === selected));
    dockBtns.forEach((b, i) => b.classList.toggle('sel', zone === 'dock' && i === dockSel));
    if (shelfEl && track && tiles[selected]) {
      const tile = tiles[selected];
      const left = tile.offsetLeft - shift;
      const visible = left >= 0 && left + tile.offsetWidth <= shelfEl.clientWidth - 56;
      if (!byMouse || !visible) {
        shift = Math.max(0, Math.min(tile.offsetLeft - shelfEl.clientWidth * 0.22, track.scrollWidth - shelfEl.clientWidth + 56));
      }
      track.style.transform = `translateX(${-shift}px)`;
      const title = q('#homeTitle');
      if (title) {
        title.textContent = zone === 'shelf' ? (games[selected] ? romTitle(games[selected]) : t('home_all_games')) : '';
        title.style.transform = `translateX(${Math.max(0, tile.offsetLeft - shift)}px)`;
      }
    }
    const label = q('#homeDockLabel');
    if (label) label.textContent = zone === 'dock' ? t(DOCK[dockSel].label) : '';
    const focusEl = zone === 'shelf' ? tiles[selected] : dockBtns[dockSel];
    if (focusEl && nav.getModality() !== 'mouse') focusEl.focus({ preventScroll: true });
    if (sound) zone === 'shelf' ? sfx.synth('nav', selected) : sfx.synth('dock', dockSel);
  };

  const move = (d: number) => {
    if (zone === 'shelf') {
      const n = Math.max(0, Math.min(tiles.length - 1, selected + d));
      if (n !== selected) {
        selected = n;
        render(true);
      }
    } else {
      const n = Math.max(0, Math.min(DOCK.length - 1, dockSel + d));
      if (n !== dockSel) {
        dockSel = n;
        render(true);
      }
    }
  };

  const activate = () => {
    if (zone === 'dock') {
      sfx.synth('enter');
      DOCK[dockSel].run();
      return;
    }
    const rom = games[selected];
    if (!rom) {
      sfx.synth('enter');
      openLibrary();
      return;
    }
    void openGame(rom);
  };

  const info = () => {
    if (zone !== 'shelf' || !games[selected]) return;
    openInfo(games[selected]);
  };

  const press = (b: PadButton): boolean => {
    if (isBoxOpen() || document.querySelector('.modal-backdrop, .context-menu, dialog[open]')) return false;
    if (isInfoOpen()) {
      if (b === 'B' || b === '+') {
        closeInfo();
        return true;
      }
      return false;
    }
    q('#homePop')?.classList.remove('on');
    if (b === 'L') move(-1);
    else if (b === 'R') move(1);
    else if (b === 'D') {
      if (zone === 'shelf') {
        zone = 'dock';
        render(true);
      }
    } else if (b === 'U') {
      if (zone === 'dock' && games.length) {
        zone = 'shelf';
        render(true);
      }
    } else if (b === 'A') activate();
    else if (b === '+') info();
    else return false; // B: the app's own back
    return true;
  };

  // Keyboard
  const KEYS: Record<string, PadButton> = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', Enter: 'A', ' ': 'A', '+': '+', '=': '+', i: '+', I: '+' };
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement)?.closest?.('input, textarea, select, .modal-backdrop, #infoSheet')) {
      if (isInfoOpen() && (e.key === '+' || e.key === '=') && press('+')) e.preventDefault();
      return;
    }
    const b = e.key === 'Escape' && isInfoOpen() ? 'B' : KEYS[e.key];
    if (b && press(b)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  window.addEventListener('keydown', onKey, true);
  cleanups.push(() => window.removeEventListener('keydown', onKey, true));
  cleanups.push(nav.addPadHook(press));

  // Mouse: first click selects, second opens; wheel moves along the row; right click shows Information.
  tiles.forEach((tile, i) => {
    tile.addEventListener('click', () => {
      if (zone === 'shelf' && selected === i) activate();
      else {
        zone = 'shelf';
        selected = i;
        render(true, true);
      }
    });
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!games[i]) return;
      zone = 'shelf';
      selected = i;
      render();
      if (e.shiftKey) openContextMenu(e.clientX, e.clientY, romMenu(games[i]));
      else openInfo(games[i]);
    });
  });
  let lastWheel = 0;
  shelfEl?.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel < 140) return;
      lastWheel = now;
      zone = 'shelf';
      move((e.deltaY || e.deltaX) > 0 ? 1 : -1);
    },
    { passive: false }
  );
  dockBtns.forEach((b, i) => {
    b.addEventListener('pointerenter', () => {
      if (zone !== 'dock' || dockSel !== i) {
        zone = 'dock';
        dockSel = i;
        render(true);
      }
    });
    b.addEventListener('click', () => {
      zone = 'dock';
      dockSel = i;
      activate();
    });
  });
  q('#homeAddGames')?.addEventListener('click', () => addRomFolder());

  // "+": invite popover (etapa-2 invite flow).
  const pop = q('#homePop')!;
  const renderPop = () => {
    const on = connected(getOnline());
    pop.innerHTML = `
      <h4>${esc(t('home_invite_title'))}</h4>
      <p>${esc(on ? t('home_invite_sub') : t('home_invite_offline'))}</p>
      <button class="btn-primary plate-button" data-act="${on ? 'invite' : 'connect'}">${esc(t(on ? 'home_invite_open' : 'home_invite_connect'))}</button>`;
    pop.querySelector('[data-act]')?.addEventListener('click', (e) => {
      pop.classList.remove('on');
      sfx.synth('enter');
      if ((e.currentTarget as HTMLElement).dataset.act === 'invite') openInviteModal('rede');
      else openSettingsView('online');
    });
  };
  q('#homeInvite')?.addEventListener('click', (e) => {
    e.stopPropagation();
    renderPop();
    sfx.synth('popUp');
    pop.classList.toggle('on');
    if (pop.classList.contains('on')) setTimeout(() => pop.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }), 40);
  });
  const outside = (e: MouseEvent) => {
    if (!pop.contains(e.target as Node)) pop.classList.remove('on');
  };
  document.addEventListener('click', outside);
  cleanups.push(() => document.removeEventListener('click', outside));

  // Session bar and Tailscale status follow the online state.
  const net = q('#homeNet')!;
  cleanups.push(
    mountLive(net, (view) => {
      const on = connected(view);
      net.classList.toggle('off', !on);
      net.querySelector('span')!.textContent = t(on ? 'home_ts_on' : 'home_ts_off');
      q('#homeAvatars')!.innerHTML = avatars();
      q('#homeSession')!.innerHTML = sessionLine();
    })
  );

  // Clock
  const clock = () => {
    const el = q('#homeClock');
    if (el) el.textContent = new Date().toLocaleTimeString(getActiveLanguage(), { hour: '2-digit', minute: '2-digit' });
  };
  clock();
  const clockTimer = setInterval(clock, 15000);
  cleanups.push(() => clearInterval(clockTimer));

  // Controller indicator
  const pad = q('#homePad')!;
  cleanups.push(
    nav.onPadChange((on) => {
      pad.innerHTML = `${icon(on ? 'device-gamepad' : 'keyboard', 22)} ${esc(t(on ? 'home_pad_on' : 'home_pad_off'))}`;
    })
  );

  // Each card takes the width of its own cover; very long images are cropped.
  track?.addEventListener(
    'load',
    (e) => {
      const img = e.target as HTMLImageElement;
      const tile = img.closest<HTMLElement>('.home-tile');
      const rom = games[Number(tile?.dataset.i)];
      if (!tile || !rom || !img.naturalWidth) return;
      const aspect = Math.max(0.5, Math.min(1.6, img.naturalWidth / img.naturalHeight));
      seenAspects.set(rom.artworkUrl || rom.id, aspect);
      tile.style.setProperty('--a', String(aspect));
    },
    true
  );

  const ro = new ResizeObserver(() => render());
  if (shelfEl) ro.observe(shelfEl);
  if (track) ro.observe(track);
  cleanups.push(() => ro.disconnect());
  // Fonts and tile sizes settle a moment after the first paint.
  requestAnimationFrame(() => render());

  return () => cleanups.forEach((fn) => fn());
}
