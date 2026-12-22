// Início (etapa 3), after the approved prototype (docs/prototipo-inicio): session bar, a row of the 12 games
// played last as covers of one height plus "Todos os jogos", a dock of round buttons and the input hints.
import type { RomItem } from '../../../main/library/scanner.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { esc } from '../html.js';
import { t, getActiveLanguage } from '../i18n.js';
import { nav, type PadButton } from '../navigation.js';
import { resolveTheme } from '../theme.js';
import { connected, getOnline, mountLive } from '../online/onlineStore.js';
import { playerPill } from '../players/labels.js';
import { mountHomeSquad } from '../squad/homeSquad.js';
import { caseOf } from '../shelf3d.js';
import { openSettingsView } from './SettingsScreen.js';
import { visibleRoms, romTitle, renderArtwork, romMenu, addRomFolder } from './LibraryScreen.js';
import { openLibrary } from '../library/libraryView.js';
import { openContextMenu } from '../contextMenu.js';
import { openGame, isBoxOpen } from '../home/openFlow.js';
import { openInfo, closeInfo, isInfoOpen } from '../home/infoSheet.js';
import { icon, type IconName } from '../home/icons.js';

let selected = 0;
type Zone = 'top' | 'shelf' | 'squad' | 'dock';
let zone: Zone = 'shelf';
let topSel = 0;
/** Row and button in the squad's panel. */
let cell: [number, number] = [0, 0];
let dockSel = 0;

const DOCK: { icon: IconName; label: string; color: string; run: () => void }[] = [
  { icon: 'users', label: 'home_dock_friends', color: '#ff8a5c', run: () => store.navigate('friends') },
  { icon: 'layout-grid', label: 'home_dock_library', color: '#4cb8f5', run: () => openLibrary() },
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
        <div class="home-people" id="homeSquad"></div>
        <div class="home-status">
          <span class="home-net" id="homeNet"><b></b><span></span></span>
          <span class="home-clock" id="homeClock">--:--</span>
        </div>
      </header>

      <main class="home-center">
        ${
          games.length
            ? `<div class="home-gtitle" id="homeTitle"></div>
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

      <div class="home-squad" id="homeVote"></div>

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
  if (!games.length || zone === 'squad' || zone === 'top') zone = games.length ? 'shelf' : 'dock';
  let ready = false;

  const squad = mountHomeSquad(q('#homeSquad')!, q('#homeVote')!, () => {
    if (ready) render();
  });
  cleanups.push(() => squad.stop());
  // A label corrected here or by a friend, or databases that just arrived, show up without leaving the Home.
  let seenRoms = store.get().roms;
  cleanups.push(
    store.subscribe(() => {
      const roms = store.get().roms;
      if (roms === seenRoms) return;
      seenRoms = roms;
      games.forEach((g, i) => (games[i] = roms.find((r) => r.id === g.id) || g));
      if (ready) render();
    })
  );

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
        const rom = games[selected];
        const note = rom ? squad.note(rom) : '';
        title.innerHTML = zone === 'dock' ? '' : `<span>${esc(rom ? romTitle(rom) : t('home_all_games'))}</span>${rom ? playerPill(rom.players) : ''}${note ? `<small>${esc(note)}</small>` : ''}`;
        title.style.transform = `translateX(${Math.max(0, tile.offsetLeft - shift)}px)`;
      }
    }
    squad.setFocus(zone === 'dock' ? null : games[selected] || null);
    const label = q('#homeDockLabel');
    if (label) label.textContent = zone === 'dock' ? t(DOCK[dockSel].label) : '';
    let focusEl: HTMLElement | undefined;
    if (zone === 'shelf') focusEl = tiles[selected];
    else if (zone === 'dock') focusEl = dockBtns[dockSel];
    else if (zone === 'top') focusEl = squad.topButtons()[topSel] || squad.topButtons()[0];
    else {
      const rows = squad.rows();
      const row = rows[Math.min(cell[0], rows.length - 1)];
      focusEl = row?.[Math.min(cell[1], row.length - 1)];
    }
    if (focusEl && nav.getModality() !== 'mouse' && !document.querySelector('.modal-backdrop') && !isBoxOpen() && !isInfoOpen()) {
      focusEl.focus({ preventScroll: true });
      if (zone === 'squad') focusEl.scrollIntoView({ block: 'nearest' });
    }
    if (sound) zone === 'shelf' ? sfx.synth('nav', selected) : sfx.synth('dock', zone === 'dock' ? dockSel : cell[1]);
  };

  const move = (d: number) => {
    if (zone === 'shelf') {
      const n = Math.max(0, Math.min(tiles.length - 1, selected + d));
      if (n !== selected) {
        selected = n;
        render(true);
      }
    } else if (zone === 'top') {
      topSel = Math.max(0, Math.min(squad.topButtons().length - 1, topSel + d));
      render(true);
    } else if (zone === 'squad') {
      const row = squad.rows()[cell[0]] || [];
      cell = [cell[0], Math.max(0, Math.min(row.length - 1, cell[1] + d))];
      render(true);
    } else {
      const n = Math.max(0, Math.min(DOCK.length - 1, dockSel + d));
      if (n !== dockSel) {
        dockSel = n;
        render(true);
      }
    }
  };

  /** Top pill, games, the squad's panel (one step per row), dock. */
  const climb = (d: 1 | -1) => {
    const rows = squad.rows().length;
    if (zone === 'squad' && cell[0] + d >= 0 && cell[0] + d < rows) cell = [cell[0] + d, cell[1]];
    else {
      const order = (['top', 'shelf', 'squad', 'dock'] as Zone[]).filter((z) => (z !== 'shelf' || games.length) && (z !== 'squad' || rows));
      const next = order[order.indexOf(zone) + d];
      if (!next) return;
      zone = next;
      if (zone === 'squad') cell = [d > 0 ? 0 : rows - 1, 0];
      if (zone === 'top') topSel = 0;
    }
    render(true);
  };

  const activate = () => {
    if (zone === 'top' || zone === 'squad') {
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest('#homeSquad, #homeVote')) el.click();
      return;
    }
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
    if (b === 'L') move(-1);
    else if (b === 'R') move(1);
    else if (b === 'D') climb(1);
    else if (b === 'U') climb(-1);
    else if (b === 'A') activate();
    else if (b === '+') info();
    else return false; // B: the app's own back
    return true;
  };

  // Keyboard
  const KEYS: Record<string, PadButton> = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', Enter: 'A', ' ': 'A', '+': '+', '=': '+', i: '+', I: '+' };
  // A button reached with Tab or the mouse: the arrows go on from there.
  const follow = (e: FocusEvent) => {
    const el = e.target as HTMLElement;
    const top = squad.topButtons().indexOf(el);
    if (top >= 0) [zone, topSel] = ['top', top];
    squad.rows().forEach((row, i) => {
      if (row.includes(el)) {
        zone = 'squad';
        cell = [i, row.indexOf(el)];
      }
    });
  };
  container.addEventListener('focusin', follow);
  cleanups.push(() => container.removeEventListener('focusin', follow));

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

  // The online light.
  const net = q('#homeNet')!;
  cleanups.push(
    mountLive(net, (view) => {
      const on = connected(view);
      net.classList.toggle('off', !on);
      net.querySelector('span')!.textContent = t(on ? 'home_ts_on' : 'home_ts_off');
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
  ready = true;
  requestAnimationFrame(() => render());

  return () => cleanups.forEach((fn) => fn());
}
