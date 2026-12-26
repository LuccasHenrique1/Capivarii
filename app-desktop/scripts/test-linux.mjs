// Self-tests for the Linux side: settings folders, the user's controller mappings staying as they are, Eden as an
// AppImage and finding running programs. No emulator is needed. Run: npm run test:linux
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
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
fs.writeFileSync(path.join(dir, 'entry.ts'), ['emulators/linuxPaths.ts', 'emulators/linuxControllers.ts', 'emulators/x11.ts', 'online/eden.ts', 'online/linuxSetup.ts', 'online/tailscale.ts'].map((f) => `export * from ${src(f)};`).join('\n'));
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
