// The library's shared pieces: names, covers, what is visible, adding games and the per-game actions.
// The screen itself is js/library/libraryView.ts.
import { store, AppState } from '../state.js';
import { sfx } from '../sfx.js';
import { esc } from '../html.js';
import { openFactSheet, playLocal } from '../components/FactSheet.js';
import { t, gamesLabel } from '../i18n.js';
import type { MenuEntry } from '../contextMenu.js';
import { promptText } from '../dialogs.js';
import { toast } from '../toast.js';
import type { RomItem } from '../../../main/library/scanner.js';
import { openInfo } from '../home/infoSheet.js';

type ConsoleGroup = { console: string; roms: RomItem[] };
const CONSOLE_ORDER = ['3DS', 'PSP', 'DS', 'GBA', 'Switch', 'GameCube', 'Wii', 'WiiU', 'PS2'];
const CONSOLE_ART = new Set(['ps2', 'ds', 'gba', 'three_ds', 'wii', 'psp', 'switch', 'gamecube', 'wiiu']);

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  open: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  info: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/>',
  rename: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  hide: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};

export function getConsoleSlug(consoleType: string): string {
  const map: Record<string, string> = {
    '3DS': 'three_ds',
    PSP: 'psp',
    DS: 'ds',
    GBA: 'gba',
    Switch: 'switch',
    GameCube: 'gamecube',
    Wii: 'wii',
    WiiU: 'wiiu',
    PS2: 'ps2',
  };
  return map[consoleType] || consoleType.toLowerCase();
}

/** The console's picture in the rail. GBA and Wii U have Capivarii's own drawings. */
export function consoleArtUrl(consoleType: string, light: boolean): string {
  const slug = getConsoleSlug(consoleType);
  return `assets/consoles/console_${slug}_${light ? 'light' : 'dark'}.${slug === 'gba' || slug === 'wiiu' ? 'svg' : 'webp'}`;
}

export function getConsoleFriendlyName(consoleType: string): string {
  const map: Record<string, string> = {
    '3DS': 'Nintendo 3DS',
    DS: 'Nintendo DS',
    GBA: 'Game Boy Advance',
    PSP: 'PlayStation Portable',
    PS2: 'PlayStation 2',
    Wii: 'Nintendo Wii',
    WiiU: 'Nintendo Wii U',
    GameCube: 'Nintendo GameCube',
    Switch: 'Nintendo Switch',
  };
  return map[consoleType] || consoleType;
}

export const EMUFII_PALETTE: [string, string][] = [
  ['#E3A15F', '#C9813F'],
  ['#EE6FA3', '#C24B7E'],
  ['#6B72E0', '#8E93EC'],
  ['#1FA98B', '#0A4A44'],
  ['#C98A12', '#5A1D3E'],
  ['#5A8FD8', '#6B72E0'],
  ['#F793BC', '#5A1D3E'],
  ['#58B8EF', '#2F8FD6'],
  ['#8E93EC', '#5A1D3E'],
  ['#C24B7E', '#0A4A44'],
  ['#0E9C8F', '#5A1D3E'],
];

export function paletteFor(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return EMUFII_PALETTE[Math.abs(hash) % EMUFII_PALETTE.length];
}

export function shortLabel(displayName: string): string {
  const words = displayName.split(/[\s._-]+/).filter((w) => /[a-z0-9]/i.test(w));
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function romTitle(rom: RomItem): string {
  return store.get().settings.customTitles?.[rom.id] || rom.displayName;
}

export function consoleOf(rom: RomItem): string {
  return rom.console;
}

function isNoise(rom: RomItem): boolean {
  const name = (rom.fileName || rom.displayName || '').toLowerCase();
  return name.startsWith('photo') || name.includes('photos-') || name.includes('screenshot');
}

export function parentDir(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx > 0 ? filePath.slice(0, idx) : filePath;
}

export function visibleRoms(state: AppState): RomItem[] {
  const { settings } = state;
  return state.roms.filter((r) => {
    if (settings.hiddenRoms.includes(r.id) || isNoise(r)) return false;
    if (settings.hiddenConsoles?.includes(consoleOf(r))) return false;
    if (settings.hideIncompatible && r.titleId && state.compatDb[r.titleId]?.playable === false) return false;
    return true;
  });
}

export function consoleGroups(state: AppState): ConsoleGroup[] {
  const map = new Map<string, RomItem[]>();
  for (const r of visibleRoms(state)) {
    const c = consoleOf(r);
    if (!CONSOLE_ART.has(getConsoleSlug(c))) continue;
    if (!map.has(c)) map.set(c, []);
    map.get(c)!.push(r);
  }
  const rank = (c: string) => (CONSOLE_ORDER.includes(c) ? CONSOLE_ORDER.indexOf(c) : 99);
  return [...map.entries()].map(([console, roms]) => ({ console, roms })).sort((a, b) => rank(a.console) - rank(b.console));
}

export function renderArtwork(r: RomItem, imgClass: string, placeholderClass = 'rom-placeholder-art'): string {
  const title = romTitle(r);
  const [c1, c2] = paletteFor(r.displayName);
  return `
    ${r.artworkUrl ? `<img src="${esc(r.artworkUrl)}" data-fallback="${esc(r.fallbackArtworkUrl || '')}" class="${imgClass}" alt="" loading="lazy" draggable="false">` : ''}
    <div class="${placeholderClass}" data-img-fallback style="background: linear-gradient(135deg, ${c1}, ${c2});" ${r.artworkUrl ? 'hidden' : ''}>
      <span class="rom-placeholder-initials">${esc(shortLabel(title))}</span>
    </div>`;
}

export async function rescanLibrary(announce = false) {
  try {
    const scanned = await (window as any).emufii.library.scan();
    store.set({ roms: scanned });
    if (announce) toast(t('library_refreshed', { games: gamesLabel(scanned.length) }), 'success', 2500);
  } catch (err) {
    console.error('Scan failed:', err);
    if (announce) toast(t('scan_failed'), 'error');
  }
}

export async function addRomFiles() {
  const emuApi = (window as any).emufii;
  const selected = await emuApi.dialog.selectRomFiles();
  if (selected?.length) await addGamePaths(selected);
}

export async function addRomFolder() {
  const emuApi = (window as any).emufii;
  const selected = await emuApi.dialog.selectDirectory();
  if (selected) await addGamePaths([selected]);
}

type AddOutcome =
  | { path: string; kind: 'game'; title: string }
  | { path: string; kind: 'folder' | 'archive'; count: number }
  | { path: string; kind: 'emptyFolder'; unsupported: string[] }
  | { path: string; kind: 'unsupported'; ext: string; system: string | null }
  | { path: string; kind: 'archiveNoGame'; unsupported: string[] }
  | { path: string; kind: 'missing' }
  | { path: string; kind: 'error'; message: string };

let adding = false;

/**
 * Adds game files, folders of games and .7z/.zip archives holding a game (unpacked into the
 * Capivarii ROMs folder), then says what was added and, for anything that was not, why.
 */
export async function addGamePaths(paths: string[]) {
  const emuApi = (window as any).emufii;
  if (adding) {
    toast(t('add_busy'), 'info');
    return;
  }
  adding = true;
  let progress: ReturnType<typeof toast> | null = null;
  const stop = emuApi.library.onAddProgress?.((p: { name: string; percent: number }) => {
    const text = t('add_unpacking', { name: p.name, percent: String(p.percent) });
    if (p.percent >= 100) {
      progress?.dismiss();
      progress = null;
    } else if (progress) progress.setMessage(text);
    else progress = toast(text, 'info', 3_600_000);
  });
  try {
    const results: AddOutcome[] = await emuApi.library.addPaths(paths);
    const added = results.reduce(
      (n, r) => n + (r.kind === 'game' ? 1 : r.kind === 'folder' || r.kind === 'archive' ? r.count : 0),
      0
    );
    const config = await emuApi.config.get();
    const scanned = await emuApi.library.scan();
    store.set({ roms: scanned, settings: { ...store.get().settings, ...config.settings } });

    if (added > 0) {
      sfx.play('confirm');
      toast(t('add_done', { games: gamesLabel(added) }), 'success', 3000);
    }
    const name = (p: string) => p.split(/[\\/]/).pop() || p;
    for (const r of results) {
      if (r.kind === 'unsupported') {
        toast(
          r.system ? t('add_other_system', { name: name(r.path), system: r.system }) : t('add_unknown_format', { name: name(r.path), ext: r.ext || '?' }),
          'error',
          9000
        );
      } else if (r.kind === 'missing') {
        toast(t('add_missing', { name: name(r.path) || '?' }), 'error', 10000);
      } else if (r.kind === 'archiveNoGame') {
        toast(
          r.unsupported.length ? t('add_archive_other', { name: name(r.path), system: r.unsupported.join(', ') }) : t('add_archive_nogame', { name: name(r.path) }),
          'error',
          9000
        );
      } else if (r.kind === 'emptyFolder') {
        toast(
          r.unsupported.length ? t('add_folder_other', { name: name(r.path), system: r.unsupported.join(', ') }) : t('add_folder_empty', { name: name(r.path) }),
          'error',
          9000
        );
      } else if (r.kind === 'error') {
        const why = r.message === 'rar' ? t('add_err_rar') : r.message === 'no7z' ? t('add_err_no7z') : r.message;
        toast(t('add_error', { name: name(r.path), why }), 'error', 10000);
      } else if ((r.kind === 'folder' || r.kind === 'archive') && r.count === 0) {
        toast(t('add_archive_nogame', { name: name(r.path) }), 'error', 9000);
      }
    }
    if (!results.length) toast(t('nothing_to_add'), 'info');
  } catch (err) {
    console.error('Add games failed:', err);
    toast(t('add_error', { name: '', why: String((err as Error)?.message || err) }), 'error');
  } finally {
    adding = false;
    stop?.();
    (progress as ReturnType<typeof toast> | null)?.dismiss();
  }
}

/** Rename, copy, show in folder, hide: what the Information sheet keeps under "more". */
export function romTools(rom: RomItem): MenuEntry[] {
  const emuApi = (window as any).emufii;
  const hasCustomTitle = !!store.get().settings.customTitles?.[rom.id];
  return [
    {
      label: t('menu_rename'),
      icon: ICONS.rename,
      hint: 'F2',
      action: () => renameRom(rom),
    },
    ...(hasCustomTitle
      ? [
          {
            label: t('menu_restore_title'),
            icon: ICONS.rename,
            action: async () => {
              await emuApi.config.renameRom(rom.id, '');
              const config = await emuApi.config.get();
              store.set({ settings: { ...store.get().settings, customTitles: config.settings.customTitles } });
            },
          } as MenuEntry,
        ]
      : []),
    {
      label: t('menu_copy_title'),
      icon: ICONS.copy,
      action: () => navigator.clipboard.writeText(romTitle(rom)).then(() => toast(t('title_copied'), 'success', 1500)),
    },
    { label: t('menu_show_folder'), icon: ICONS.folder, action: () => emuApi.library.openPath(parentDir(rom.filePath)) },
    'separator',
    {
      label: t('menu_hide'),
      icon: ICONS.hide,
      hint: 'Del',
      danger: true,
      action: () => hideRom(rom),
    },
  ];
}

export function romMenu(rom: RomItem): MenuEntry[] {
  return [
    { label: t('menu_play'), icon: ICONS.play, action: () => playLocal(rom) },
    { label: t('menu_open'), icon: ICONS.open, hint: 'Enter', action: () => openFactSheet(rom) },
    { label: t('info_title'), icon: ICONS.info, hint: '+', action: () => openInfo(rom) },
    'separator',
    ...romTools(rom),
  ];
}

export async function renameRom(rom: RomItem) {
  const emuApi = (window as any).emufii;
  const value = await promptText({
    title: t('rename_title'),
    description: t('rename_desc', { title: rom.displayName }),
    value: romTitle(rom),
    placeholder: rom.displayName,
    maxLength: 120,
  });
  if (value === null) return;
  await emuApi.config.renameRom(rom.id, value === rom.displayName ? '' : value);
  const config = await emuApi.config.get();
  store.set({ settings: { ...store.get().settings, customTitles: config.settings.customTitles } });
}

export async function hideRom(rom: RomItem) {
  const emuApi = (window as any).emufii;
  await emuApi.config.toggleHideRom(rom.id);
  const config = await emuApi.config.get();
  store.set({ settings: { ...store.get().settings, hiddenRoms: config.settings.hiddenRoms } });
  toast(t('game_hidden', { title: romTitle(rom) }), 'info');
}

