// Opening a game through its box (etapa 3), after the approved prototype (docs/prototipo-inicio):
//   the Home darkens and blurs → the 3.0 viewer shows the case → it opens → "Jogar sozinho" / "Hospedar sala" /
//   "Entrar na sala de <amigo>" → the game comes out → it goes into the Capivarii console at the bottom →
//   the LED lights, a flash, a black screen "Iniciando…" → the emulator really opens → the black screen fades.
// The viewer runs in an iframe (boxViewer.ts) and is only driven by its postMessage protocol.
import type { RomItem } from '../../../main/library/scanner.js';
import { store } from '../state.js';
import { sfx } from '../sfx.js';
import { esc } from '../html.js';
import { t } from '../i18n.js';
import { toast } from '../toast.js';
import { nav, type PadButton } from '../navigation.js';
import { ensureEmulator } from '../components/EmulatorDownloadModal.js';
import { launchLocal, refreshPlayHistory } from '../components/FactSheet.js';
import { onlineSupportFor } from '../../../shared/onlineTypes.js';
import { connected, getOnline, onlineApi } from '../online/onlineStore.js';
import { errText, findLocalRom, friendName, openHostDialog, roomsForGame } from '../online/OnlineUi.js';
import { romTitle, getConsoleFriendlyName, consoleOf } from '../screens/LibraryScreen.js';
import { stageConsole, hasCase, coverFront } from '../shelf3d.js';
import { boxViewer, type BoxEvent } from './boxViewer.js';
import { openInfo, closeInfo, isInfoOpen } from './infoSheet.js';
import { EMULATOR } from './emulatorNames.js';
import { icon } from './icons.js';

type Mode = 'solo' | 'host' | 'join';
type Phase = 'idle' | 'opening' | 'open' | 'inserting' | 'launching' | 'closing';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

let overlay: HTMLElement | null = null;
let flash: HTMLElement | null = null;
let black: HTMLElement | null = null;
let phase: Phase = 'idle';
let current: RomItem | null = null;
let seq = 0;
let unhook: (() => void) | null = null;
let returnFocus: HTMLElement | null = null;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => overlay!.querySelector<T>(sel)!;

/** Builds the overlay and loads the viewer hidden, so the first box opens without waiting for its models. */
export function preloadBox() {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.className = 'box-overlay';
  overlay.id = 'boxOverlay';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  overlay.innerHTML = `
    <div class="box-stage"></div>
    <div class="box-head"><p class="box-console-name"></p><h2 class="box-title"></h2></div>
    <div class="box-hint">${esc(t('box_click_game'))}</div>
    <div class="box-acts" role="group"></div>
    <div class="box-hints">
      <span><kbd>B</kbd><span class="box-hint-back">${esc(t('home_hint_back'))}</span></span>
      <span class="box-hint-spin">${esc(t('home_hint_spin'))}</span>
      <span><kbd>A</kbd><span class="box-hint-a">${esc(t('box_play_solo'))}</span><kbd>+</kbd><span class="box-hint-info">${esc(t('box_info'))}</span></span>
    </div>
    <div class="box-slab" aria-hidden="true"><div class="box-slot"></div><span class="box-led"></span><span class="box-brand">CAPIVARII</span></div>`;
  document.body.appendChild(overlay);
  flash = document.createElement('div');
  flash.className = 'box-flash';
  document.body.appendChild(flash);
  black = document.createElement('div');
  black.className = 'box-black';
  black.setAttribute('aria-live', 'polite');
  black.innerHTML = `<div><div class="box-spin"></div><h3></h3><p></p></div>`;
  document.body.appendChild(black);
  boxViewer.preload($('.box-stage'));
  boxViewer.on(onBoxEvent);
}

export function isBoxOpen(): boolean {
  return phase !== 'idle';
}

function animationMode(): 'full' | 'quick' | 'off' {
  const s = store.get().settings;
  // "Reduzir animações" (animations off) opens the game right away, like "Desligada".
  if (s.animations === false) return 'off';
  return s.openAnimation || 'full';
}

function emulatorOf(rom: RomItem): string {
  return onlineSupportFor(rom.console)?.emulator || EMULATOR[rom.console] || getConsoleFriendlyName(consoleOf(rom));
}

/** The friend hosting this very game, if any. */
function hostFriend(rom: RomItem) {
  const rooms = roomsForGame(getOnline(), { title: romTitle(rom), console: rom.console, titleId: rom.titleId || rom.productCode || null });
  return rooms[0] || null;
}

/** Opens `rom` the way the settings say: through the box, straight to the insertion, or right away. */
export async function openGame(rom: RomItem, mode: Mode = 'solo') {
  if (phase !== 'idle') return;
  closeInfo(false);
  const anim = animationMode();
  if (anim === 'off' || !hasCase(rom.console)) {
    // No 3D case for this console (or no animation wanted): go straight to the black screen and the emulator.
    sfx.synth('enter');
    await launch(rom, mode, false);
    return;
  }
  if (mode === 'solo' && !(await ensureEmulator(rom.console))) return;
  await openBox(rom, anim === 'quick' ? mode : null);
}

async function payloadFor(rom: RomItem) {
  const front = await coverFront(rom);
  return {
    console: stageConsole(rom.console),
    title: romTitle(rom),
    reducedMotion: false,
    artwork: front ? { front, media: front } : {},
  };
}

/** `quick` set: skip the open box and its buttons, go straight to the insertion with that mode. */
async function openBox(rom: RomItem, quick: Mode | null) {
  preloadBox();
  const my = ++seq;
  phase = 'opening';
  current = rom;
  returnFocus = document.activeElement as HTMLElement | null;
  sfx.synth('enter');

  $('.box-console-name').textContent = getConsoleFriendlyName(consoleOf(rom)).toUpperCase();
  $('.box-title').textContent = romTitle(rom);
  renderActs(rom);
  $('.box-hint').classList.remove('on');
  $('.box-acts').classList.remove('on');
  $('.box-slab').classList.remove('glow', 'lit');
  overlay!.classList.add('on');
  overlay!.inert = false;
  overlay!.setAttribute('aria-hidden', 'false');
  hookInput();
  await wait(20);
  overlay!.classList.add('show');

  const payload = await payloadFor(rom);
  if (my !== seq) return;
  let res = await boxViewer.open(payload);
  if (res === 'unavailable' && my === seq) {
    await wait(400);
    res = await boxViewer.open(payload);
  }
  if (my !== seq) return;
  if (res !== 'ready') {
    // The viewer could not show this box twice in a row: open the game without the animation.
    await hideOverlay();
    await launch(rom, quick || 'solo', false);
    return;
  }
  boxViewer.reveal(true, 300);
  overlay!.classList.add('ready');
  await wait(380);
  if (my !== seq) return;
  boxViewer.set({ open: true });
  sfx.synth('boxOpen');
  if (quick) {
    await wait(500);
    if (my !== seq) return;
    phase = 'open';
    void insert(quick);
    return;
  }
  await wait(950);
  if (my !== seq) return;
  phase = 'open';
  $('.box-hint').classList.add('on');
  $('.box-acts').classList.add('on');
  setTimeout(() => {
    if (phase === 'open') $<HTMLButtonElement>('.box-acts .main')?.focus({ preventScroll: true });
  }, 60);
}

/** The cover of the game in the open box changed on the Information sheet: print the new one on the case. */
export async function refreshBoxCover(rom: RomItem) {
  if (current?.id !== rom.id) return;
  current = rom;
  if (phase !== 'open') return;
  const my = seq;
  const payload = await payloadFor(rom);
  if (my !== seq || phase !== 'open') return;
  const res = await boxViewer.open(payload);
  if (my !== seq || phase !== 'open' || res !== 'ready') return;
  boxViewer.reveal(true, 200);
  boxViewer.set({ open: true });
}

function renderActs(rom: RomItem) {
  const friend = hostFriend(rom);
  const support = onlineSupportFor(rom.console);
  const acts = $('.box-acts');
  acts.innerHTML = `
    <button class="main" data-mode="solo">${icon('player-play', 16)}${esc(t('box_play_solo'))}</button>
    ${support ? `<button data-mode="host">${icon('world', 16)}${esc(t('box_host'))}</button>` : ''}
    ${friend ? `<button data-mode="join">${icon('login', 16)}${esc(t('box_join', { name: friendName(friend) }))}</button>` : ''}
    <button class="round" data-mode="info" aria-label="${esc(t('box_info'))}" title="${esc(t('box_info'))}">${icon('info-circle', 18)}</button>`;
  acts.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
    b.addEventListener('click', () => {
      const m = b.dataset.mode;
      if (m === 'info') showInfo();
      else void insert(m as Mode);
    })
  );
}

function showInfo() {
  if (!current || phase !== 'open') return;
  openInfo(current, () => void insert('solo'));
}

async function insert(mode: Mode) {
  if (phase !== 'open' || !current) return;
  const rom = current;
  const my = seq;
  // Hosting and joining need Tailscale: without it, the etapa-2 dialog explains what is missing.
  if (mode === 'host' && !connected(getOnline())) {
    await closeBox();
    openHostDialog(rom as any);
    return;
  }
  if (mode === 'solo' && !(await ensureEmulator(rom.console))) return;
  if (my !== seq || phase !== 'open') return;
  phase = 'inserting';
  sfx.synth('enter');
  $('.box-hint').classList.remove('on');
  $('.box-acts').classList.remove('on');
  (overlay as any)._mode = mode;
  boxViewer.set({ extracted: true });
  sfx.synth('lift');
  await wait(1000);
  if (my !== seq) return;
  $('.box-slab').classList.add('glow');
  boxViewer.insert();
  // The viewer always ends an insertion with 'inserted'; if it never comes, do not leave the user stuck.
  setTimeout(() => {
    if (my === seq && phase === 'inserting') void finishInsert();
  }, 6000);
}

function onBoxEvent(e: BoxEvent) {
  if (phase === 'idle') return;
  if (e.event === 'cue') {
    if (/touch|contact|drop|ready/.test(e.name)) {
      sfx.synth('touch');
      rumble(60, 0.35);
    } else {
      sfx.synth('seat');
      rumble(120, 0.8);
    }
  } else if (e.event === 'inserted') {
    void finishInsert();
  } else if (e.event === 'tap') {
    if (phase === 'open') void insert('solo');
  } else if (e.event === 'key') {
    // Keys pressed while the iframe has focus (after dragging the box).
    const map: Record<string, PadButton> = { Escape: 'B', Backspace: 'B', Enter: 'A', ' ': 'A', '+': '+', '=': '+', i: '+', I: '+', ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D' };
    const b = map[e.key];
    if (b) press(b);
  }
}

function rumble(ms: number, strength: number) {
  try {
    for (const pad of navigator.getGamepads?.() || []) {
      (pad as any)?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
    }
  } catch {}
}

async function finishInsert() {
  if (phase !== 'inserting' || !current) return;
  phase = 'launching';
  const rom = current;
  const mode: Mode = (overlay as any)._mode || 'solo';
  $('.box-slab').classList.add('lit');
  sfx.synth('launch');
  await wait(450);
  await launch(rom, mode, true);
}

function blackText(rom: RomItem, mode: Mode): [string, string] {
  const emulator = emulatorOf(rom);
  if (mode === 'host') return [t('box_hosting'), t('box_hosting_sub', { emulator })];
  if (mode === 'join') {
    const f = hostFriend(rom);
    return [t('box_joining', { name: f ? friendName(f) : '' }), t('box_joining_sub', { emulator })];
  }
  return [t('box_starting', { title: romTitle(rom) }), t('box_opening_in', { emulator })];
}

/** Black screen + the real launch. `fromBox`: there is an overlay to take down behind the black screen. */
async function launch(rom: RomItem, mode: Mode, fromBox: boolean) {
  preloadBox();
  if (!fromBox) {
    if (mode === 'solo' && !(await ensureEmulator(rom.console))) return;
    if (mode === 'host' && !connected(getOnline())) {
      openHostDialog(rom as any);
      return;
    }
  }
  const my = ++seq;
  phase = 'launching';
  current = rom;
  const [title, sub] = blackText(rom, mode);
  black!.querySelector('h3')!.textContent = title;
  black!.querySelector('p')!.textContent = sub;
  if (fromBox) {
    flash!.classList.remove('go');
    void flash!.offsetWidth;
    flash!.classList.add('go');
    await wait(250);
  }
  black!.classList.add('on');
  const shownAt = Date.now();

  const run = (async (): Promise<{ ok: boolean; error?: string }> => {
    if (mode === 'solo') return launchLocal(rom);
    const game = {
      console: rom.console,
      title: romTitle(rom),
      titleId: rom.titleId || rom.productCode || null,
      discId: rom.discId || rom.titleId || null,
      ps2ElfCrc: rom.ps2ElfCrc || null,
    };
    if (mode === 'host') {
      const res = await onlineApi().host({ romPath: rom.filePath, ...game, mode: 'rede' });
      return res?.ok ? { ok: true } : { ok: false, error: errText(res?.code || 'unexpected', res?.detail) };
    }
    const friend = hostFriend(rom);
    if (!friend) return { ok: false, error: errText('unexpected') };
    const local = (findLocalRom(friend.presence!.room!.game) as RomItem | null) || rom;
    const res = await onlineApi().join({
      friendId: friend.id,
      romPath: local.filePath,
      console: friend.presence!.room!.console,
      title: romTitle(local),
      titleId: local.titleId || local.productCode || friend.presence!.room!.game.titleId || null,
      discId: local.discId || local.titleId || null,
      ps2ElfCrc: local.ps2ElfCrc || null,
    });
    return res?.ok ? { ok: true } : { ok: false, error: errText(res?.code || 'unexpected', res?.detail) };
  })();

  // The emulator usually reports in a second or two; never keep the black screen past 15 s.
  const result = await Promise.race([run, wait(15000).then(() => ({ ok: true, slow: true }) as { ok: boolean; error?: string })]);
  await wait(Math.max(0, 1400 - (Date.now() - shownAt)));
  if (my !== seq) return;

  // Take the box down behind the black screen, then fade the black screen into the Home.
  if (fromBox) {
    boxViewer.close();
    overlay!.classList.remove('show', 'on', 'ready');
    overlay!.inert = true;
    overlay!.setAttribute('aria-hidden', 'true');
    $('.box-slab').classList.remove('glow', 'lit');
  }
  flash!.classList.remove('go');
  black!.classList.remove('on');
  unhookInput();
  phase = 'idle';
  current = null;
  restoreFocus();
  void refreshPlayHistory();
  if (!result.ok) {
    sfx.synth('back');
    toast(`${t('box_failed')}: ${result.error || ''}`.replace(/:\s*$/, ''), 'error', 6000);
  } else if (mode === 'host') {
    store.navigate('sessions');
  } else if (mode === 'join') {
    store.navigate('sessions');
  }
}

/** Ⓑ / Esc with the box open: it closes on its hinge, then the overlay fades. */
export async function closeBox() {
  if (phase !== 'open' && phase !== 'opening') return;
  const was = phase;
  phase = 'closing';
  const my = ++seq;
  sfx.synth('back');
  closeInfo(false);
  $('.box-hint').classList.remove('on');
  $('.box-acts').classList.remove('on');
  if (was === 'open') {
    boxViewer.set({ open: false });
    await wait(450);
  }
  if (my !== seq) return;
  await hideOverlay();
}

async function hideOverlay() {
  const my = seq;
  overlay!.classList.remove('show');
  await wait(330);
  if (my !== seq) return;
  overlay!.classList.remove('on', 'ready');
  overlay!.inert = true;
  overlay!.setAttribute('aria-hidden', 'true');
  $('.box-slab').classList.remove('glow', 'lit');
  boxViewer.close();
  unhookInput();
  phase = 'idle';
  current = null;
  restoreFocus();
}

function restoreFocus() {
  const back = returnFocus;
  returnFocus = null;
  if (back?.isConnected) back.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ input while the box is up

function press(b: PadButton): boolean {
  if (phase === 'idle') return false;
  if (isInfoOpen()) {
    if (b === 'B' || b === '+') {
      closeInfo();
      return true;
    }
    return false; // the sheet's own buttons and arrows
  }
  if (phase !== 'open') return true; // during the opening, the insertion and the launch: nothing
  const acts = $('.box-acts');
  if (b === 'B') void closeBox();
  else if (b === '+') showInfo();
  else if (b === 'A') {
    const f = document.activeElement as HTMLElement | null;
    if (f && acts.contains(f)) f.click();
    else void insert('solo');
  } else if (b === 'L' || b === 'R') {
    const buttons = Array.from(acts.querySelectorAll<HTMLButtonElement>('button'));
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = buttons[Math.max(0, Math.min(buttons.length - 1, (i < 0 ? 0 : i) + (b === 'R' ? 1 : -1)))];
    if (next && next !== document.activeElement) {
      next.focus({ preventScroll: true });
      sfx.synth('dock', buttons.indexOf(next));
    }
  }
  return true;
}

const KEYS: Record<string, PadButton> = {
  Escape: 'B',
  Backspace: 'B',
  Enter: 'A',
  ' ': 'A',
  '+': '+',
  '=': '+',
  i: '+',
  I: '+',
  ArrowLeft: 'L',
  ArrowRight: 'R',
  ArrowUp: 'U',
  ArrowDown: 'D',
};

function onKey(e: KeyboardEvent) {
  if (phase === 'idle' || e.ctrlKey || e.metaKey || e.altKey) return;
  // A dialog opened from the box (emulator download, rename…) keeps its own keys.
  if (document.querySelector('.modal-backdrop, .context-menu, dialog[open]')) return;
  const b = KEYS[e.key];
  if (!b) return;
  if (isInfoOpen() && b !== 'B' && !(b === '+' && e.key !== 'i' && e.key !== 'I')) return;
  if (press(b)) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

function hookInput() {
  if (unhook) return;
  window.addEventListener('keydown', onKey, true);
  const off = nav.addPadHook((b) => press(b));
  unhook = () => {
    window.removeEventListener('keydown', onKey, true);
    off();
  };
}

function unhookInput() {
  unhook?.();
  unhook = null;
}
