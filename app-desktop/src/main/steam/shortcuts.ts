// Steam's list of games that are not from Steam: userdata/<account>/config/shortcuts.vdf, a binary file.
//   0x00 key\0 ... 0x08   a map        0x01 key\0 text\0   a text        0x02 key\0 int32le   a number
// Everything already in the file is kept byte for byte: text is handled as latin1, one character per byte, and a file
// that cannot be rebuilt exactly as it was is left alone. (docs/etapa-6-confirmado.md)
type Value = Entry[] | string | number;
interface Entry {
  key: string;
  value: Value;
}

const MAP = 0;
const TEXT = 1;
const INT = 2;
const END = 8;

export interface SteamGame {
  /** gameKey(): the same game always gets the same shortcut, wherever the file or the emulator is. */
  key: string;
  title: string;
  exe: string;
  args: string[];
}

const toBytes = (s: string) => Buffer.from(s, 'utf8').toString('latin1');
const fromBytes = (s: string) => Buffer.from(s, 'latin1').toString('utf8');

export function parseVdf(data: Buffer): Entry[] {
  let at = 0;
  const text = () => {
    const end = data.indexOf(0, at);
    if (end < 0) throw new Error('shortcuts.vdf: unfinished text');
    const s = data.toString('latin1', at, end);
    at = end + 1;
    return s;
  };
  const map = (depth: number): Entry[] => {
    if (depth > 8) throw new Error('shortcuts.vdf: too deep');
    const out: Entry[] = [];
    for (;;) {
      if (at >= data.length) throw new Error('shortcuts.vdf: unfinished');
      const type = data[at++];
      if (type === END) return out;
      const key = text();
      if (type === MAP) out.push({ key, value: map(depth + 1) });
      else if (type === TEXT) out.push({ key, value: text() });
      else if (type === INT) {
        if (at + 4 > data.length) throw new Error('shortcuts.vdf: unfinished number');
        out.push({ key, value: data.readInt32LE(at) });
        at += 4;
      } else throw new Error(`shortcuts.vdf: unknown field type ${type}`);
    }
  };
  const root = map(0);
  if (at !== data.length) throw new Error('shortcuts.vdf: something after the end');
  return root;
}

export function writeVdf(root: Entry[]): Buffer {
  const parts: Buffer[] = [];
  const text = (s: string) => parts.push(Buffer.from(`${s}\0`, 'latin1'));
  const map = (entries: Entry[]) => {
    for (const { key, value } of entries) {
      parts.push(Buffer.from([Array.isArray(value) ? MAP : typeof value === 'string' ? TEXT : INT]));
      text(key);
      if (Array.isArray(value)) map(value);
      else if (typeof value === 'string') text(value);
      else {
        const n = Buffer.alloc(4);
        n.writeInt32LE(value | 0);
        parts.push(n);
      }
    }
    parts.push(Buffer.from([END]));
  };
  map(root);
  return Buffer.concat(parts);
}

function crc32(text: string): number {
  let c = -1;
  for (const byte of Buffer.from(text, 'utf8')) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

/** The shortcut's number inside Steam. Steam wants the highest bit on: that is what tells it from a store game. */
export const shortcutId = (key: string) => (crc32(`capivarii:${key}`) | 0x80000000) >>> 0;

/** What steam://rungameid/ takes for a shortcut. */
export const runGameId = (appid: number) => ((BigInt(appid >>> 0) << 32n) | 0x02000000n).toString();

/** Arguments as one command line: Windows paths cannot hold a quote, so quoting what has a space is enough. */
const windowsLine = (args: string[]) => args.map((a) => (/[\s&()]/.test(a) ? `"${a}"` : a)).join(' ');

/**
 * On Linux Steam hands the line to a shell, so what a shell would read into is held in single quotes. Cemu goes through
 * XWayland, where Steam's overlay and the request to close its window work.
 */
export const linuxLine = (args: string[]) => `GDK_BACKEND=x11 %command% ${args.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ')}`;

const field = (entries: Entry[], key: string) => entries.find((e) => e.key.toLowerCase() === key.toLowerCase());
function put(entries: Entry[], key: string, value: Value) {
  const old = field(entries, key);
  if (old) old.value = value;
  else entries.push({ key, value });
}

function wanted(g: SteamGame): [string, Value][] {
  if (g.exe.startsWith('flatpak ')) {
    const [, ...first] = g.exe.split(' ');
    return wanted({ ...g, exe: '/usr/bin/flatpak', args: [...first, ...g.args] });
  }
  const dir = g.exe.replace(/[\\/][^\\/]*$/, '');
  return [
    ['appid', shortcutId(g.key) | 0],
    ['AppName', toBytes(g.title)],
    ['Exe', toBytes(`"${g.exe}"`)],
    ['StartDir', toBytes(`"${dir}"`)],
    ['LaunchOptions', toBytes(g.exe.startsWith('/') ? linuxLine(g.args) : windowsLine(g.args))],
  ];
}

function newEntry(g: SteamGame): Entry[] {
  const all: [string, Value][] = [
    ...wanted(g).slice(0, 4),
    ['icon', ''], ['ShortcutPath', ''], ...wanted(g).slice(4), ['IsHidden', 0], ['AllowDesktopConfig', 1], ['AllowOverlay', 1], ['OpenVR', 0],
    ['Devkit', 0], ['DevkitGameID', ''], ['DevkitOverrideAppID', 0], ['LastPlayTime', 0], ['FlatpakAppID', ''], ['tags', [{ key: '0', value: 'Capivarii' }]],
  ];
  return all.map(([key, value]) => ({ key, value }));
}

/** The person may rename a shortcut in Steam: the name is not a reason to write the file again. */
const upToDate = (entry: Entry[], g: SteamGame) => wanted(g).every(([key, value]) => key === 'AppName' || field(entry, key)?.value === value);

function open(data: Buffer | null): { root: Entry[]; list: Entry[] } {
  const root = data?.length ? parseVdf(data) : [];
  if (data?.length && !writeVdf(root).equals(data)) throw new Error('shortcuts.vdf: would not survive being written again');
  const found = field(root, 'shortcuts');
  if (found && !Array.isArray(found.value)) throw new Error('shortcuts.vdf: not a list');
  if (found) return { root, list: found.value as Entry[] };
  const list: Entry[] = [];
  root.push({ key: 'shortcuts', value: list });
  return { root, list };
}

const ours = (list: Entry[], g: SteamGame) => list.map((e) => e.value).find((v): v is Entry[] => Array.isArray(v) && field(v, 'appid')?.value === (shortcutId(g.key) | 0));

/** Is this game there, ready to open? */
export function hasShortcut(data: Buffer | null, g: SteamGame): boolean {
  const entry = ours(open(data).list, g);
  return !!entry && upToDate(entry, g);
}

/** The file with these games in it. Throws when the file is not one this can safely change. */
export function addShortcuts(data: Buffer | null, games: SteamGame[]): Buffer {
  const { root, list } = open(data);
  for (const g of games) {
    const entry = ours(list, g);
    if (entry) {
      if (!upToDate(entry, g)) for (const [key, value] of wanted(g)) if (key !== 'AppName') put(entry, key, value);
    } else {
      const next = Math.max(-1, ...list.map((e) => Number(e.key)).filter(Number.isInteger)) + 1;
      list.push({ key: String(next), value: newEntry(g) });
    }
  }
  return writeVdf(root);
}

/** For tests and logs: name, program and options of every shortcut. */
export function listShortcuts(data: Buffer): { appid: number; name: string; exe: string; options: string }[] {
  const text = (e: Entry[], k: string) => fromBytes(String(field(e, k)?.value ?? ''));
  return open(data).list.flatMap(({ value }) => (Array.isArray(value) ? [{ appid: Number(field(value, 'appid')?.value ?? 0) >>> 0, name: text(value, 'AppName'), exe: text(value, 'Exe'), options: text(value, 'LaunchOptions') }] : []));
}
