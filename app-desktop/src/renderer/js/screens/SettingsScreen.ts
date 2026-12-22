import { mountOnlineSettings } from '../online/OnlineUi.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { t, tCount, gamesLabel, LANGUAGES, applyStaticTranslations } from '../i18n.js';
import { esc } from '../html.js';
import { withTransition } from '../motion.js';
import { resolveTheme } from '../theme.js';
import { ensureEmulator } from '../components/EmulatorDownloadModal.js';
import { openUpdateModal } from '../components/UpdateModal.js';
import { openModal } from '../dialogs.js';
import { EMUFII_ONLINE_ENABLED } from '../../../shared/online.js';
import pkg from '../../../../package.json' with { type: 'json' };

const APP_VERSION: string = (pkg as any).version || '0.2.0';
const LINKS = {
  capivarii: 'https://github.com/LuccasHenrique1/Capivarii',
  capivariiIssues: 'https://github.com/LuccasHenrique1/Capivarii/issues',
  emufii: 'https://github.com/jojodogm-ctrl/emufii',
  noobiez: 'https://github.com/Noobiez16',
  agpl: 'https://www.gnu.org/licenses/agpl-3.0.html',
};

function openLink(url: string) {
  const emuApi = (window as any).emufii;
  if (emuApi?.openExternal) emuApi.openExternal(url);
  else window.open(url, '_blank');
}

// Licence texts bundled with the app (vendor/licenses comes from npm run build:stage).
const LICENSE_TEXTS: Record<string, { label: string; file: string }> = {
  models: { label: 'about_models_credits', file: './vendor/licenses/LICENSES.md' },
  ccby: { label: 'about_license_cc_by', file: './vendor/licenses/CC-BY-4.0.txt' },
  ccbysa: { label: 'about_license_cc_by_sa', file: './vendor/licenses/CC-BY-SA-4.0.txt' },
  cc0: { label: 'about_license_cc0', file: './vendor/licenses/CC0-1.0.txt' },
  three: { label: 'about_license_three', file: './vendor/licenses/THREE-LICENSE.txt' },
  box: { label: 'about_license_box', file: './vendor/box/LICENSES.txt' },
  pdfjs: { label: 'about_license_pdfjs', file: './vendor/box/PDFJS-LICENSE.txt' },
  tabler: { label: 'about_license_tabler', file: './assets/licenses/TABLER-ICONS-LICENSE.txt' },
  sevenzip: { label: 'about_license_7zip', file: './assets/licenses/7-ZIP-LICENSE.txt' },
  font: { label: 'about_license_font', file: './assets/fonts/ROUNDED-MPLUS-OFL.txt' },
};

async function showLicenseText(id: string) {
  const entry = LICENSE_TEXTS[id];
  if (!entry) return;
  let text = '';
  try {
    const res = await fetch(entry.file);
    text = res.ok ? await res.text() : '';
  } catch {}
  const modal = openModal(
    `<h3 class="modal-title">${esc(t(entry.label))}</h3>
     <pre class="license-text">${esc(text || t('license_load_failed'))}</pre>
     <div class="modal-actions"><button class="btn-primary plate-button" data-action="close" data-autofocus>${esc(t('close'))}</button></div>`,
    { width: 720, label: t(entry.label) }
  );
  modal.window.querySelector('[data-action="close"]')?.addEventListener('click', () => modal.close());
}

export type SettingsView = 'general' | 'online' | 'library' | 'consoles' | 'emulators' | 'appearance' | 'about' | 'crashlogs';

let currentView: SettingsView = 'general';
let selectedTargetDir: string = '';

// Mirrors EMULATOR_CATALOG in main/emulators/downloader.ts
const AUTO_DOWNLOADABLE = new Set(['DS', 'GBA', 'PSP', '3DS', 'PS2', 'GameCube', 'Wii']);

export const CONSOLES_LIST = [
  { id: 'Wii', name: 'Nintendo Wii', short: 'Wii', desc: 'RVL • Dolphin (Wiimote & GCPad)' },
  { id: 'GameCube', name: 'Nintendo GameCube', short: 'GC', desc: 'DOL • Dolphin GameCube' },
  { id: 'PS2', name: 'PlayStation 2', short: 'PS2', desc: 'Sony PS2 • PCSX2 DEV9 Local Link' },
  { id: 'PSP', name: 'PlayStation Portable', short: 'PSP', desc: 'Sony PSP • PPSSPP Adhoc P2P' },
  { id: '3DS', name: 'Nintendo 3DS', short: '3DS', desc: 'CTR • Azahar / Citra / Lime3DS' },
  { id: 'DS', name: 'Nintendo DS', short: 'DS', desc: 'NTR • melonDS (Kaeru WFC & Direct)' },
  { id: 'GBA', name: 'Game Boy Advance', short: 'GBA', desc: 'AGB • mGBA (SDL Input)' },
  { id: 'Switch', name: 'Nintendo Switch', short: 'Switch', desc: 'HAC • Eden / Ryujinx (LDN Wireless)' },
];

let pendingView: SettingsView | null = null;

export function resetSettingsView() {
  currentView = pendingView || 'general';
  pendingView = null;
}

/** Open Settings on a given page (e.g. the rail pill opens Online). */
export function openSettingsView(view: SettingsView) {
  currentView = view;
  if (store.get().currentScreen === 'settings') {
    const container = document.querySelector<HTMLElement>('.settings-layout')?.parentElement;
    if (container) renderSettingsScreen(container);
  } else {
    pendingView = view;
    store.navigate('settings');
  }
}

export function renderSettingsScreen(container: HTMLElement) {
  const state = store.get();
  const emuApi = (window as any).emufii;

  const accents: { id: string; name: string; hex: string }[] = [
    { id: 'caramel', name: t('accent_caramel'), hex: '#E3A15F' },
    { id: 'teal', name: t('accent_teal'), hex: '#3FCFC0' },
    { id: 'coral', name: t('accent_coral'), hex: '#EE6FA3' },
    { id: 'cyan', name: t('accent_cyan'), hex: '#38E1FF' },
    { id: 'purple', name: t('accent_purple'), hex: '#8E93EC' },
    { id: 'green', name: t('accent_green'), hex: '#3BC4A6' },
    { id: 'yellow', name: t('accent_yellow'), hex: '#E3A83C' },
    { id: 'red', name: t('accent_red'), hex: '#F0796A' },
    { id: 'blue', name: t('accent_blue'), hex: '#82AFE6' },
  ];

  renderSettingsLayout(container, currentView, state, accents, emuApi);
}

export function updateSegmentedGlider(segEl: HTMLElement, animate: boolean = true) {
  let glider = segEl.querySelector<HTMLElement>('.segmented-glider');
  if (!glider) {
    glider = document.createElement('span');
    glider.className = 'segmented-glider';
    segEl.prepend(glider);
  }
  let activeItem = segEl.querySelector<HTMLElement>('.segmented-item.active');
  if (!activeItem) {
    activeItem = segEl.querySelector<HTMLElement>('.segmented-item');
    if (activeItem) {
      activeItem.classList.add('active');
    } else {
      return;
    }
  }

  const left = activeItem.offsetLeft;
  const top = activeItem.offsetTop;
  const width = activeItem.offsetWidth;
  const height = activeItem.offsetHeight;

  if (width === 0 || height === 0) {
    requestAnimationFrame(() => updateSegmentedGlider(segEl, false));
    return;
  }

  if (!animate) {
    glider.style.transition = 'none';
  } else {
    glider.style.transition =
      'left 300ms cubic-bezier(0.2, 0.9, 0.3, 1.15), width 300ms cubic-bezier(0.2, 0.9, 0.3, 1.15), opacity 150ms ease';
  }

  glider.style.top = `${top}px`;
  glider.style.height = `${height}px`;
  glider.style.left = `${left}px`;
  glider.style.width = `${width}px`;
  glider.style.transform = 'none';
  glider.style.opacity = '1';
}

export function setupAllSegmentedGliders(container: HTMLElement) {
  const controls = container.querySelectorAll<HTMLElement>('.segmented-control');
  controls.forEach((ctrl) => {
    updateSegmentedGlider(ctrl, false);
  });
  if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
    (document as any).fonts.ready.then(() => {
      controls.forEach((ctrl) => updateSegmentedGlider(ctrl, false));
    });
  }
  if (typeof window !== 'undefined' && !(container as any)._gliderWinResizeBound) {
    (container as any)._gliderWinResizeBound = true;
    window.addEventListener(
      'resize',
      () => {
        if (document.body.contains(container)) {
          controls.forEach((ctrl) => updateSegmentedGlider(ctrl, false));
        }
      },
      { passive: true }
    );
  }
}

const SETTINGS_NAV: { view: SettingsView; label: string; icon: string }[] = [
  {
    view: 'general',
    label: 'general',
    icon: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  },
  {
    view: 'online',
    label: 'ol_settings_nav',
    icon: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  },
  {
    view: 'library',
    label: 'library',
    icon: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/><path d="M6 6h10"/><path d="M6 10h10"/>',
  },
  {
    view: 'consoles',
    label: 'consoles',
    icon: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4"/><path d="M8 10v4"/><circle cx="17" cy="10" r="1.5" fill="currentColor"/><circle cx="15" cy="13" r="1.5" fill="currentColor"/>',
  },
  {
    view: 'emulators',
    label: 'emulators',
    icon: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3"/><path d="M15 1v3"/><path d="M9 20v3"/><path d="M15 20v3"/><path d="M20 9h3"/><path d="M20 14h3"/><path d="M1 9h3"/><path d="M1 14h3"/>',
  },
  {
    view: 'appearance',
    label: 'appearance',
    icon: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
  },
  {
    view: 'about',
    label: 'about',
    icon: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  },
  {
    view: 'crashlogs',
    label: 'crash_logs',
    icon: '<rect width="8" height="14" x="8" y="6" rx="4"/><path d="m19 7-3 2"/><path d="m5 7 3 2"/><path d="m19 19-3-2"/><path d="m5 19 3-2"/><path d="M20 13h-4"/><path d="M4 13h4"/><path d="m10 4 1 2"/><path d="m14 4-1 2"/>',
  },
];

function renderSettingsLayout(
  container: HTMLElement,
  view: SettingsView,
  state: any,
  accents: any[],
  emuApi: any
) {
  const scrollTop = container.querySelector('#settingsDetailBody')?.scrollTop ?? 0;
  const sameView = container.querySelector<HTMLElement>('.settings-layout')?.dataset.view === view;
  const navItem = SETTINGS_NAV.find((n) => n.view === view) || SETTINGS_NAV[0];

  container.innerHTML = `
    <div class="settings-layout" data-view="${view}">
      <aside class="settings-sidebar">
        <div class="settings-sidebar-header">
          <button class="settings-round-back-btn" id="btnSettingsBack" title="${t('back')} (Esc)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <h1 class="settings-sidebar-title">${t('settings_title')}</h1>
        </div>
        <nav class="settings-nav" role="tablist" aria-orientation="vertical">
          ${SETTINGS_NAV.map(
            (n) => `
            <button class="settings-nav-item ${n.view === view ? 'active' : ''}" data-settings-view="${n.view}" role="tab" aria-selected="${n.view === view}">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">${n.icon}</svg>
              <span>${t(n.label)}</span>
              ${n.view === 'emulators' ? '<span class="settings-nav-badge" id="navEmuBadge" hidden></span>' : ''}
            </button>
          `
          ).join('')}
        </nav>
      </aside>
      <main class="settings-content" id="settingsDetailBody" role="tabpanel">
        <h2 class="settings-page-title">${t(navItem.label)}</h2>
        ${renderDetailBody(view, state, accents)}
      </main>
    </div>
  `;

  const body = container.querySelector<HTMLElement>('#settingsDetailBody');
  if (body && sameView) body.scrollTop = scrollTop;

  container.querySelectorAll<HTMLElement>('.settings-nav-item').forEach((item) => {
    item.addEventListener('click', () => {
      const next = item.dataset.settingsView as SettingsView;
      if (!next || next === currentView) return;
      sfx.play('click');
      currentView = next;
      withTransition(() => renderSettingsScreen(container));
      if (document.body.dataset.input !== 'mouse') {
        container.querySelector<HTMLElement>(`.settings-nav-item[data-settings-view="${next}"]`)?.focus({ preventScroll: true });
      }
    });
  });

  container.querySelector('.settings-nav')?.addEventListener('keydown', (e) => {
    const ev = e as KeyboardEvent;
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    ev.preventDefault();
    ev.stopPropagation();
    const idx = SETTINGS_NAV.findIndex((n) => n.view === currentView);
    const nextIdx = (idx + (ev.key === 'ArrowDown' ? 1 : -1) + SETTINGS_NAV.length) % SETTINGS_NAV.length;
    container
      .querySelector<HTMLElement>(`.settings-nav-item[data-settings-view="${SETTINGS_NAV[nextIdx].view}"]`)
      ?.click();
  });

  container.querySelector('#btnSettingsBack')?.addEventListener('click', () => {
    sfx.play('click');
    store.goBack();
  });

  if (emuApi?.emulators?.detectAll) {
    emuApi.emulators
      .detectAll()
      .then((all: any) => {
        const emus = Object.values(all || {}) as any[];
        const installed = emus.filter((e) => e.isInstalled).length;
        const badge = container.querySelector<HTMLElement>('#navEmuBadge');
        if (badge && emus.length > 0) {
          badge.hidden = false;
          badge.textContent = `${installed}/${emus.length}`;
          badge.classList.toggle('warn', installed < emus.length);
        }
      })
      .catch(() => {});
  }

  attachDetailListeners(view, container, state, emuApi);
  requestAnimationFrame(() => {
    setupAllSegmentedGliders(container);
    setTimeout(() => setupAllSegmentedGliders(container), 40);
  });
}

function renderDetailBody(view: SettingsView, state: any, accents: any[]): string {
  switch (view) {
    case 'general':
      return renderGeneralPage(state);
    case 'online':
      return '<div class="ol-settings" id="olSettingsHost"></div>';
    case 'library':
      return renderLibraryPage(state);
    case 'consoles':
      return renderConsolesPage(state);
    case 'emulators':
      return renderEmulatorsPage();
    case 'appearance':
      return renderAppearancePage(state, accents);
    case 'about':
      return renderAboutPage(state);
    case 'crashlogs':
      return renderCrashLogsPage();
    default:
      return '';
  }
}

// 1. General page
function renderGeneralPage(state: any): string {
  const currentLang = state.settings.language === 'en' ? 'en' : 'pt-BR';

  return `
    <div class="settings-section-header">${t('general')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('app_language')}</div>
          <div class="settings-sublabel">${t('app_language_sub')}</div>
        </div>
        <div class="segmented-control">
          <span class="segmented-glider"></span>
          ${LANGUAGES
            .map(
              (l) => `
            <button class="segmented-item ${currentLang === l.id ? 'active' : ''}" data-lang-val="${l.id}">
              ${l.name}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    </div>
    ${EMUFII_ONLINE_ENABLED ? renderOnlineSettings(state) : ''}
  `;
}

// Emufii coordinator / WireGuard settings. Kept for etapa 2; hidden while EMUFII_ONLINE_ENABLED is false.
function renderOnlineSettings(state: any): string {
  return `
    <div class="settings-section-header">${t('online_section')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('friend_alerts')}</div>
          <div class="settings-sublabel">${t('friend_alerts_sub')}</div>
        </div>
        <label class="clean-switch">
          <input type="checkbox" id="chkNotifyFriends" ${state.settings.notifyFriends !== false ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>
    </div>

    <div class="settings-section-header">${t('coordinator_url')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('coordinator_url')}</div>
          <div class="settings-sublabel">${t('coordinator_url_sub')}</div>
        </div>
        <div style="display: flex; gap: 8px;">
          <input type="text" id="inputCoordinatorUrl" class="plate" value="${esc(state.settings.coordinatorUrl || '')}" style="padding: 7px 12px; font-size: 12px; width: 220px; border-radius: 10px; color: var(--ink-primary);">
          <button class="btn-secondary plate-button" id="btnSaveCoordUrl" style="height: 32px; padding: 0 14px; font-size: 12px; border-radius: 9999px;">${t('save')}</button>
        </div>
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('server_health')}</div>
          <div class="settings-sublabel">${t('server_health_sub')}</div>
        </div>
        <span class="badge" id="coordHealthBadge" style="font-size: 11px; font-weight: 800; background: rgba(59, 130, 246, 0.15); color: #3b82f6;">${t('checking')}</span>
      </div>
    </div>

    <div class="settings-section-header">WireGuard</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('virtual_interface')}</div>
          <div class="settings-sublabel">${t('virtual_interface_sub')}</div>
        </div>
        <span class="badge" style="font-family: monospace; font-size: 12px; font-weight: 800;">emufii0</span>
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('tunnel_specs')}</div>
          <div class="settings-sublabel">${t('tunnel_specs_sub')}</div>
        </div>
        <span class="badge" style="font-size: 11px; font-weight: 800; background: rgba(16, 185, 129, 0.15); color: #10b981;">OK</span>
      </div>
    </div>
  `;
}

// 2. Library page
function renderLibraryPage(state: any): string {
  const dirs: string[] = state.settings.romDirectories || [];
  const hiddenCount = (state.settings.hiddenRoms || []).length;

  if (!selectedTargetDir || (!dirs.includes(selectedTargetDir) && dirs.length > 0)) {
    selectedTargetDir = dirs[0] || '';
  }


  return `
    <!-- 1. Game Directories Header with Action Buttons -->
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <div class="settings-section-header" style="margin-top: 0; margin-bottom: 0;">${t('game_directories')}</div>
      <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
        <button class="btn-primary plate-button" id="btnAddRomGames" style="height: 28px; padding: 0 12px; font-size: 11px; font-weight: 700; border-radius: 9999px; display: inline-flex; align-items: center; gap: 5px;" title="${t('add_roms')}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>${t('add_roms_btn')}</span>
        </button>
        <button class="btn-secondary plate-button" id="btnSettingsAddDir" style="height: 28px; padding: 0 10px; font-size: 11px; font-weight: 700; border-radius: 9999px;">
          ${t('add_folder')}
        </button>
        <button class="btn-secondary plate-button" id="btnOpenSpecialDir" style="height: 28px; padding: 0 10px; font-size: 11px; font-weight: 700; border-radius: 9999px; color: var(--accent-bright); border-color: var(--accent-subtle);" title="${t('open_special_folder')}">
          ⭐ ${t('vault')}
        </button>
        <button class="btn-secondary plate-button" id="btnRescan" style="height: 28px; padding: 0 10px; font-size: 11px; font-weight: 700; border-radius: 9999px;">
          ${t('rescan_library')}
        </button>
      </div>
    </div>

    <!-- Directories List Card -->
    <div class="settings-clean-group" style="margin-bottom: 14px;">
      <div style="display: flex; flex-direction: column;">
        ${
          dirs.length === 0
            ? `<div style="font-size: 12px; color: var(--ink-secondary); padding: 12px 16px;">${t('no_directories')}</div>`
            : dirs
                .map((dir, idx) => {
                  const isSpecial = /[\\/]Capivarii[\\/]ROMs$/i.test(dir);
                  const isTarget = dir === selectedTargetDir;
                  return `
                    <div class="path-clean-row ${isTarget ? 'target-active' : ''}" style="padding: 8px 14px;">
                      <div class="btnSelectTargetDir" data-dir="${esc(dir)}" style="display: flex; align-items: center; gap: 10px; overflow: hidden; flex: 1; cursor: pointer;" title="${t('set_as_target')}">
                        <div class="target-radio-indicator ${isTarget ? 'active' : ''}">
                          ${isTarget ? '<div class="target-radio-dot"></div>' : ''}
                        </div>
                        ${
                          isSpecial
                            ? `<span class="badge" style="font-size: 9.5px; font-weight: 800; background: rgba(56, 225, 255, 0.15); color: var(--accent-bright); border: 1px solid var(--accent-subtle);">⭐ ${t('vault_badge')}</span>`
                            : `<span class="badge" style="font-size: 9.5px; font-weight: 800; background: var(--plate-bg);">${idx === 0 ? t('primary_badge') : t('folder_badge')}</span>`
                        }
                        ${
                          isTarget
                            ? `<span class="badge" style="font-size: 9px; font-weight: 800; background: var(--accent-bright); color: var(--accent-ink);">${t('selected_target')}</span>`
                            : ''
                        }
                        <span style="font-family: var(--font-family); font-size: 12px; color: var(--ink-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${esc(dir)}">${esc(dir)}</span>
                      </div>
                      <div style="display: flex; align-items: center; gap: 5px; flex-shrink: 0;">
                        <button class="btnPathAddRom plate-button" data-dir="${esc(dir)}" style="height: 24px; padding: 0 8px; font-size: 10.5px; font-weight: 700; border-radius: 9999px; background: rgba(255, 255, 255, 0.06); color: var(--ink-primary); display: inline-flex; align-items: center; gap: 3px;" title="${t('add_roms')}">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                          ${t('add_rom_short')}
                        </button>
                        <button class="btnPathOpenFolder plate-button" data-dir="${esc(dir)}" style="height: 24px; width: 24px; border-radius: 50%; background: rgba(255, 255, 255, 0.06); color: var(--ink-secondary); display: inline-flex; align-items: center; justify-content: center;" title="${t('open_folder')}">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                        </button>
                        ${
                          !isSpecial
                            ? `<button class="btnRemoveDir" data-dir="${esc(dir)}" style="background: transparent; border: none; cursor: pointer; color: var(--compat-broken); font-size: 16px; padding: 0 4px; line-height: 1;" title="${t('remove')}">&times;</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    </div>

    <!-- 2. Library Preferences Header -->
    <div class="settings-section-header" style="margin-top: 14px; margin-bottom: 8px;">${t('library')}</div>

    <!-- Library Preferences Card (Matching General & Appearance) -->
    <div class="settings-clean-group" style="margin-bottom: 0;">
      <!-- SteamGridDB API Key -->
      <div class="settings-clean-row" style="padding: 10px 16px;">
        <div>
          <div class="settings-label">${t('sgdb_key')}</div>
          <div class="settings-sublabel">${t('sgdb_key_sub')}</div>
        </div>
        <div style="display: flex; gap: 6px;">
          <input type="password" id="inputSgdbKey" class="plate" placeholder="${t('sgdb_placeholder')}" value="${esc(state.settings.steamGridDbKey || (typeof localStorage !== 'undefined' ? localStorage.getItem('emufii_sgdb_key') : '') || '')}" style="padding: 5px 10px; font-size: 11px; width: 170px; border-radius: 8px; color: var(--ink-primary);">
          <button class="btn-secondary plate-button" id="btnSaveSgdbKey" style="height: 28px; padding: 0 12px; font-size: 11px; border-radius: 9999px;">${t('save')}</button>
        </div>
      </div>

      <!-- Default Layout -->
      <div class="settings-clean-row" style="padding: 10px 16px;">
        <div>
          <div class="settings-label">${t('default_layout')}</div>
          <div class="settings-sublabel">${t('default_layout_sub')}</div>
        </div>
        <div class="segmented-control">
          <span class="segmented-glider"></span>
          ${(() => {
            const currentLayout = state.settings.libraryLayout || 'grid';
            return ['grid', 'carousel', 'list']
              .map(
                (l) => `
            <button class="segmented-item ${currentLayout === l ? 'active' : ''}" data-layout-val="${l}">
              ${l === 'grid' ? t('layout_grid') : l === 'carousel' ? t('layout_shelf') : t('layout_list')}
            </button>
          `
              )
              .join('');
          })()}
        </div>
      </div>

      <!-- Default Sorting -->
      <div class="settings-clean-row" style="padding: 10px 16px;">
        <div>
          <div class="settings-label">${t('default_sorting')}</div>
          <div class="settings-sublabel">${t('default_sorting_sub')}</div>
        </div>
        <div class="segmented-control">
          <span class="segmented-glider"></span>
          ${(() => {
            const currentSort = state.settings.librarySort || 'console';
            return [
              { id: 'console', name: t('sort_console') },
              { id: 'az', name: t('sort_az') },
              { id: 'date', name: t('sort_short_date') },
            ]
              .map(
                (s) => `
            <button class="segmented-item ${currentSort === s.id ? 'active' : ''}" data-sort-val="${s.id}">
              ${s.name}
            </button>
          `
              )
              .join('');
          })()}
        </div>
      </div>

      <!-- Hide Incompatible -->
      <div class="settings-clean-row" style="padding: 10px 16px;">
        <div>
          <div class="settings-label">${t('hide_incompatible')}</div>
          <div class="settings-sublabel">${t('hide_incompatible_sub')}</div>
        </div>
        <label class="clean-switch">
          <input type="checkbox" id="chkHideIncompatible" ${state.settings.hideIncompatible ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>

      <!-- Hidden Games -->
      <div class="settings-clean-row" style="padding: 10px 16px;">
        <div>
          <div class="settings-label">${t('hidden_games')} (${hiddenCount})</div>
          <div class="settings-sublabel">${t('hidden_games_sub', { count: hiddenCount })}</div>
        </div>
        <button class="btn-secondary plate-button" id="btnRestoreHidden" style="height: 28px; padding: 0 14px; font-size: 11px; border-radius: 9999px;" ${hiddenCount === 0 ? 'disabled style="opacity: 0.5;"' : ''}>
          ${t('restore_hidden')}
        </button>
      </div>
    </div>
  `;
}

// 3. Consoles page
function renderConsolesPage(state: any): string {
  const hiddenConsoles: string[] = state.settings.hiddenConsoles || [];

  return `
    <div class="settings-section-header">${t('supported_systems')}</div>
    <p style="font-size: 13px; color: var(--ink-secondary); margin-bottom: 14px; padding-left: 4px;">
      ${t('consoles_note')}
    </p>
    <div class="settings-clean-group">
      ${CONSOLES_LIST.map((c) => {
        const isVisible = !hiddenConsoles.includes(c.id);
        return `
          <div class="settings-clean-row">
            <div style="display: flex; align-items: center; gap: 12px;">
              <span class="badge" style="font-size: 11px; font-weight: 800; min-width: 54px; text-align: center; background: var(--plate-bg);">${c.short}</span>
              <div>
                <div class="settings-label">${c.name}</div>
                <div class="settings-sublabel">${c.desc}</div>
              </div>
            </div>
            <label class="clean-switch">
              <input type="checkbox" class="chkConsoleToggle" data-console="${c.id}" ${isVisible ? 'checked' : ''}>
              <span class="slider"></span>
            </label>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

// 4. Emulators page
function renderEmulatorsPage(): string {
  return `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
      <div class="settings-section-header" style="margin-bottom: 0;">${t('backends_drivers')}</div>
      <button class="btn-primary plate-button" id="btnDownloadAllEmus" style="height: 28px; min-height: 28px; font-size: 11px; padding: 0 14px; border-radius: 9999px; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; box-shadow: none;">
        ${t('download_all')}
      </button>
    </div>
    <div class="settings-clean-group" id="emulatorsListContainer" style="overflow: hidden; width: 100%;">
      <div style="padding: 24px; text-align: center;"><div class="spinner"></div></div>
    </div>
  `;
}

// 5. Appearance page
function renderAppearancePage(state: any, accents: any[]): string {
  return `
    <div class="settings-section-header">${t('theme_floor')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('theme_floor')}</div>
          <div class="settings-sublabel">${t('theme_floor_sub')}</div>
        </div>
        <div class="segmented-control">
          <span class="segmented-glider"></span>
          ${(() => {
            const rawTheme = state.settings.theme;
            const currentTheme =
              rawTheme === 'day' ? 'light' : rawTheme === 'night' ? 'dark' : rawTheme || 'dark';
            return ['system', 'light', 'dark', 'oled']
              .map(
                (tVal) => `
            <button class="segmented-item ${currentTheme === tVal ? 'active' : ''}" data-theme-val="${tVal}">
              ${t(`theme_${tVal}`)}
            </button>
          `
              )
              .join('');
          })()}
        </div>
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('accent_signature')}</div>
          <div class="settings-sublabel">${t('accent_signature_sub')}</div>
        </div>
        <div class="accent-dots-bar">
          ${accents
            .map(
              (a) => `
            <div class="accent-dot ${state.settings.accent === a.id ? 'active' : ''}" data-accent-val="${a.id}" style="background-color: ${a.hex};" title="${a.name}"></div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('interface_sounds')}</div>
          <div class="settings-sublabel">${t('interface_sounds_sub')}</div>
        </div>
        <label class="clean-switch">
          <input type="checkbox" id="chkSoundEffects" ${state.settings.soundEffects !== false ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('home_volume')}</div>
          <div class="settings-sublabel">${t('home_volume_sub')}</div>
        </div>
        <input type="range" class="settings-range" id="rngSfxVolume" min="0" max="100" step="5"
          value="${Math.round((state.settings.sfxVolume ?? 0.8) * 100)}" aria-label="${t('home_volume')}">
      </div>

      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('fluid_animations')}</div>
          <div class="settings-sublabel">${t('fluid_animations_sub')}</div>
        </div>
        <label class="clean-switch">
          <input type="checkbox" id="chkAnimations" ${state.settings.animations !== false ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>

      ${settingSegment('openAnimation', state.settings.openAnimation || 'full', 'home_open_anim', 'home_open_anim_sub', [
        ['full', 'home_open_anim_full'],
        ['quick', 'home_open_anim_quick'],
        ['off', 'home_open_anim_off'],
      ])}

      ${settingSegment('controllerLayout', state.settings.controllerLayout || 'nintendo', 'home_pad_layout', 'home_pad_layout_sub', [
        ['nintendo', 'home_pad_nintendo'],
        ['xbox', 'home_pad_xbox'],
      ])}
    </div>
  `;
}

/** A row with a segmented choice that writes `settings[key]` (wired in attachDetailListeners by data-setting). */
function settingSegment(key: string, current: string, labelKey: string, subKey: string, options: [string, string][]): string {
  return `
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t(labelKey)}</div>
          <div class="settings-sublabel">${t(subKey)}</div>
        </div>
        <div class="segmented-control">
          <span class="segmented-glider"></span>
          ${options
            .map(
              ([value, k]) =>
                `<button class="segmented-item ${current === value ? 'active' : ''}" data-setting="${key}" data-value="${value}">${t(k)}</button>`
            )
            .join('')}
        </div>
      </div>`;
}

// 6. About page: identity, credits (AGPL attribution), licences and updates.
function renderAboutPage(state: any): string {
  const autoDownload = state.settings?.autoDownloadUpdates !== false;
  const linkBtn = (id: string, label: string, primary = false) =>
    `<button class="${primary ? 'btn-primary' : 'btn-secondary'} plate-button about-link" data-link="${id}">${esc(label)}</button>`;
  const licenseBtn = (id: string) =>
    `<button class="btn-secondary plate-button about-license-btn" data-license="${id}">${esc(t(LICENSE_TEXTS[id].label))}</button>`;
  return `
    <div class="settings-section-header">${t('about')}</div>
    <div class="settings-clean-group about-card">
      <div class="about-card-head">
        <img src="./assets/logo.png" alt="" class="about-logo" draggable="false">
        <div>
          <strong class="about-name">${t('about_card_title')}</strong>
          <span class="about-version">${esc(t('version_label', { version: APP_VERSION }))}</span>
        </div>
      </div>
      <div class="about-body">${t('about_card_body')}</div>
    </div>

    <div class="settings-section-header">${t('about_credits_title')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('about_credits_body')}</div>
          <div class="settings-sublabel">github.com/jojodogm-ctrl/emufii · github.com/Noobiez16</div>
        </div>
      </div>
      <div class="settings-clean-row about-links">
        ${linkBtn('emufii', t('about_link_emufii'))}
        ${linkBtn('noobiez', t('about_link_noobiez'))}
        ${linkBtn('capivarii', t('about_link_source'), true)}
      </div>
    </div>

    <div class="settings-section-header">${t('about_license_title')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">GNU AGPL-3.0</div>
          <div class="settings-sublabel">${t('about_license_body')}</div>
          <div class="settings-sublabel">github.com/LuccasHenrique1/Capivarii</div>
        </div>
        ${linkBtn('agpl', t('about_license_read'))}
      </div>
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('about_third_party_title')}</div>
          <div class="settings-sublabel">${t('about_third_party_body')}</div>
        </div>
      </div>
      <div class="settings-clean-row about-links">
        ${Object.keys(LICENSE_TEXTS).map(licenseBtn).join('')}
      </div>
    </div>

    <div class="settings-section-header">${t('updates_section')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('auto_download_updates')}</div>
          <div class="settings-sublabel">${t('auto_download_updates_sub')}</div>
        </div>
        <label class="clean-switch">
          <input type="checkbox" id="chkAutoDownloadUpdates" ${autoDownload ? 'checked' : ''}>
          <span class="slider"></span>
        </label>
      </div>

      <div class="settings-clean-row">
        <div>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="settings-label">${t('check_updates_title')}</span>
            <span class="badge" id="updateStatusBadge" style="font-size: 10px; font-weight: 800; background: rgba(16, 185, 129, 0.15); color: #10b981; padding: 2px 8px; border-radius: 9999px;">
              ${t('up_to_date_badge')}
            </span>
          </div>
          <div class="settings-sublabel" id="updateStatusSublabel">${t('check_updates_sub')}</div>
        </div>
        <button class="btn-primary plate-button settings-fixed-btn" id="btnCheckForUpdates">
          ${t('check_updates_btn')}
        </button>
      </div>
    </div>

    <div class="settings-section-header">${t('links_section')}</div>
    <div class="settings-clean-group">
      <div class="settings-clean-row">
        <div>
          <div class="settings-label">${t('github_title')}</div>
          <div class="settings-sublabel">${t('github_sub')}</div>
        </div>
        ${linkBtn('capivarii', t('github_btn'))}
      </div>
    </div>
  `;
}

// 7. Crash logs page
function renderCrashLogsPage(): string {
  return `
    <div class="settings-section-header">${t('crash_logs_title')}</div>
    <div class="settings-clean-group" id="crashLogsGroup" style="padding: 24px; display: flex; flex-direction: column; gap: 14px; text-align: center;">
      <div style="width: 52px; height: 52px; border-radius: 50%; background: rgba(56, 225, 255, 0.12); color: #38E1FF; display: flex; align-items: center; justify-content: center; margin: 0 auto;">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      </div>
      <div id="crashLogsStatusArea">
        <strong style="font-size: 15px; color: var(--ink-primary);">${t('crash_logs_empty')}</strong>
        <p style="font-size: 12px; color: var(--ink-secondary); margin-top: 4px;">${t('crash_logs_desc')}</p>
      </div>
      <div id="crashLogsListArea" style="display: none; flex-direction: column; gap: 10px; text-align: left; max-height: 320px; overflow-y: auto;"></div>
      <div style="display: flex; gap: 10px; justify-content: center; margin-top: 8px; flex-wrap: wrap;">
        <button class="btn-primary plate-button" id="btnReportIssue" style="height: 34px; padding: 0 18px; font-size: 12px; border-radius: 9999px;">
          ${t('report_issue')}
        </button>
        <button class="btn-secondary plate-button" id="btnOpenCrashFolder" style="height: 34px; padding: 0 18px; font-size: 12px; border-radius: 9999px;">
          ${t('open_folder')}
        </button>
        <button class="btn-secondary plate-button" id="btnClearCrashLogs" style="height: 34px; padding: 0 18px; font-size: 12px; border-radius: 9999px;">
          ${t('clear_logs')}
        </button>
      </div>
    </div>
  `;
}

// Detail listeners
function attachDetailListeners(view: SettingsView, container: HTMLElement, state: any, emuApi: any) {
  if (view === 'online') {
    const host = container.querySelector<HTMLElement>('#olSettingsHost');
    if (host) mountOnlineSettings(host);
    return;
  }
  if (view === 'general') {
    // Language
    container.querySelectorAll('[data-lang-val]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const target = e.currentTarget as HTMLElement;
        if (target.classList.contains('active')) return;
        sfx.play('toggle');
        const seg = target.closest<HTMLElement>('.segmented-control');
        if (seg) {
          seg.querySelectorAll('.segmented-item').forEach((i) => i.classList.remove('active'));
          target.classList.add('active');
          updateSegmentedGlider(seg, true);
        }
        const val = target.dataset.langVal as any;
        await emuApi.config.updateSettings({ language: val });
        store.set({ settings: { ...store.get().settings, language: val } });
        applyStaticTranslations();
        // Let vibrant glider pill slide smoothly before re-rendering view with new language strings
        setTimeout(() => {
          renderSettingsScreen(container);
        }, 340);
      });
    });

    // Notifications
    container.querySelector('#chkNotifyFriends')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      await emuApi.config.updateSettings({ notifyFriends: checked });
      store.set({ settings: { ...store.get().settings, notifyFriends: checked } });
      sfx.play('toggle');
    });

    // Coordinator URL
    container.querySelector('#btnSaveCoordUrl')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const input = container.querySelector('#inputCoordinatorUrl') as HTMLInputElement;
      const url = input?.value.trim() || '';
      await emuApi.config.updateSettings({ coordinatorUrl: url });
      store.set({ settings: { ...store.get().settings, coordinatorUrl: url } });
      sfx.play('confirm');
      const origText = btn.textContent;
      btn.textContent = '✓ ' + t('save');
      setTimeout(() => {
        btn.textContent = origText;
      }, 1800);
      checkHealth();
    });

    // Check health
    const checkHealth = async () => {
      const badge = container.querySelector('#coordHealthBadge') as HTMLElement;
      if (!badge) return;
      try {
        const health = await emuApi.coordinator.checkHealth();
        if (health && health.ok) {
          badge.textContent = `${t('online')} • ${t('rooms_count', { count: health.count || 0 })}`;
          badge.style.background = 'rgba(16, 185, 129, 0.15)';
          badge.style.color = '#10b981';
        } else {
          badge.textContent = t('offline');
          badge.style.background = 'rgba(239, 68, 68, 0.15)';
          badge.style.color = '#ef4444';
        }
      } catch {
        badge.textContent = t('offline');
        badge.style.background = 'rgba(239, 68, 68, 0.15)';
        badge.style.color = '#ef4444';
      }
    };
    if (EMUFII_ONLINE_ENABLED) checkHealth();
  } else if (view === 'library') {
    // Select Target Directory
    container.querySelectorAll('.btnSelectTargetDir').forEach((el) => {
      el.addEventListener('click', (e) => {
        sfx.play('click');
        const dir = (e.currentTarget as HTMLElement).dataset.dir;
        if (dir) {
          selectedTargetDir = dir;
          renderSettingsScreen(container);
        }
      });
    });

    // Helper to import ROM games into a directory
    const handleAddRoms = async (targetDir: string, triggerBtn?: HTMLElement | null) => {
      let finalDir = targetDir;
      if (!finalDir) {
        const special = await emuApi.library.getSpecialRomDirectory();
        finalDir = special?.path || '';
      }
      sfx.play('click');
      const files = await emuApi.dialog.selectRomFiles();
      if (files && files.length > 0) {
        const origText = triggerBtn ? triggerBtn.textContent : '';
        if (triggerBtn) {
          triggerBtn.textContent = '...';
        }
        try {
          const res = await emuApi.library.importRomFiles(files, finalDir);
          const scanned = await emuApi.library.scan();
          store.set({ roms: scanned });
          sfx.play('confirm');
          if (triggerBtn) {
            triggerBtn.textContent = `✓ ${t('roms_imported', { count: res.count || files.length })}`;
          }
          setTimeout(() => {
            renderSettingsScreen(container);
          }, 1400);
        } catch (err) {
          console.error('Failed to import ROMs:', err);
          if (triggerBtn && origText) triggerBtn.textContent = origText;
        }
      }
    };

    // Add ROM games to selected target
    container.querySelector('#btnAddRomGames')?.addEventListener('click', (e) => {
      handleAddRoms(selectedTargetDir, e.currentTarget as HTMLElement);
    });

    // Quick add ROM games directly from directory row
    container.querySelectorAll('.btnPathAddRom').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const dir = (e.currentTarget as HTMLElement).dataset.dir || selectedTargetDir;
        handleAddRoms(dir, e.currentTarget as HTMLElement);
      });
    });

    // Open Folder in OS file manager
    container.querySelectorAll('.btnPathOpenFolder').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        sfx.play('click');
        const dir = (e.currentTarget as HTMLElement).dataset.dir;
        if (dir) {
          await emuApi.library.openPath(dir);
        }
      });
    });

    // Open Special Directory
    container.querySelector('#btnOpenSpecialDir')?.addEventListener('click', async () => {
      sfx.play('click');
      const special = await emuApi.library.getSpecialRomDirectory();
      if (special && special.path) {
        await emuApi.library.openPath(special.path);
      }
    });

    // Add Folder
    container.querySelector('#btnSettingsAddDir')?.addEventListener('click', async () => {
      sfx.play('click');
      const selected = await emuApi.dialog.selectDirectory();
      if (selected && !store.get().settings.romDirectories.includes(selected)) {
        const dirs = [...store.get().settings.romDirectories, selected];
        await emuApi.config.updateSettings({ romDirectories: dirs });
        selectedTargetDir = selected;
        const scanned = await emuApi.library.scan();
        store.set({ roms: scanned, settings: { ...store.get().settings, romDirectories: dirs } });
        renderSettingsScreen(container);
      }
    });

    // Remove Folder
    container.querySelectorAll('.btnRemoveDir').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        sfx.play('click');
        const dir = (e.currentTarget as HTMLElement).dataset.dir;
        const dirs = store.get().settings.romDirectories.filter((d: string) => d !== dir);
        await emuApi.config.updateSettings({ romDirectories: dirs });
        const scanned = await emuApi.library.scan();
        store.set({ roms: scanned, settings: { ...store.get().settings, romDirectories: dirs } });
        renderSettingsScreen(container);
      });
    });

    // Rescan
    container.querySelector('#btnRescan')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      sfx.play('confirm');
      const origText = btn.textContent;
      btn.textContent = '...';
      btn.disabled = true;
      try {
        const scanned = await emuApi.library.scan();
        store.set({ roms: scanned });
        btn.textContent = `✓ ${gamesLabel(scanned.length)}`;
      } finally {
        setTimeout(() => {
          btn.textContent = origText;
          btn.disabled = false;
        }, 2000);
      }
    });

    // SteamGridDB Key
    container.querySelector('#btnSaveSgdbKey')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const input = container.querySelector('#inputSgdbKey') as HTMLInputElement;
      const key = input?.value.trim() || '';
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('emufii_sgdb_key', key);
      }
      await emuApi.config.updateSettings({ steamGridDbKey: key });
      const curSettings = store.get().settings;
      store.set({ settings: { ...curSettings, steamGridDbKey: key } });
      sfx.play('confirm');

      const origText = btn.textContent;
      const origColor = btn.style.color;
      const origBorder = btn.style.borderColor;
      btn.textContent = t('key_saved');
      btn.style.color = '#10b981';
      btn.style.borderColor = 'rgba(16, 185, 129, 0.5)';
      setTimeout(() => {
        btn.textContent = origText;
        btn.style.color = origColor;
        btn.style.borderColor = origBorder;
      }, 2200);
    });

    // Restore Hidden Games
    container.querySelector('#btnRestoreHidden')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      sfx.play('confirm');
      btn.textContent = '✓ ' + t('restore_hidden');
      btn.disabled = true;
      await emuApi.config.restoreHiddenRoms();
      store.set({ settings: { ...store.get().settings, hiddenRoms: [] } });
      setTimeout(() => {
        renderSettingsScreen(container);
      }, 600);
    });

    // Hide Incompatible
    container.querySelector('#chkHideIncompatible')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      await emuApi.config.updateSettings({ hideIncompatible: checked });
      store.set({ settings: { ...store.get().settings, hideIncompatible: checked } });
      sfx.play('toggle');
    });

    // Layout switcher
    container.querySelectorAll('[data-layout-val]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const target = e.currentTarget as HTMLElement;
        if (target.classList.contains('active')) return;
        sfx.play('toggle');
        const seg = target.closest<HTMLElement>('.segmented-control');
        if (seg) {
          seg.querySelectorAll('.segmented-item').forEach((i) => i.classList.remove('active'));
          target.classList.add('active');
          updateSegmentedGlider(seg, true);
        }
        const val = target.dataset.layoutVal as any;
        await emuApi.config.updateSettings({ libraryLayout: val });
        store.set({ settings: { ...store.get().settings, libraryLayout: val } });
      });
    });

    // Sorting switcher
    container.querySelectorAll('[data-sort-val]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const target = e.currentTarget as HTMLElement;
        if (target.classList.contains('active')) return;
        sfx.play('toggle');
        const seg = target.closest<HTMLElement>('.segmented-control');
        if (seg) {
          seg.querySelectorAll('.segmented-item').forEach((i) => i.classList.remove('active'));
          target.classList.add('active');
          updateSegmentedGlider(seg, true);
        }
        const val = target.dataset.sortVal as any;
        await emuApi.config.updateSettings({ librarySort: val });
        store.set({ settings: { ...store.get().settings, librarySort: val } });
      });
    });
  } else if (view === 'consoles') {
    // Console switches
    container.querySelectorAll('.chkConsoleToggle').forEach((chk) => {
      chk.addEventListener('change', async (e) => {
        sfx.play('toggle');
        const target = e.target as HTMLInputElement;
        const consoleId = target.dataset.console;
        if (!consoleId) return;

        const isVisible = target.checked;
        const hiddenList = await emuApi.config.setConsoleVisible(consoleId, isVisible);
        store.set({ settings: { ...store.get().settings, hiddenConsoles: hiddenList } });
      });
    });
  } else if (view === 'emulators') {
    // Load Emulators list
    const loadEmulators = async () => {
      try {
        const detectedEmulators = await emuApi.emulators.detectAll();
        const emuListEl = container.querySelector('#emulatorsListContainer');
        if (!emuListEl) return;

        const emus = Object.entries(detectedEmulators) as [string, any][];
        emuListEl.innerHTML = emus
          .map(([consoleId, emu]) => {
            const isInstalled = emu.isInstalled;
            const pathLower = (emu.executablePath || '').toLowerCase();
            const isManaged = pathLower.includes('capivarii/emulators') || pathLower.includes('capivarii\\emulators');
            return `
              <div class="emulator-clean-row">
                <div class="emulator-clean-info">
                  <div class="emulator-clean-title-row">
                    <strong class="emulator-clean-name">${emu.name}</strong>
                    <span class="badge" style="font-size: 10px; font-weight: 800; background: var(--plate-bg); padding: 2px 8px; border-radius: 9999px;">${esc(consoleId)}</span>
                    <span class="badge" style="font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 9999px; background: ${
                      isInstalled ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'
                    }; color: ${isInstalled ? '#10b981' : '#ef4444'};">
                      ${isManaged ? t('auto_configured') : isInstalled ? t('ready') : t('missing')}
                    </span>
                  </div>
                  <div class="emulator-clean-path">
                    ${esc(emu.executablePath || (AUTO_DOWNLOADABLE.has(consoleId) ? t('auto_download_ready') : t('not_installed_path')))}
                  </div>
                </div>
                <div class="emulator-clean-actions">
                  <button class="btn-secondary plate-button btnSelectEmuPath" data-console="${esc(consoleId)}" data-name="${esc(emu.name)}">
                    ${t('browse_binary')}
                  </button>
                  ${
                    !isInstalled && AUTO_DOWNLOADABLE.has(consoleId)
                      ? `<button class="btn-primary plate-button btnDownloadEmu" data-console="${esc(consoleId)}">
                          ${t('download_btn')}
                        </button>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('');

        // Attach Select path
        emuListEl.querySelectorAll('.btnSelectEmuPath').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            sfx.play('click');
            const { name: targetName = t('emulators'), console: consoleId } = (e.currentTarget as HTMLElement).dataset;
            if (!consoleId) return;
            const selected = await emuApi.dialog.selectExecutable(targetName);
            if (selected) {
              // Dolphin serves both GameCube and Wii.
              const keys = consoleId === 'GameCube' || consoleId === 'Wii' ? ['GameCube', 'Wii'] : [consoleId];
              const customPaths = { ...store.get().settings.customEmulatorPaths };
              for (const key of keys) customPaths[key] = selected;
              await emuApi.config.updateSettings({ customEmulatorPaths: customPaths });
              store.set({ settings: { ...store.get().settings, customEmulatorPaths: customPaths } });
              loadEmulators();
            }
          });
        });

        // Attach Download
        emuListEl.querySelectorAll('.btnDownloadEmu').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            sfx.play('click');
            const targetConsole = (e.currentTarget as HTMLElement).dataset.console;
            if (targetConsole) {
              await ensureEmulator(targetConsole);
              loadEmulators();
            }
          });
        });
      } catch (err) {
        console.error('Failed to load emulators:', err);
      }
    };

    loadEmulators();

    // Download All
    container.querySelector('#btnDownloadAllEmus')?.addEventListener('click', async (e) => {
      sfx.play('click');
      const btn = e.currentTarget as HTMLButtonElement;
      const origText = btn.textContent;
      btn.textContent = '...';
      btn.disabled = true;
      try {
        const supportedDownloads = ['GameCube', 'PS2', 'PSP', 'DS', 'GBA', '3DS'];
        for (const c of supportedDownloads) {
          await ensureEmulator(c);
        }
        await loadEmulators();
      } finally {
        btn.textContent = origText;
        btn.disabled = false;
      }
    });
  } else if (view === 'appearance') {
    // Themes
    container.querySelectorAll('[data-theme-val]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const target = e.currentTarget as HTMLElement;
        if (target.classList.contains('active')) return;
        sfx.play('toggle');
        const seg = target.closest<HTMLElement>('.segmented-control');
        if (seg) {
          seg.querySelectorAll('.segmented-item').forEach((i) => i.classList.remove('active'));
          target.classList.add('active');
          updateSegmentedGlider(seg, true);
        }
        const val = target.dataset.themeVal as any;
        await emuApi.config.updateSettings({ theme: val });
        store.set({ settings: { ...store.get().settings, theme: val } });
        document.body.dataset.theme = resolveTheme(val);
      });
    });

    // Accents
    container.querySelectorAll('[data-accent-val]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const target = e.currentTarget as HTMLElement;
        if (target.classList.contains('active')) return;
        sfx.play('toggle');
        const bar = target.closest<HTMLElement>('.accent-dots-bar');
        if (bar) {
          bar.querySelectorAll('.accent-dot').forEach((d) => d.classList.remove('active'));
          target.classList.add('active');
        }
        const val = target.dataset.accentVal as any;
        await emuApi.config.updateSettings({ accent: val });
        store.set({ settings: { ...store.get().settings, accent: val } });
        document.body.dataset.accent = val;
        setupAllSegmentedGliders(container);
      });
    });

    // Sound effects
    container.querySelector('#chkSoundEffects')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      await emuApi.config.updateSettings({ soundEffects: checked });
      sfx.setEnabled(checked);
      store.set({ settings: { ...store.get().settings, soundEffects: checked } });
    });

    container.querySelector<HTMLInputElement>('#rngSfxVolume')?.addEventListener('input', (e) => {
      const volume = Number((e.target as HTMLInputElement).value) / 100;
      sfx.setVolume(volume);
    });
    container.querySelector<HTMLInputElement>('#rngSfxVolume')?.addEventListener('change', async (e) => {
      const volume = Number((e.target as HTMLInputElement).value) / 100;
      sfx.setVolume(volume);
      sfx.synth('nav', 3);
      await emuApi.config.updateSettings({ sfxVolume: volume });
      store.set({ settings: { ...store.get().settings, sfxVolume: volume } });
    });

    container.querySelectorAll<HTMLElement>('[data-setting]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.classList.contains('active')) return;
        sfx.play('toggle');
        const seg = btn.closest<HTMLElement>('.segmented-control');
        if (seg) {
          seg.querySelectorAll('.segmented-item').forEach((i) => i.classList.remove('active'));
          btn.classList.add('active');
          updateSegmentedGlider(seg, true);
        }
        const key = btn.dataset.setting as 'openAnimation' | 'controllerLayout';
        const partial = { [key]: btn.dataset.value } as any;
        await emuApi.config.updateSettings(partial);
        store.set({ settings: { ...store.get().settings, ...partial } });
      });
    });

    // Animations
    container.querySelector('#chkAnimations')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      await emuApi.config.updateSettings({ animations: checked });
      store.set({ settings: { ...store.get().settings, animations: checked } });
    });
  } else if (view === 'about') {
    container.querySelector('#chkAutoDownloadUpdates')?.addEventListener('change', async (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      await emuApi.config.updateSettings({ autoDownloadUpdates: checked });
      store.set({ settings: { ...store.get().settings, autoDownloadUpdates: checked } });
      sfx.play('toggle');
    });

    const runUpdateCheck = async (openModalAlways: boolean) => {
      const badge = container.querySelector('#updateStatusBadge') as HTMLElement | null;
      const sublabel = container.querySelector('#updateStatusSublabel') as HTMLElement | null;
      const btn = container.querySelector('#btnCheckForUpdates') as HTMLButtonElement | null;
      if (btn) {
        btn.disabled = true;
        btn.textContent = t('checking');
      }
      if (badge) {
        badge.textContent = t('checking');
        badge.style.background = 'rgba(59, 130, 246, 0.15)';
        badge.style.color = '#3b82f6';
      }
      try {
        const res = await emuApi.updates.check();
        if (res?.updateAvailable) {
          if (badge) {
            badge.textContent = `${t('update_available_badge')} (v${res.latestVersion})`;
            badge.style.background = 'rgba(245, 158, 11, 0.18)';
            badge.style.color = '#f59e0b';
          }
          if (sublabel) {
            sublabel.textContent = t('update_ready_sub', { latest: res.latestVersion, current: res.currentVersion });
          }
          if (openModalAlways) {
            openUpdateModal(res);
          }
        } else {
          if (badge) {
            badge.textContent = `${t('up_to_date_badge')} (v${res?.currentVersion || APP_VERSION})`;
            badge.style.background = 'rgba(16, 185, 129, 0.15)';
            badge.style.color = '#10b981';
          }
          if (sublabel) {
            sublabel.textContent = t('update_latest_sub', { current: res?.currentVersion || APP_VERSION });
          }
          if (openModalAlways && res) {
            openUpdateModal(res);
          }
        }
      } catch {
        if (badge) {
          badge.textContent = t('up_to_date_badge');
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = t('check_updates_btn');
        }
      }
    };

    runUpdateCheck(false);

    container.querySelector('#btnCheckForUpdates')?.addEventListener('click', () => {
      sfx.play('click');
      runUpdateCheck(true);
    });

    container.querySelectorAll<HTMLElement>('[data-link]').forEach((btn) =>
      btn.addEventListener('click', () => {
        sfx.play('click');
        const url = (LINKS as Record<string, string>)[btn.dataset.link || ''];
        if (url) openLink(url);
      })
    );
    container.querySelectorAll<HTMLElement>('[data-license]').forEach((btn) =>
      btn.addEventListener('click', () => {
        sfx.play('click');
        showLicenseText(btn.dataset.license || '');
      })
    );
  } else if (view === 'crashlogs') {
    const loadCrashLogs = async () => {
      const statusArea = container.querySelector('#crashLogsStatusArea') as HTMLElement | null;
      const listArea = container.querySelector('#crashLogsListArea') as HTMLElement | null;
      if (!emuApi?.crashLogs?.list || !listArea || !statusArea) return;
      try {
        const logs = await emuApi.crashLogs.list();
        if (Array.isArray(logs) && logs.length > 0) {
          statusArea.innerHTML = `
            <strong style="font-size: 15px; color: var(--ink-primary);">${tCount('crash_logs_count', logs.length)}</strong>
            <p style="font-size: 12px; color: var(--ink-secondary); margin-top: 4px;">${t('crash_logs_desc')}</p>
          `;
          listArea.style.display = 'flex';
          listArea.innerHTML = logs
            .map(
              (log: any, idx: number) => `
              <div class="plate" style="padding: 12px 14px; border-radius: 14px; background: var(--plate-bg-low);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                  <strong style="font-size: 12px; font-family: monospace; color: var(--ink-primary);">${esc(log.name)}</strong>
                  <button class="btn-secondary plate-button btnCopyCrashLog" data-idx="${idx}" style="height: 24px; padding: 0 10px; font-size: 10px; border-radius: 9999px;">${t('copy')}</button>
                </div>
                <pre style="margin: 0; font-size: 11px; color: var(--ink-secondary); white-space: pre-wrap; word-break: break-word; max-height: 120px; overflow-y: auto;">${esc(log.content)}</pre>
              </div>
            `
            )
            .join('');
          listArea.querySelectorAll('.btnCopyCrashLog').forEach((btn) => {
            btn.addEventListener('click', (e) => {
              const idx = Number((e.currentTarget as HTMLElement).dataset.idx || 0);
              const item = logs[idx];
              if (item?.content) {
                navigator.clipboard.writeText(item.content);
                sfx.play('confirm');
              }
            });
          });
        } else {
          listArea.style.display = 'none';
          listArea.innerHTML = '';
          statusArea.innerHTML = `
            <strong style="font-size: 15px; color: var(--ink-primary);">${t('crash_logs_empty')}</strong>
            <p style="font-size: 12px; color: var(--ink-secondary); margin-top: 4px;">${t('crash_logs_desc')}</p>
          `;
        }
      } catch {}
    };

    loadCrashLogs();

    container.querySelector('#btnReportIssue')?.addEventListener('click', () => {
      sfx.play('click');
      openLink(LINKS.capivariiIssues);
    });
    container.querySelector('#btnOpenCrashFolder')?.addEventListener('click', () => {
      sfx.play('click');
      emuApi?.crashLogs?.openFolder?.();
    });
    container.querySelector('#btnClearCrashLogs')?.addEventListener('click', async (e) => {
      sfx.play('confirm');
      const btn = e.currentTarget as HTMLButtonElement;
      const origText = btn.textContent;
      await emuApi?.crashLogs?.clear?.();
      await loadCrashLogs();
      btn.textContent = '✓ ' + t('cleared');
      btn.disabled = true;
      setTimeout(() => {
        btn.textContent = origText;
        btn.disabled = false;
      }, 1800);
    });
  }
}
