// Faces and the leader's crown (docs/design-squad/Coroa.dc.html): original art, the same everywhere.
import { esc, initials } from '../html.js';
import { t } from '../i18n.js';
import { getSquad } from './store.js';

const COLORS = [
  ['#f1c27d', '#5a3a12'],
  ['#8fd3c7', '#0f4b42'],
  ['#ffb3a7', '#5c1d14'],
  ['#c3b1ff', '#2c1d63'],
  ['#ffe08a', '#5b4500'],
  ['#9fd3ff', '#0b3558'],
];

/** Everyone keeps their colour on every PC: it comes from the name. */
export function colorOf(name: string): [string, string] {
  let h = 0;
  for (const c of name.trim().toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length] as [string, string];
}

const CROWN_SIZE: [number, number, number, number][] = [
  // avatar, crown, top, right
  [72, 36, -18, -12],
  [60, 30, -16, -12],
  [52, 28, -15, -11],
  [36, 20, -10, -8],
  [24, 15, -8, -7],
];

export function crown(avatar: number, pop = false): string {
  const [, size, top, right] = CROWN_SIZE.find(([a]) => avatar >= a) || CROWN_SIZE[CROWN_SIZE.length - 1];
  const mini = avatar <= 24;
  const w = mini ? 2.4 : 2.2;
  const balls = mini
    ? ''
    : [[2.6, 8.4], [12, 5], [21.4, 8.4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.7" fill="#ffe08a" stroke="#fff" stroke-width="1.4"/>`).join('');
  return `<svg class="sq-crown${pop ? ' pop' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" role="img" aria-label="${esc(t('sq_leader'))}" style="top:${top}px;right:${right}px"><path d="M3.6 17.6 2.6 8.4 8 12.2 12 5 16 12.2 21.4 8.4 20.4 17.6Z" fill="#ffc93c" stroke="#fff" stroke-width="${w}" stroke-linejoin="round"/><rect x="3.6" y="16.6" width="16.8" height="4" rx="1.6" fill="#f2a81d" stroke="#fff" stroke-width="${w}"/>${balls}</svg>`;
}

export function face(name: string, size: number, opts: { picture?: string | null; leader?: boolean; pop?: boolean; guest?: boolean; ring?: string; dot?: boolean } = {}): string {
  const [bg, ink] = colorOf(name);
  const ring = opts.leader ? '#ffc93c' : opts.ring;
  return `<span class="sq-face" title="${esc(name)}" style="--s:${size}px">
    <span class="sq-pic" style="background:${bg};color:${ink};${ring ? `border:3px solid ${ring}` : ''}">${opts.picture ? `<img src="${esc(opts.picture)}" alt="" draggable="false">` : initials(name)}</span>
    ${opts.leader ? crown(size, opts.pop) : ''}
    ${opts.guest ? `<span class="sq-guest">${esc(t('sq_guest'))}</span>` : ''}
    ${opts.dot ? '<i class="sq-dot"></i>' : ''}
  </span>`;
}

/** The picture of someone in the squad, when they have one. */
export function pictureOf(id: string): string | null {
  return getSquad()?.faces[id] || null;
}
