// The "Informações" sheet: what the old game page showed (this copy's details, rename, show in folder, more,
// online support and friends' rooms), sliding in from the right over the Home, the Library or an open box.
import type { RomItem } from '../../../main/library/scanner.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { esc } from '../html.js';
import { t, getActiveLanguage } from '../i18n.js';
import { openContextMenuAt } from '../contextMenu.js';
import { onlineSupportFor } from '../../../shared/onlineTypes.js';
import { mountGameRooms } from '../online/OnlineUi.js';
import { romTitle, getConsoleFriendlyName, consoleOf, renderArtwork, romMenu, renameRom, parentDir } from '../screens/LibraryScreen.js';
import { icon } from './icons.js';

let sheet: HTMLElement | null = null;
let current: RomItem | null = null;
let cleanup: (() => void) | null = null;
let returnFocus: HTMLElement | null = null;
let onPlay: ((rom: RomItem) => void) | null = null;

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

function formatDate(ms: number, withTime = false): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(getActiveLanguage(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function ensureSheet(): HTMLElement {
  if (sheet) return sheet;
  sheet = document.createElement('aside');
  sheet.className = 'info-sheet';
  sheet.id = 'infoSheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'false');
  sheet.setAttribute('aria-hidden', 'true');
  sheet.inert = true;
  document.body.appendChild(sheet);
  return sheet;
}

export function isInfoOpen(): boolean {
  return !!sheet?.classList.contains('on');
}

export function infoRom(): RomItem | null {
  return isInfoOpen() ? current : null;
}

/**
 * Opens the sheet for `rom`. `play` is what its "Jogar" button does (the box flow passes its own, so the sheet
 * over an open box plays that box).
 */
export function openInfo(rom: RomItem, play?: (rom: RomItem) => void) {
  const el = ensureSheet();
  cleanup?.();
  current = rom;
  onPlay = play || null;
  if (!isInfoOpen()) returnFocus = document.activeElement as HTMLElement | null;

  const support = onlineSupportFor(rom.console);
  const lastPlayed = store.get().settings.playHistory?.[rom.filePath] || 0;
  const title = romTitle(rom);
  el.setAttribute('aria-label', `${t('info_title')}: ${title}`);
  el.innerHTML = `
    <button class="info-x" data-act="close" aria-label="${esc(t('info_close'))}" title="${esc(t('info_close'))}">${icon('x', 18)}</button>
    <div class="info-head">
      <div class="info-cover">${renderArtwork(rom, 'rom-artwork')}</div>
      <div>
        <span class="info-eyebrow">${esc(getConsoleFriendlyName(consoleOf(rom)).toUpperCase())}</span>
        <h3 class="info-title">${esc(title)}</h3>
      </div>
    </div>
    <div class="info-actions">
      <button class="btn-primary plate-button" data-act="play" data-autofocus>${icon('player-play', 16)} ${t('info_play')}</button>
      <button class="info-icon-btn" data-act="rename" title="${esc(t('game_rename'))} (F2)" aria-label="${esc(t('game_rename'))}">${icon('pencil', 18)}</button>
      <button class="info-icon-btn" data-act="folder" title="${esc(t('game_show_folder'))}" aria-label="${esc(t('game_show_folder'))}">${icon('folder', 18)}</button>
      <button class="info-icon-btn" data-act="more" title="${esc(t('game_more'))}" aria-label="${esc(t('game_more'))}">${icon('dots', 18)}</button>
    </div>
    <dl class="info-facts">
      ${title !== rom.displayName ? `<dt>${t('fact_original_title')}</dt><dd>${esc(rom.displayName)}</dd>` : ''}
      <dt>${t('fact_console')}</dt><dd>${esc(getConsoleFriendlyName(consoleOf(rom)))}</dd>
      <dt>${t('info_emulator')}</dt><dd>${esc(support?.emulator || '—')}</dd>
      <dt>${t('fact_game_id')}</dt><dd class="selectable">${esc(rom.titleId || rom.productCode || '—')}</dd>
      <dt>${t('fact_size')}</dt><dd>${formatSize(rom.fileSizeBytes)}</dd>
      <dt>${t('info_last_played')}</dt><dd>${lastPlayed ? formatDate(lastPlayed, true) : t('info_never_played')}</dd>
      ${rom.addedAt > Date.UTC(2005, 0) ? `<dt>${t('fact_added')}</dt><dd>${formatDate(rom.addedAt)}</dd>` : ''}
      <dt>${t('fact_file')}</dt><dd class="selectable info-path" title="${esc(rom.filePath)}">${esc(rom.filePath)}</dd>
    </dl>
    <section class="info-online">
      <h4>${t('info_online')}</h4>
      ${
        support
          ? `<p>${esc(support.emulator)} · ${t('ol_mode_rede')}${support.sala ? ` · ${t('ol_mode_sala')}` : ''}
               ${support.experimental ? `<span class="ol-badge warn">${t('ol_experimental')}</span>` : ''}</p>
             ${support.sala ? '' : `<p class="ol-muted">${esc(t('ol_mode_sala_no', { emulator: support.emulator }))}</p>`}
             <h5 class="ol-sub">${t('ol_game_online_rooms')}</h5>
             <div class="info-rooms" id="infoRooms"></div>`
          : `<p class="ol-muted">${t('info_online_none')}</p>`
      }
    </section>`;

  const q = (sel: string) => el.querySelector<HTMLElement>(sel);
  q('[data-act="close"]')?.addEventListener('click', () => closeInfo());
  q('[data-act="play"]')?.addEventListener('click', () => {
    const play = onPlay;
    closeInfo(false);
    if (play) play(rom);
    else void import('./openFlow.js').then((m) => m.openGame(rom));
  });
  q('[data-act="rename"]')?.addEventListener('click', () => renameRom(rom));
  q('[data-act="folder"]')?.addEventListener('click', () => (window as any).emufii.library.openPath(parentDir(rom.filePath)));
  q('[data-act="more"]')?.addEventListener('click', (e) => openContextMenuAt(e.currentTarget as HTMLElement, romMenu(rom).slice(3)));

  const roomsHost = q('#infoRooms');
  const stopRooms = roomsHost
    ? mountGameRooms(roomsHost, { title, console: rom.console, titleId: rom.titleId || rom.productCode || null })
    : () => {};
  // A rename shows up right away.
  const unsubscribe = store.subscribe(() => {
    const h = el.querySelector('.info-title');
    if (current && h && h.textContent !== romTitle(current)) h.textContent = romTitle(current);
  });
  cleanup = () => {
    stopRooms();
    unsubscribe();
  };

  if (!isInfoOpen()) sfx.synth('popUp');
  el.inert = false;
  el.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => el.classList.add('on'));
  setTimeout(() => q('[data-act="play"]')?.focus({ preventScroll: true }), 60);
}

export function closeInfo(sound = true) {
  if (!sheet || !isInfoOpen()) return;
  if (sound) sfx.synth('back');
  sheet.classList.remove('on');
  sheet.setAttribute('aria-hidden', 'true');
  sheet.inert = true;
  cleanup?.();
  cleanup = null;
  const back = returnFocus;
  returnFocus = null;
  if (back?.isConnected) back.focus({ preventScroll: true });
}

/** F2 renames the game the sheet shows. */
export function infoKey(e: KeyboardEvent): boolean {
  if (!isInfoOpen() || !current) return false;
  if (e.key === 'F2') {
    renameRom(current);
    return true;
  }
  return false;
}
