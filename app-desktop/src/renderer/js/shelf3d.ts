// Bridge between the desktop library and the Emufii 3.0 physical-media stage
// (shared/physical-media/src/stage.js, bundled into vendor/emufii-stage.js).
// The stage draws real 3D game cases over plain HTML tiles: each case follows its
// tile on springs, sways with the speed it moves, and the selected one lifts forward.

import type { RomItem } from '../../main/library/scanner.js';

export interface ShelfItem {
  key: string;
  element: HTMLElement;
  console: string;
  consoleName: string;
  title: string;
  artwork: () => Promise<Record<string, string>>;
}

interface ShelfStageApi {
  setItems(items: ShelfItem[], selectedKey: string | null): void;
  hover(key: string | null): void;
  turn(key: string, yaw: number, pitch: number): boolean;
  release(): void;
  dispose(): void;
}

interface CaseStageApi {
  setItem(item: Omit<ShelfItem, 'element'> | null): void;
  readonly consumedClick: boolean;
  dispose(): void;
}

interface EmufiiStageApi {
  caseAspect(consoleName: string): number | null;
  hasCase(consoleName: string): boolean;
  shelf(host: HTMLElement): ShelfStageApi | null;
  single(host: HTMLElement, fit: HTMLElement | (() => HTMLElement | null), surface?: HTMLElement, before?: Element | null): CaseStageApi | null;
  preload(consoleName: string): void;
  refreshShelf(element: HTMLElement): void;
}

const api = (): EmufiiStageApi | null => (window as any).EmufiiStage || null;

/** Desktop console ids → the stage's console names. */
export function stageConsole(consoleType: string): string {
  const map: Record<string, string> = {
    '3DS': 'three_ds', DS: 'ds', PSP: 'psp', PS2: 'ps2', Wii: 'wii', GameCube: 'gamecube', Switch: 'switch',
    GBA: 'gba', GB: 'gb', NES: 'nes', SNES: 'snes', N64: 'n64', WiiU: 'wiiu', 'Wii U': 'wiiu',
  };
  return map[consoleType] || consoleType.toLowerCase();
}

export function hasCase(consoleType: string): boolean {
  try {
    return !!api()?.hasCase(stageConsole(consoleType));
  } catch {
    return false;
  }
}

/** Width / height of the closed case, used to size the tile the case stands on. */
export function caseAspect(consoleType: string): number | null {
  try {
    return api()?.caseAspect(stageConsole(consoleType)) ?? null;
  } catch {
    return null;
  }
}

const dataUrlCache = new Map<string, Promise<string | null>>();

/** Loads an image and re-encodes it as a data URL (the stage only accepts data URLs). */
export function toDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  if (url.startsWith('data:image/')) return Promise.resolve(url);
  let entry = dataUrlCache.get(url);
  if (entry) return entry;
  const attempt = (cors: boolean) =>
    new Promise<string | null>((resolve) => {
      const img = new Image();
      if (cors) img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        try {
          const max = 1024;
          const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null); // tainted canvas: no CORS on this host
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  // Ask the main process first (works for hosts without CORS headers), then try in the page.
  const viaMain = async () => {
    try {
      return (await (window as any).emufii?.library?.artworkData?.(url)) || null;
    } catch {
      return null;
    }
  };
  entry = viaMain().then(async (r) => r ?? (await attempt(true)));
  dataUrlCache.set(url, entry);
  // A miss (offline, host down) is not remembered: the next look tries again.
  void entry.then((r) => r ?? dataUrlCache.delete(url));
  return entry;
}

/** Covers whose shape differs from the space they fill by more than this are fitted instead of stretched. */
const FIT_TOLERANCE = 1.15;

export function needsFit(width: number, height: number, aspect: number): boolean {
  const ratio = width / height / aspect;
  return Math.max(ratio, 1 / ratio) > FIT_TOLERANCE;
}

const fittedCache = new Map<string, Promise<string>>();

/** The whole image centred over a blurred, darker copy of itself, in the shape of the case. */
function fitToCase(dataUrl: string, aspect: number): Promise<string> {
  const key = `${aspect.toFixed(3)}|${dataUrl}`;
  const known = fittedCache.get(key);
  if (known) return known;
  const made = new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h || !needsFit(w, h, aspect)) return resolve(dataUrl);
      const canvas = document.createElement('canvas');
      canvas.height = 1024;
      canvas.width = Math.round(1024 * aspect);
      const ctx = canvas.getContext('2d')!;
      const cover = Math.max(canvas.width / w, canvas.height / h) * 1.15;
      ctx.filter = 'blur(28px) brightness(0.72)';
      ctx.drawImage(img, (canvas.width - w * cover) / 2, (canvas.height - h * cover) / 2, w * cover, h * cover);
      ctx.filter = 'none';
      const contain = Math.min(canvas.width / w, canvas.height / h);
      ctx.imageSmoothingEnabled = w > 64;
      ctx.drawImage(img, (canvas.width - w * contain) / 2, (canvas.height - h * contain) / 2, w * contain, h * contain);
      resolve(canvas.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
  fittedCache.set(key, made);
  if (fittedCache.size > 60) fittedCache.delete(fittedCache.keys().next().value as string);
  return made;
}

/**
 * The front the 3D shelf and the box print on the case. Square art (the Switch covers) and custom images of any
 * shape are fitted to the case, so nothing is cropped or stretched.
 */
export async function coverFront(rom: RomItem): Promise<string | null> {
  const front = (await toDataUrl(rom.artworkUrl)) || (await toDataUrl(rom.fallbackArtworkUrl));
  const aspect = front ? caseOf(rom) : null;
  return front && aspect ? fitToCase(front, aspect) : front;
}

/** Names a game's case on the stage. The cover is part of it: the stage keeps prints and live cases by this key. */
export function shelfKey(rom: RomItem): string {
  return `${rom.id}|${rom.artworkUrl || ''}`;
}

export function shelfItemFor(rom: RomItem, element: HTMLElement, title: string, consoleName: string): ShelfItem {
  return {
    key: shelfKey(rom),
    element,
    console: stageConsole(rom.console),
    consoleName,
    title,
    artwork: async (): Promise<Record<string, string>> => {
      const front = await coverFront(rom);
      return front ? { front } : {};
    },
  };
}

export function createShelf(host: HTMLElement): ShelfStageApi | null {
  try {
    return api()?.shelf(host) ?? null;
  } catch (err) {
    console.warn('3D shelf unavailable', err);
    return null;
  }
}

export function createSingleCase(host: HTMLElement, fit: HTMLElement): CaseStageApi | null {
  try {
    return api()?.single(host, fit) ?? null;
  } catch (err) {
    console.warn('3D case unavailable', err);
    return null;
  }
}

/** Aspect ratio of the 3D case for this game's console, or null when it keeps a flat cover. */
export function caseOf(rom: RomItem): number | null {
  return hasCase(rom.console) ? caseAspect(rom.console) : null;
}
