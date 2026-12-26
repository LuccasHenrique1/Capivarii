// Two (or three) Capivarii on ONE PC, to test the squad without a friend. See docs/teste-online.md.
//
//   npm run pack:dev                       (once, and after each change)
//   node scripts/duo.mjs                   lucas (member) + gui (guest)
//   node scripts/duo.mjs lucas carol gui*  a star marks a guest
//   node scripts/duo.mjs lucas gui*+       a plus: not in the network yet, to try signing in and invitations
//   node scripts/duo.mjs lucas gui* bia-   a minus: a friend who is offline
//   node scripts/duo.mjs --clean           forget the test profiles
//   --no-games                             use what is already in .duo/<name>/games
//
// Each app gets its own data folder, APPDATA, user folder, debugging port and network address (127.0.47.x), all under
// app-desktop/.duo. Your library, settings and Tailscale are never touched. The games are empty files with a real
// header, so the emulator is not started: the squad does everything up to that point. Steam is a pretend one too, so
// the Wii U flow (Modo Steam) runs to the end without touching the Steam of this PC.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGames } from './fake-games.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}`));
const value = (name) => flag(name)?.replace(/^[^=]*=?/, '');
const base = path.resolve(value('dir') || path.join(root, '.duo'));
if (flag('clean')) {
  fs.rmSync(base, { recursive: true, force: true });
  console.log('Test profiles removed.');
  process.exit(0);
}

const names = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
const people = names.length ? names : ['lucas', 'gui*'];
const bad = people.find((p) => !/^[a-z]{2,12}[*+-]{0,2}$/.test(p));
if (bad || people.length > 6) {
  console.error(bad ? `Not a name: ${bad}` : 'Six people at most.');
  process.exit(1);
}

const exe = path.resolve(value('exe') || path.join(root, 'release-dev', ...(process.platform === 'win32' ? ['win-unpacked', 'Capivarii.exe'] : ['linux-unpacked', 'capivarii'])));
// Only a dev build obeys CAPIVARII_USER_DATA. A normal one would open the real library, twice.
const code = [path.join(path.dirname(exe), 'resources', 'app.asar'), path.join(path.dirname(exe), 'resources', 'app', 'dist', 'main', 'index.cjs')].find((f) => fs.existsSync(f));
if (!fs.existsSync(exe) || !code || !fs.readFileSync(code).includes('CAPIVARII_TEST_NET')) {
  console.error('This needs a dev build. Run first: npm run pack:dev');
  process.exit(1);
}

const width = Number(value('width') || 960);
const left = Number(value('left') || 0);
people.filter((p) => !p.includes('-')).forEach((person, i) => {
  const name = person.replace(/[*+-]/g, '');
  const dir = path.join(base, name);
  const home = path.join(dir, 'home');
  const data = path.join(dir, 'data');
  const games = path.join(dir, 'games');
  for (const d of [data, path.join(home, 'Documents'), path.join(home, 'Downloads'), path.join(home, 'AppData', 'Roaming'), path.join(home, 'AppData', 'Local')]) fs.mkdirSync(d, { recursive: true });
  if (!flag('no-games')) makeGames(games, ['carol', 'gui'].includes(name) ? name : 'lucas');
  const config = path.join(data, 'config.json');
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, JSON.stringify({ profile: { name: name[0].toUpperCase() + name.slice(1) }, settings: { romDirectories: [games], autoDownloadUpdates: false, onlineFirewallNoticeSeen: !person.includes('+') } }));
  }
  // A pretend Steam (src/main/steam/fakeSteam.ts); Carol has none. --rpw="…" changes what the invitations do (fake-rpw.cjs).
  const steam = path.join(dir, 'steam');
  if (name !== 'carol') {
    fs.mkdirSync(path.join(steam, 'config'), { recursive: true });
    fs.writeFileSync(path.join(steam, 'config', 'loginusers.vdf'), `"users"\n{\n\t"7656119000000010${i}"\n\t{\n\t\t"PersonaName"\t\t"${name}_steam"\n\t}\n}\n`);
  }
  const port = 9470 + i;
  const child = spawn(exe, [`--remote-debugging-port=${port}`, ...(flag('mute') ? ['--mute-audio'] : [])], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      USERPROFILE: home,
      ...(process.platform === 'linux' ? { HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share') } : {}),
      APPDATA: path.join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      CAPIVARII_USER_DATA: data,
      // This app first; everyone else after.
      CAPIVARII_TEST_NET: [person, ...people.filter((p) => p !== person)].join(','),
      ...(name === 'carol' ? {} : { CAPIVARII_FAKE_STEAM: steam }),
      CAPIVARII_FAKE_RPW: path.join(root, 'scripts', 'fake-rpw.cjs'),
      FAKE_RPW: value('rpw') ?? 'late join=6000',
      CAPIVARII_TEST_WINDOW: `${left + i * (width + 10)},40,${width},700`,
    },
  });
  child.unref();
  console.log(`${name}${person.includes('*') ? ' (guest)' : ''}: pid ${child.pid}, debugging port ${port}`);
});
