// Cemu's data folder, its first settings file and the default controllers. Checked in Cemu 2.6's source
// (docs/etapa-6-confirmado.md). Only files that are missing are written: what the user set up stays.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where this Cemu keeps its data: a "portable" folder next to it, the folder itself (old installs), or %APPDATA%\Cemu. */
export function cemuDataDir(exe: string): string {
  const dir = path.dirname(exe);
  if (process.platform === 'win32') {
    const portable = path.join(dir, 'portable');
    if (fs.existsSync(portable)) return portable;
    if (fs.existsSync(path.join(dir, 'settings.xml'))) return dir;
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Cemu');
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Cemu');
}

/** Without a settings file Cemu opens a "Getting Started" window and waits for a click. */
/** api 1 is Vulkan; Cemu goes back to OpenGL by itself when the graphics card has none (ActiveSettings.cpp). */
export const CEMU_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<content>
    <check_update>false</check_update>
    <use_discord_presence>false</use_discord_presence>
    <fullscreen>true</fullscreen>
    <fullscreen_menubar>false</fullscreen_menubar>
    <vk_warning>true</vk_warning>
    <gp_download>true</gp_download>
    <play_boot_sound>false</play_boot_sound>
    <Graphic>
        <api>1</api>
    </Graphic>
</content>
`;

/** Cemu's own numbers for what an XInput controller sends. By position: the right button is always the Wii U's A. */
const XINPUT = {
  up: 0, down: 1, left: 2, right: 3, start: 4, back: 5, l3: 6, r3: 7, lb: 8, rb: 9,
  south: 12, east: 13, west: 14, north: 15, lt: 42, rt: 43,
  lUp: 39, lDown: 45, lLeft: 44, lRight: 38, rUp: 41, rDown: 47, rLeft: 46, rRight: 40,
};
const COMMON: [number, number][] = [
  [1, XINPUT.east], [2, XINPUT.south], [3, XINPUT.north], [4, XINPUT.west], [5, XINPUT.lb], [6, XINPUT.rb],
  [7, XINPUT.lt], [8, XINPUT.rt], [9, XINPUT.start], [10, XINPUT.back],
];
const DIRECTIONS = [
  XINPUT.up, XINPUT.down, XINPUT.left, XINPUT.right, XINPUT.l3, XINPUT.r3,
  XINPUT.lUp, XINPUT.lDown, XINPUT.lLeft, XINPUT.lRight, XINPUT.rUp, XINPUT.rDown, XINPUT.rLeft, XINPUT.rRight,
];

/** Player 1 holds the Wii U GamePad, players 2 to 4 a Pro Controller, each on the Xbox controller of that number. */
export function cemuController(player: number): string {
  // The two numberings part after Minus: on the Pro Controller 11 is Home, on the GamePad it is Up.
  const first = player === 0 ? 11 : 12;
  const map = [...COMMON, ...DIRECTIONS.map((button, i): [number, number] => [first + i, button])];
  const stick = (name: string) => `        <${name}>\n            <deadzone>0.15</deadzone>\n            <range>1</range>\n        </${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<emulated_controller>
    <type>${player === 0 ? 'Wii U GamePad' : 'Wii U Pro Controller'}</type>
    <controller>
        <api>XInput</api>
        <uuid>${player}</uuid>
        <display_name>Controller ${player + 1}</display_name>
        <rumble>1</rumble>
${['axis', 'rotation', 'trigger'].map(stick).join('\n')}
        <mappings>
${map.map(([mapping, button]) => `            <entry>\n                <mapping>${mapping}</mapping>\n                <button>${button}</button>\n            </entry>`).join('\n')}
        </mappings>
    </controller>
</emulated_controller>
`;
}

/** managed: the Cemu Capivarii downloaded, which keeps everything in its own folder. */
export function configureCemu(exe: string, managed: boolean) {
  if (managed && process.platform === 'win32') fs.mkdirSync(path.join(path.dirname(exe), 'portable'), { recursive: true });
  const dir = cemuDataDir(exe);
  const profiles = path.join(dir, 'controllerProfiles');
  fs.mkdirSync(profiles, { recursive: true });
  const settings = path.join(dir, 'settings.xml');
  if (!fs.existsSync(settings)) fs.writeFileSync(settings, CEMU_SETTINGS, 'utf8');
  if (process.platform !== 'win32') return; // XInput is Windows only
  // Any profile there is the user's own choice of who plays with what.
  if (fs.readdirSync(profiles).some((f) => /^controller\d\.(xml|txt)$/i.test(f))) return;
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(profiles, `controller${i}.xml`), cemuController(i), 'utf8');
}

/** Straight into the game, full screen. */
export const cemuArgs = (gamePath: string) => ['-f', '-g', gamePath];
