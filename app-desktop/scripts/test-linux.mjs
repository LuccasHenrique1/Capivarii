// Self-tests for the Linux side: settings folders, the user's controller mappings staying as they are, Eden as an
// AppImage and finding running programs. No emulator is needed. Run: npm run test:linux
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

if (process.platform !== 'linux') {
  console.log('Only on Linux: skipped');
  process.exit(0);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-linux-'));
const src = (f) => JSON.stringify(path.join(root, 'src/main', f));
fs.writeFileSync(path.join(dir, 'entry.ts'), ['emulators/linuxPaths.ts', 'emulators/linuxControllers.ts', 'emulators/x11.ts', 'online/eden.ts', 'online/linuxSetup.ts', 'online/tailscale.ts', 'emulators/linuxPads.ts', 'emulators/gameExit.ts', 'emulators/cemuConfig.ts', 'steam/linuxClient.ts', 'steam/shortcuts.ts', 'linuxUpdate.ts'].map((f) => `export * from ${src(f)};`).join('\n'));
await build({ entryPoints: [path.join(dir, 'entry.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'bundle.mjs'), logLevel: 'error' });
const m = await import(pathToFileURL(path.join(dir, 'bundle.mjs')).href);

let failed = 0;
const check = (name, got, want = true) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};
const text = (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8');

// --- Folders ---
const APPIMAGE = '/opt/Eden-Linux-v0.2.1-amd64-gcc-standard.AppImage';
process.env.XDG_CONFIG_HOME = path.join(dir, 'cfg');
check('Eden: XDG folder', m.edenConfigPath(APPIMAGE), path.join(dir, 'cfg/eden/qt-config.ini'));
check('Azahar: XDG folder', m.azaharConfigPath('/usr/bin/azahar'), path.join(dir, 'cfg/azahar-emu/qt-config.ini'));
check('Flatpak: its own folder', m.linuxConfigDir('flatpak run org.DolphinEmu.dolphin-emu', 'dolphin-emu'), path.join(os.homedir(), '.var/app/org.DolphinEmu.dolphin-emu/config/dolphin-emu'));
delete process.env.XDG_CONFIG_HOME;
check('without XDG_CONFIG_HOME: ~/.config', m.linuxConfigDir('/usr/bin/x', 'x'), path.join(os.homedir(), '.config/x'));

// --- Eden ---
check('Eden is recognized', ['/usr/bin/eden', APPIMAGE, 'flatpak run dev.eden_emu.eden', '/usr/bin/ryujinx', '/opt/edenish.AppImage'].map(m.isEdenExe), [true, true, true, false, false]);
check('the AppImage hosts a room', m.roomCommandFor(APPIMAGE), { exe: APPIMAGE, leadingArgs: ['--room'] });

// --- Programs started from inside our own AppImage ---
const inside = m.outsideEnv({ APPDIR: '/tmp/.mount_x', APPIMAGE: '/a', HOME: '/h', PATH: '/tmp/.mount_x:/tmp/.mount_x/usr/sbin:/usr/bin', LD_LIBRARY_PATH: '/tmp/.mount_x/usr/lib' });
check('our AppImage folders stay out of the emulators', inside, { HOME: '/h', PATH: '/usr/bin' });
check('outside an AppImage nothing changes', m.outsideEnv({ PATH: '/usr/bin', LD_LIBRARY_PATH: '/x' }), { PATH: '/usr/bin', LD_LIBRARY_PATH: '/x' });

const started = m.emulatorEnv({ DISPLAY: ':0', QT_QPA_PLATFORM: 'wayland', PATH: '/usr/bin' });
check('emulators run on the X11 side, without update questions', [started.QT_QPA_PLATFORM, started.SDL_VIDEODRIVER, started.DISABLE_AUTO_UPDATES, started.PATH], ['xcb', 'x11', '1', '/usr/bin']);
check('without X11 the display is left alone', m.emulatorEnv({ QT_QPA_PLATFORM: 'wayland' }).QT_QPA_PLATFORM, 'wayland');

// --- Updates ---
const files = ['Capivarii-Setup-0.5.0-x64.exe', 'Capivarii-0.5.0-arm64.AppImage', 'Capivarii-0.5.0-x86_64.AppImage', 'Capivarii-0.5.0-amd64.deb', 'Capivarii-0.5.0-x64.tar.gz'].map((name) => ({ name }));
check('each copy updates to its own kind', [['appimage', 'x64'], ['appimage', 'arm64'], ['deb', 'x64'], ['deb', 'arm64'], [null, 'x64']].map(([k, a]) => m.pickLinuxAsset(files, k, a)?.name ?? null), ['Capivarii-0.5.0-x86_64.AppImage', 'Capivarii-0.5.0-arm64.AppImage', 'Capivarii-0.5.0-amd64.deb', null, null]);
check('which kind this copy is', [m.linuxKind({ APPIMAGE: '/a' }, '/nowhere'), m.linuxKind({}, '/nowhere'), m.linuxKind({}, '/etc/passwd')], ['appimage', null, 'deb']);
const appImage = path.join(dir, 'Capivarii.AppImage');
fs.writeFileSync(appImage, 'old');
const fresh = m.besideAppImage({ APPIMAGE: appImage });
fs.writeFileSync(fresh, 'new');
const digest = `sha256:${createHash('sha256').update('new').digest('hex')}`;
check('a download that is not the release is refused', [await m.checkDigest(fresh, digest).then(() => 'ok'), await m.checkDigest(fresh, `sha256:${'0'.repeat(64)}`).catch(() => 'refused')], ['ok', 'refused']);
m.putInPlace(fresh, appImage);
check('the new AppImage takes the old name and can run', [fs.readFileSync(appImage, 'utf8'), (fs.statSync(appImage).mode & 0o111) > 0, fs.existsSync(fresh)], ['new', true, false]);
check('a folder of someone else: not in place', m.besideAppImage({ APPIMAGE: '/usr/bin/env' }), null);

// --- Eden and Azahar: questions ---
const qt = path.join(dir, 'qt', 'qt-config.ini');
m.quietQtSettings(qt, m.EDEN_QUIET);
check('Eden: no questions from the first run', ['[UI]', 'confirmStop=2', 'confirmStop\\default=false', 'check_for_updates=false'].every((l) => text('qt', 'qt-config.ini').split('\n').includes(l)));
fs.writeFileSync(qt, '[UI]\nconfirmClose=true\nconfirmClose\\default=false\n');
m.quietQtSettings(qt, { UI: { confirmClose: 'false' } });
check("a choice of the user stays", text('qt', 'qt-config.ini'), '[UI]\nconfirmClose=true\nconfirmClose\\default=false\n');

// --- X11 ---
const field = (t) => [Buffer.from([t.length >> 8, t.length & 255]), Buffer.from(t, 'latin1')];
const auth = (number, cookie) => Buffer.concat([Buffer.from([1, 0]), ...field('pc'), ...field(number), ...field('MIT-MAGIC-COOKIE-1'), ...field(cookie)]);
check('Xauthority: the cookie of this display', m.xauthCookie(Buffer.concat([auth('1', 'one'), auth('0', 'zero')]), '0')?.toString(), 'zero');
check('Xauthority: cut short', m.xauthCookie(auth('0', 'zero').subarray(0, 12), '0'), null);
check('no X11: nothing was asked to close', await (async () => { const d = process.env.DISPLAY; delete process.env.DISPLAY; const n = await m.closeX11Windows([1]); if (d) process.env.DISPLAY = d; return n; })(), 0);

// --- Tailscale ---
const release = (id, like = '') => m.installCommand(`NAME="X"\nID=${id}\n${like && `ID_LIKE="${like}"\n`}`).split(' && ')[0];
check('install command for each family', [release('cachyos', 'arch'), release('fedora'), release('ubuntu', 'debian'), release('almalinux', 'rhel centos fedora'), m.installCommand('').split(' && ')[0]], ['sudo pacman -S --needed tailscale', 'sudo dnf install tailscale', ...Array(3).fill('curl -fsSL https://tailscale.com/install.sh | sh')]);
check('the first sign-in keeps the permission of this account', m.linuxLogin('/usr/bin/tailscale', false), { file: '/usr/bin/tailscale', args: ['up', '--timeout=10m', `--operator=${m.userName()}`] });
const other = m.linuxLogin('/usr/bin/tailscale', true);
check('another account: as root, taking the permission along', !other || (other.args.includes('login') && other.args.some((a) => a.startsWith('--operator='))));
check('a refusal for lack of permission is told apart', ["Access denied: prefs write access denied", "use 'sudo tailscale set --operator=$USER' once", 'timeout'].map(m.needsOperator), [true, true, false]);

// --- Dolphin ---
const dolphin = path.join(dir, 'dolphin');
m.configureDolphin(dolphin, null);
check('Dolphin: no controller, no mapping', fs.readdirSync(dolphin), ['GFX.ini']);
m.configureDolphin(dolphin, 'Pad A');
check('Dolphin: first mapping', /^\[GCPad1\]\nDevice = evdev\/0\/Pad A\n/.test(text('dolphin', 'GCPadNew.ini')) && text('dolphin', 'WiimoteNew.ini').includes('[Wiimote1]'));
m.configureDolphin(dolphin, 'Pad B');
check('Dolphin: our own mapping follows the controller', text('dolphin', 'GCPadNew.ini').includes('Device = evdev/0/Pad B\n'));
const mine = '[GCPad1]\nDevice = SDL/0/Mine\nButtons/A = `Button S`\n';
fs.writeFileSync(path.join(dolphin, 'GCPadNew.ini'), mine);
fs.writeFileSync(path.join(dolphin, 'GFX.ini'), '[Settings]\nShaderCompilationMode = 1\n');
m.configureDolphin(dolphin, 'Pad B');
check("Dolphin: the user's mapping stays", text('dolphin', 'GCPadNew.ini'), mine);
check("Dolphin: the user's graphics stay", text('dolphin', 'GFX.ini'), '[Settings]\nShaderCompilationMode = 1\n');

// --- mGBA and melonDS ---
const mgba = path.join(dir, 'mgba');
fs.mkdirSync(mgba);
fs.writeFileSync(path.join(mgba, 'config.ini'), '[ports.qt]\nwidth=480\n\n[gba.input.SDLB]\nkeyA=9\n');
fs.writeFileSync(path.join(mgba, 'qt.ini'), '[shortcutKey]\nfullscreen=F11\n');
m.configureMgba(mgba);
check("mGBA: the user's buttons stay", text('mgba', 'config.ini').includes('keyA=9') && !text('mgba', 'config.ini').includes('keyA=0'));
check("mGBA: the user's shortcut stays, the rest is added", [text('mgba', 'qt.ini').includes('fullscreen=F11'), text('mgba', 'qt.ini').includes('fullscreen=Esc'), text('mgba', 'qt.ini').includes('[General]\nmaximized=true')], [true, false, true]);
const once = text('mgba', 'qt.ini');
m.configureMgba(mgba);
check('mGBA: running again changes nothing', text('mgba', 'qt.ini'), once);
const melon = path.join(dir, 'melon');
m.configureMelonDs(melon);
check('melonDS: first settings', text('melon', 'melonDS.toml').includes('[Instance0.Joystick]'));
fs.writeFileSync(path.join(melon, 'melonDS.toml'), 'mine = 1\n');
m.configureMelonDs(melon);
check("melonDS: the user's file stays", text('melon', 'melonDS.toml'), 'mine = 1\n');

// --- Steam ---
const log = (...l) => l.map(([at, state, user]) => `[2026-12-26 ${at}] [${state}, 4, 3] [U:1:${user}] text`).join('\n') + '\n[2026-12-26 23:59:59] CClientJob: something else\n';
const at = (h) => new Date(2026, 11, 26, h).getTime();
check('Steam: signed in', m.signedInUser(log(['10:00:00', 'Logging On', 5], ['10:00:01', 'Logged On', 5]), at(9)), '5');
check('Steam: a line from before it started says nothing', m.signedInUser(log(['10:00:01', 'Logged On', 5]), at(11)), null);
check('Steam: signed out since', m.signedInUser(log(['10:00:01', 'Logged On', 5], ['10:30:00', 'Logged Off', 5]), at(9)), null);
check('Steam: the game it is running', [m.runningGame([['reaper', 'SteamLaunch', 'AppId=440', '--', 'x']]), m.runningGame([['reaper', '-x']])], [440, 0]);
check('Steam: none here', (await new m.LinuxSteam(path.join(dir, 'nobody')).info()).dir, null);
const wiiu = { key: 'k', title: 'T', exe: '/opt/cemu.AppImage', args: ['-f', '-g', "/jogos/Mario's $1.wua"] };
check('Steam: the options survive a shell', m.listShortcuts(m.addShortcuts(null, [wiiu]))[0], { appid: m.shortcutId('k'), name: 'T', exe: '"/opt/cemu.AppImage"', options: "GDK_BACKEND=x11 %command% -f -g '/jogos/Mario'\\''s $1.wua'" });
check('Steam: Flatpak Cemu', m.listShortcuts(m.addShortcuts(null, [{ ...wiiu, exe: 'flatpak run info.cemu.Cemu', args: ['-f'] }]))[0].options, 'GDK_BACKEND=x11 %command% run info.cemu.Cemu -f');

// --- Cemu's controllers ---
const DEVICES = `I: Bus=0003 Vendor=045e Product=028e Version=0110\nN: Name="Microsoft X-Box 360 pad"\nH: Handlers=event20 js0 \n\nI: Bus=0003 Vendor=046d Product=c08b Version=0111\nN: Name="Mouse"\nH: Handlers=mouse0 event3\n`;
const pads = m.parsePads(DEVICES);
check('only controllers are listed', pads.map((p) => p.name), ['Microsoft X-Box 360 pad']);
check('SDL identity, without the checksum of the name', m.sdlGuid(pads[0]).replace(/^(.{4}).{4}/, '$1----'), '0300----5e0400008e02000010010000');
process.env.XDG_CONFIG_HOME = path.join(dir, 'cemucfg');
m.configureCemu('/opt/cemu.AppImage', false);
const profile = (i) => path.join(dir, 'cemucfg/Cemu/controllerProfiles', `controller${i}.xml`);
const who = (own, copies) => m.cemuPlayers(own, copies).map((l) => l.map((p) => (m.isSteamPad(p) ? `steam${p.name.slice(-1)}` : `own${p.twin}`)).join('+'));
const X = pads[0];
check('Cemu: my controller first, the friends after it', who([X], false), ['own0', 'steam0', 'steam1', 'steam2']);
check('Cemu: Steam copies mine, so its first one is me', who([X], true), ['own0+steam0', 'steam1', 'steam2', 'steam3']);
check('Cemu: two equal controllers are two players', who([X, X], false), ['own0', 'own1', 'steam0', 'steam1']);
check('Cemu: four profiles on SDL', [0, 1, 2, 3].every((i) => fs.readFileSync(profile(i), 'utf8').includes('SDLController')));
check('Cemu: as expected, nothing to correct', m.correctSteamPads('/opt/cemu.AppImage', [X]), false);
check('Cemu: Steam copies them after all: corrected once', [m.correctSteamPads('/opt/cemu.AppImage', [X, m.steamPad(0)]), m.correctSteamPads('/opt/cemu.AppImage', [X, m.steamPad(0)])], [true, false]);
check('Cemu: nothing plugged in teaches nothing', m.correctSteamPads('/opt/cemu.AppImage', []), false);
fs.writeFileSync(profile(1), 'mine');
fs.rmSync(profile(2));
m.configureCemu('/opt/cemu.AppImage', false);
check("Cemu: once the user changed one, all stay", [fs.readFileSync(profile(1), 'utf8'), fs.existsSync(profile(2))], ['mine', false]);
delete process.env.XDG_CONFIG_HOME;

// --- Saving before leaving ---
process.env.XDG_DATA_HOME = path.join(dir, 'data');
const plan = (c, exe) => m.savePlan(c, exe, '/jogos/x.rom', '/docs')?.dirs;
check('Dolphin and Azahar: states where they keep them', [plan('GameCube', '/a/dolphin.AppImage'), plan('3DS', '/a/azahar.AppImage')], [[path.join(dir, 'data/dolphin-emu/StateSaves')], [path.join(dir, 'data/azahar-emu/states')]]);
check('Flatpak Dolphin: inside its own folder', plan('Wii', 'flatpak run org.DolphinEmu.dolphin-emu'), [path.join(os.homedir(), '.var/app/org.DolphinEmu.dolphin-emu/data/dolphin-emu/StateSaves')]);
check('mGBA and melonDS: next to the game', [plan('GBA', '/a/mgba')[0], plan('DS', '/a/melonDS')[0]], ['/jogos', '/jogos']);
check('without X11 nothing is pressed', await (async () => { const d = process.env.DISPLAY; delete process.env.DISPLAY; const r = await m.pressX11([1], ['F8']); if (d) process.env.DISPLAY = d; return r; })(), 'error');

// --- Running programs ---
const fake = path.join(dir, 'Eden-Test.AppImage');
fs.copyFileSync('/bin/sh', fake);
fs.chmodSync(fake, 0o755);
const run = (...extra) => spawn(fake, ['-c', 'sleep 20 & wait', ...extra], { stdio: 'ignore' });
const pause = () => new Promise((r) => setTimeout(r, 300));
const room = run('--room');
await pause();
check('a room server is not an open Eden', m.linuxProcesses(['eden-test.appimage']).some((p) => !p.args.includes('--room')), false);
const open = run();
await pause();
check('an open Eden is found', await m.isProcessRunning('Eden-Test.AppImage'));
const tree = m.linuxProcessTree(open.pid);
check('the tree has what it started', tree.length, 2);
for (const p of [...m.linuxProcessTree(room.pid), ...tree]) process.kill(p, 'SIGKILL');

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll Linux checks passed');
process.exit(failed ? 1 : 0);
