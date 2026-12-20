import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { esc } from '../html.js';
import { openContextMenuAt } from '../contextMenu.js';
import { openFloatingPanel } from '../components/FloatingPanel.js';
import { launchOnline, startHostSession, playLocal } from '../components/FactSheet.js';
import { t, getActiveLanguage } from '../i18n.js';
import { EMUFII_ONLINE_ENABLED } from '../../../shared/online.js';
import { onlineSupportFor } from '../../../shared/onlineTypes.js';
import { openHostDialog, mountGameRooms } from '../online/OnlineUi.js';
import {
  paletteFor,
  romTitle,
  getConsoleFriendlyName,
  consoleOf,
  renderArtwork,
  romMenu,
  renameRom,
  parentDir,
} from './LibraryScreen.js';

function formatSize(bytes: number): string {
  if (!bytes) return '—';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

function formatDate(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(getActiveLanguage(), { day: 'numeric', month: 'short', year: 'numeric' });
}

const PLAY_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>';

// One big "Jogar" that opens the game locally, plus "Hospedar" for Capivarii online (Tailscale).
function renderLocalPlayBar(canHost: boolean): string {
  return `
    <section class="game-play-bar plate">
      <div class="game-play-main">
        <button class="btn-primary game-play-btn plate-button" id="btnGamePlay" data-autofocus>
          ${PLAY_ICON}
          <span id="gamePlayLabel">${t('game_play')}</span>
        </button>
        <div class="game-play-hint" id="gamePlayHint">${t('game_play_hint')}</div>
      </div>
      <div class="game-play-options">
        ${
          canHost
            ? `<button class="btn-secondary plate-button game-host-btn" id="btnGameHost">
                 <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
                 ${t('ol_host')}
               </button>`
            : `<span class="ol-muted">${t('ol_host_unsupported')}</span>`
        }
      </div>
    </section>`;
}

function renderSessionPlayBar(hasModes: boolean): string {
  return `
    <section class="game-play-bar plate">
      <div class="game-play-main">
        <button class="btn-primary game-play-btn plate-button" id="btnGamePlay" data-autofocus>
          ${PLAY_ICON}
          <span id="gamePlayLabel">${t('game_create_session')}</span>
        </button>
        <div class="game-play-hint" id="gamePlayHint">${t('game_host_hint')}</div>
      </div>
      <div class="game-play-options">
        ${
          hasModes
            ? `<div class="segmented-mini" role="tablist" aria-label="${esc(t('game_mode_aria'))}">
                 <button role="tab" class="active" data-mode="wireless" aria-selected="true">${t('game_mode_wireless')}</button>
                 <button role="tab" data-mode="online" aria-selected="false">${t('game_mode_online')}</button>
               </div>`
            : ''
        }
        <label class="game-option" id="gamePrivacyRow">
          <span>
            <strong>${t('game_private')}</strong>
            <small>${t('game_private_sub')}</small>
          </span>
          <span class="clean-switch"><input type="checkbox" id="chkGamePrivate"><span class="slider"></span></span>
        </label>
        <button class="btn-secondary plate-button" id="btnGameJoin">${t('join_with_code')}</button>
      </div>
    </section>`;
}

// Steam-style game page: wide banner, one big call to action, details underneath.
export function renderGameScreen(container: HTMLElement) {
  const rom = store.get().selectedRom;
  if (!rom) {
    store.navigate('library');
    return;
  }

  const hasModes = rom.console === 'PSP' || rom.console === 'DS' || rom.console === 'PS2';
  let mode: 'wireless' | 'online' = 'wireless';
  let isPrivate = false;

  const compat = store.get().compatDb[rom.titleId || ''] || store.get().compatDb[rom.productCode || ''];
  const rating = compat?.rating || rom.compatRating || 'perfect';
  const compatLabel = rating === 'broken' ? t('not_working_online') : rating === 'partial' ? t('partially_online') : t('works_online');
  const note = compat?.note || rom.compatNote || '';
  const [c1, c2] = paletteFor(rom.displayName);

  const support = onlineSupportFor(rom.console);
  const onlineCard = EMUFII_ONLINE_ENABLED
    ? `<div class="game-compat ${esc(rating)}">
         <strong>${compatLabel}</strong>
         <p>${esc(note || (rating === 'broken' ? t('compat_broken_note') : rating === 'partial' ? t('compat_partial_note') : t('compat_perfect_note')))}</p>
       </div>`
    : support
    ? `<div class="ol-game-support">
         <p>${esc(support.emulator)} · ${t('ol_mode_rede')}${support.sala ? ` · ${t('ol_mode_sala')}` : ''}
           ${support.experimental ? `<span class="ol-badge warn">${t('ol_experimental')}</span>` : ''}</p>
         ${support.sala ? '' : `<p class="ol-muted">${esc(t('ol_mode_sala_no', { emulator: support.emulator }))}</p>`}
         <h3 class="ol-sub">${t('ol_game_online_rooms')}</h3>
         <div id="gameOnlineRooms"></div>
       </div>`
    : `<p class="ol-muted">${t('ol_host_unsupported')}</p>`;

  container.innerHTML = `
    <div class="page game-page">
      <section class="game-banner" style="--hero-a: ${c1}; --hero-b: ${c2};">
        <div class="game-banner-backdrop">
          ${rom.artworkUrl ? `<img src="${esc(rom.artworkUrl)}" data-fallback="${esc(rom.fallbackArtworkUrl || '')}" alt="" draggable="false">` : ''}
        </div>
        <button class="page-back" id="btnGameBack" title="${esc(t('back'))} (Esc)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="15 18 9 12 15 6"/></svg>
          ${t('game_back')}
        </button>
        <div class="game-banner-body">
          <div class="game-cover">${renderArtwork(rom, 'rom-artwork')}</div>
          <div class="game-heading">
            <div class="hero-eyebrow">${esc(getConsoleFriendlyName(consoleOf(rom)))}</div>
            <h1 class="game-title">${esc(romTitle(rom))}</h1>
            <div class="hero-meta">
              ${EMUFII_ONLINE_ENABLED ? `<span class="hero-compat ${esc(rating)}">${compatLabel}</span>` : ''}
              ${rom.titleId ? `<span>${esc(rom.titleId)}</span>` : ''}
              <span>${formatSize(rom.fileSizeBytes)}</span>
            </div>
          </div>
        </div>
      </section>

      <div class="game-content">
        ${EMUFII_ONLINE_ENABLED ? renderSessionPlayBar(hasModes) : renderLocalPlayBar(!!support)}

        <div class="game-columns">
          <section class="page-card">
            <div class="page-card-head"><h2>${t('about_this_copy')}</h2></div>
            <dl class="game-facts">
              <div><dt>${t('fact_title')}</dt><dd>${esc(romTitle(rom))}</dd></div>
              ${romTitle(rom) !== rom.displayName ? `<div><dt>${t('fact_original_title')}</dt><dd>${esc(rom.displayName)}</dd></div>` : ''}
              <div><dt>${t('fact_console')}</dt><dd>${esc(getConsoleFriendlyName(consoleOf(rom)))}</dd></div>
              <div><dt>${t('fact_game_id')}</dt><dd>${esc(rom.titleId || rom.productCode || '—')}</dd></div>
              <div><dt>${t('fact_size')}</dt><dd>${formatSize(rom.fileSizeBytes)}</dd></div>
              ${rom.addedAt > Date.UTC(2005, 0) ? `<div><dt>${t('fact_added')}</dt><dd>${formatDate(rom.addedAt)}</dd></div>` : ''}
              <div class="wide"><dt>${t('fact_file')}</dt><dd class="selectable" title="${esc(rom.filePath)}">${esc(rom.filePath)}</dd></div>
            </dl>
          </section>

          <section class="page-card">
            <div class="page-card-head"><h2>${t('online_play')}</h2></div>
            ${onlineCard}
            <div class="game-actions-list">
              <button class="game-action" id="btnGameRename">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                ${t('game_rename')} <kbd>F2</kbd>
              </button>
              <button class="game-action" id="btnGameFolder">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                ${t('game_show_folder')}
              </button>
              <button class="game-action" id="btnGameMore">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
                ${t('game_more')}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  `;

  const q = <T extends HTMLElement>(sel: string) => container.querySelector<T>(sel);

  if (EMUFII_ONLINE_ENABLED) {
    const label = q('#gamePlayLabel')!;
    const hint = q('#gamePlayHint')!;
    const privacy = q('#gamePrivacyRow')!;
    const join = q('#btnGameJoin')!;

    const update = () => {
      container.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => {
        const active = b.dataset.mode === mode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      const online = mode === 'online';
      label.textContent = online ? t('game_play_online') : t('game_create_session');
      hint.textContent = online ? t('game_online_hint') : isPrivate ? t('game_private_hint') : t('game_host_hint');
      privacy.hidden = online;
      join.hidden = online;
    };
    update();

    container.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) =>
      b.addEventListener('click', () => {
        if (mode === b.dataset.mode) return;
        sfx.play('toggle');
        mode = b.dataset.mode as typeof mode;
        update();
      })
    );
    q<HTMLInputElement>('#chkGamePrivate')?.addEventListener('change', (e) => {
      sfx.play('toggle');
      isPrivate = (e.target as HTMLInputElement).checked;
      update();
    });
    join.addEventListener('click', () => {
      sfx.play('click');
      openFloatingPanel('join');
    });
  }

  q('#btnGamePlay')?.addEventListener('click', () => {
    sfx.play('confirm');
    if (!EMUFII_ONLINE_ENABLED) playLocal(rom);
    else if (mode === 'online') launchOnline(rom);
    else startHostSession(rom, isPrivate);
  });
  q('#btnGameHost')?.addEventListener('click', () => {
    sfx.play('click');
    openHostDialog(rom as any);
  });
  const roomsHost = q('#gameOnlineRooms');
  const stopRooms = roomsHost
    ? mountGameRooms(roomsHost, { title: romTitle(rom), console: rom.console, titleId: rom.titleId || rom.productCode || null })
    : () => {};
  q('#btnGameBack')?.addEventListener('click', () => {
    sfx.play('click');
    if (!store.goBack()) store.navigate('library');
  });
  q('#btnGameRename')?.addEventListener('click', () => renameRom(rom));
  q('#btnGameFolder')?.addEventListener('click', () => (window as any).emufii.library.openPath(parentDir(rom.filePath)));
  q('#btnGameMore')?.addEventListener('click', (e) =>
    openContextMenuAt(e.currentTarget as HTMLElement, romMenu(rom).slice(3))
  );

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'F2' && !(e.target as HTMLElement).closest('input')) {
      e.preventDefault();
      renameRom(rom);
    }
  };
  window.addEventListener('keydown', onKey);

  const unsubscribe = store.subscribe((state) => {
    const title = container.querySelector('.game-title');
    if (state.currentScreen === 'game' && title && title.textContent !== romTitle(rom)) {
      title.textContent = romTitle(rom);
    }
  });

  return () => {
    window.removeEventListener('keydown', onKey);
    unsubscribe();
    stopRooms();
  };
}
