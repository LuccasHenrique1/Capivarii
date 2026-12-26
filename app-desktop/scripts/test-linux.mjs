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
fs.writeFileSync(path.join(dir, 'entry.ts'), ['emulators/linuxPaths.ts', 'emulators/linuxControllers.ts', 'online/eden.ts'].map((f) => `export * from ${src(f)};`).join('\n'));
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
