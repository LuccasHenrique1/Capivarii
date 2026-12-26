// First controller settings for Dolphin, mGBA and melonDS on Linux. Only what is missing is written: a mapping made
// by the user stays.
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}
const hasSection = (text: string, name: string) => text.split(/\r?\n/).some((l) => l.trim() === `[${name}]`);

/** Adds a section at the end, unless the file already has it. */
export function addSection(text: string, name: string, lines: string[]): string {
  if (hasSection(text, name)) return text;
  return `${text.trim() ? `${text.trimEnd()}\n\n` : ''}[${name}]\n${lines.join('\n')}\n`;
}

/** Adds one key to a section (made when missing), unless the section already has that key. */
export function addKey(text: string, section: string, key: string, value: string): string {
  if (!hasSection(text, section)) return addSection(text, section, [`${key}=${value}`]);
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === `[${section}]`);
  for (let i = start + 1; i < lines.length && !lines[i].trim().startsWith('['); i++) {
    if (lines[i].split('=')[0].trim() === key) return text;
  }
  lines.splice(start + 1, 0, `${key}=${value}`);
  return lines.join('\n');
}

const WIIMOTE = [
  'Buttons/A = `SOUTH` | `Button A` | `Button 3` | `Button 0` | `Click 1` | A',
  'Buttons/B = `EAST` | `Button B` | `Trigger R` | `Right Shoulder` | `TR` | `Button 4` | `Button 1` | `Click 3` | B',
  'Buttons/1 = `WEST` | `Button X` | `Button 6` | `Button 2` | `1` | X',
  'Buttons/2 = `NORTH` | `Button Y` | `Button 5` | `Button 3` | `2` | Y',
  'Buttons/- = `SELECT` | `Back` | `Button 6` | `Select` | Q',
  'Buttons/+ = `START` | `Start` | `Button 7` | E',
  'Buttons/Home = `MODE` | `Guide` | Return',
  'D-Pad/Up = `Axis 1-` | `Axis 7-` | `BtnDPadUp` | `DPad Up` | Up',
  'D-Pad/Down = `Axis 1+` | `Axis 7+` | `BtnDPadDown` | `DPad Down` | Down',
  'D-Pad/Left = `Axis 0-` | `Axis 6-` | `BtnDPadLeft` | `DPad Left` | Left',
  'D-Pad/Right = `Axis 0+` | `Axis 6+` | `BtnDPadRight` | `DPad Right` | Right',
  'IR/Up = `Axis 4-` | `Right Y-` | `Cursor Y-`',
  'IR/Down = `Axis 4+` | `Right Y+` | `Cursor Y+`',
  'IR/Left = `Axis 3-` | `Right X-` | `Cursor X-`',
  'IR/Right = `Axis 3+` | `Right X+` | `Cursor X+`',
  'Shake/X = `TR` | `Right Shoulder` | `Button 5` | `Click 2`',
  'Shake/Y = `TR` | `Right Shoulder` | `Button 5` | `Click 2`',
  'Shake/Z = `TR` | `Right Shoulder` | `Button 5` | `Click 2`',
  'Extension = Nunchuk',
  'Nunchuk/Buttons/C = `TL` | `Left Shoulder` | `Button 7` | `Button 4` | Control_L',
  'Nunchuk/Buttons/Z = `Axis 2+` | `Trigger L` | `Button 6` | Shift_L',
  'Nunchuk/Stick/Up = `Axis 1-` | `Left Y-` | W',
  'Nunchuk/Stick/Down = `Axis 1+` | `Left Y+` | S',
  'Nunchuk/Stick/Left = `Axis 0-` | `Left X-` | A',
  'Nunchuk/Stick/Right = `Axis 0+` | `Left X+` | D',
];

const GCPAD = [
  'Buttons/A = `SOUTH` | `Button A` | `Button 3` | `Button 0` | `X`',
  'Buttons/B = `EAST` | `Button B` | `Button 4` | `Button 1` | `Z`',
  'Buttons/X = `WEST` | `Button X` | `Button 6` | `Button 2` | `C`',
  'Buttons/Y = `NORTH` | `Button Y` | `Button 5` | `Button 3` | `S`',
  'Buttons/Z = `TR` | `Right Shoulder` | `Button 8` | `Button 5` | `D`',
  'Buttons/Start = `START` | `Start` | `Button 7` | `Return`',
  'Main Stick/Up = `Axis 1-` | `Left Y-` | `Up`',
  'Main Stick/Down = `Axis 1+` | `Left Y+` | `Down`',
  'Main Stick/Left = `Axis 0-` | `Left X-` | `Left`',
  'Main Stick/Right = `Axis 0+` | `Left X+` | `Right`',
  'Main Stick/Modifier = `Shift`',
  'Main Stick/Calibration = 100.00 141.42 100.00 141.42 100.00 141.42 100.00 141.42',
  'C-Stick/Up = `Axis 4-` | `Right Y-` | `I`',
  'C-Stick/Down = `Axis 4+` | `Right Y+` | `K`',
  'C-Stick/Left = `Axis 3-` | `Right X-` | `J`',
  'C-Stick/Right = `Axis 3+` | `Right X+` | `L`',
  'C-Stick/Modifier = `Ctrl`',
  'C-Stick/Calibration = 100.00 141.42 100.00 141.42 100.00 141.42 100.00 141.42',
  'Triggers/L = `TL` | `Left Shoulder` | `Axis 2+` | `Trigger L` | `Q`',
  'Triggers/R = `TR` | `Right Shoulder` | `Axis 5+` | `Trigger R` | `W`',
  'D-Pad/Up = `Axis 7-` | `DPad Up` | `T`',
  'D-Pad/Down = `Axis 7+` | `DPad Down` | `G`',
  'D-Pad/Left = `Axis 6-` | `DPad Left` | `F`',
  'D-Pad/Right = `Axis 6+` | `DPad Right` | `H`',
];

const dolphinProfile = (section: string, device: string, map: string[]) => `[${section}]\nDevice = ${device}\n${map.join('\n')}\n`;

/**
 * The file to write for player 1, or null to leave it alone. What this app wrote before only follows the controller
 * plugged in now; anything else in player 1 is the user's.
 */
export function dolphinController(current: string, section: 'GCPad1' | 'Wiimote1', gamepad: string): string | null {
  const wanted = dolphinProfile(section, `evdev/0/${gamepad}`, section === 'GCPad1' ? GCPAD : WIIMOTE);
  if (!hasSection(current, section)) return current.trim() ? `${current.trimEnd()}\n\n${wanted}` : wanted;
  const sameDevice = (t: string) => t.replace(/^Device = evdev\/0\/.*$/m, 'Device');
  return current !== wanted && sameDevice(current) === sameDevice(wanted) ? wanted : null;
}

/** With no controller plugged in nothing is written: Dolphin starts with the keyboard. */
export function configureDolphin(dir: string, gamepad: string | null) {
  const gfx = path.join(dir, 'GFX.ini');
  const before = read(gfx);
  // Shaders compiled in the background: no stutter the first time something shows up.
  const after = addKey(before, 'Settings', 'ShaderCompilationMode', '2');
  if (after !== before) write(gfx, after);
  if (!gamepad) return;
  for (const [name, section] of [['GCPadNew.ini', 'GCPad1'], ['WiimoteNew.ini', 'Wiimote1']] as const) {
    const file = path.join(dir, name);
    const text = dolphinController(read(file), section, gamepad);
    if (text) write(file, text);
  }
}

const MGBA_PAD = [
  'keyA=0',
  'keyB=1',
  'keySelect=6',
  'keyStart=7',
  'keyRight=14',
  'keyLeft=13',
  'keyUp=11',
  'keyDown=12',
  'keyR=5',
  'keyL=4',
  'hat0Up=6',
  'hat0Down=7',
  'hat0Left=5',
  'hat0Right=4',
  'axisLeftAxis=0',
  'axisLeftValue=-16384',
  'axisRightAxis=0',
  'axisRightValue=16384',
  'axisUpAxis=1',
  'axisUpValue=-16384',
  'axisDownAxis=1',
  'axisDownValue=16384',
];

export function configureMgba(dir: string) {
  const config = path.join(dir, 'config.ini');
  const pad = read(config);
  const withPad = addSection(pad, 'gba.input.SDLB', MGBA_PAD);
  if (withPad !== pad) write(config, withPad);
  // Esc leaves full screen, into a maximized window.
  const qt = path.join(dir, 'qt.ini');
  const ui = read(qt);
  const withKeys = addKey(addKey(ui, 'General', 'maximized', 'true'), 'shortcutKey', 'fullscreen', 'Esc');
  if (withKeys !== ui) write(qt, withKeys);
}

/** melonDS 1.x keeps one group of settings per window ("Instance0"). 16777216 is Esc in Qt. */
const MELONDS = `[Instance0]
JoystickID = 0

[Instance0.Keyboard]
HK_FullscreenToggle = 16777216

[Instance0.Joystick]
A = 0
B = 1
Select = 6
Start = 7
Right = 258
Left = 264
Up = 257
Down = 260
R = 5
L = 4
X = 2
Y = 3
`;

/** Only before melonDS's first run: after it the file is the user's. */
export function configureMelonDs(dir: string) {
  const file = path.join(dir, 'melonDS.toml');
  if (!fs.existsSync(file)) write(file, MELONDS);
}
