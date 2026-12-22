// PCSX2's settings file: where it is and the default controller mapping.
import fs from 'node:fs';
import path from 'node:path';

/** On Windows PCSX2 keeps its data in Documents\PCSX2, or next to its .exe when portable.ini/portable.txt is there. */
export function pcsx2WindowsDataDir(exe: string, documents: string): string {
  const dir = path.dirname(exe);
  const portable = ['portable.ini', 'portable.txt'].some((f) => fs.existsSync(path.join(dir, f)));
  return portable ? dir : path.join(documents, 'PCSX2');
}

// SDL names as PCSX2 2.4 and later write them: buttons by position, so any brand of controller fits.
const PAD: [string, string][] = [
  ['Up', 'DPadUp'],
  ['Right', 'DPadRight'],
  ['Down', 'DPadDown'],
  ['Left', 'DPadLeft'],
  ['Triangle', 'FaceNorth'],
  ['Circle', 'FaceEast'],
  ['Cross', 'FaceSouth'],
  ['Square', 'FaceWest'],
  ['Select', 'Back'],
  ['Start', 'Start'],
  ['L1', 'LeftShoulder'],
  ['L2', '+LeftTrigger'],
  ['R1', 'RightShoulder'],
  ['R2', '+RightTrigger'],
  ['L3', 'LeftStick'],
  ['R3', 'RightStick'],
  ['LUp', '-LeftY'],
  ['LRight', '+LeftX'],
  ['LDown', '+LeftY'],
  ['LLeft', '-LeftX'],
  ['RUp', '-RightY'],
  ['RRight', '+RightX'],
  ['RDown', '+RightY'],
  ['RLeft', '-RightX'],
  ['LargeMotor', 'LargeMotor'],
  ['SmallMotor', 'SmallMotor'],
];

/**
 * Adds the first controller to player 1, next to the keyboard keys already there (PCSX2 takes repeated keys as
 * alternatives). Returns the text unchanged when player 1 already uses a controller: that is the user's own choice.
 */
export function addPcsx2Gamepad(ini: string): string {
  const eol = ini.includes('\r\n') ? '\r\n' : '\n';
  const lines = ini.split(/\r?\n/);
  const range = (name: string): [number, number] | null => {
    const start = lines.findIndex((l) => l.trim() === `[${name}]`);
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && !lines[end].startsWith('[')) end++;
    while (end > start + 1 && !lines[end - 1].trim()) end--; // keep the blank lines before the next section
    return [start, end];
  };

  const pad = range('Pad1');
  if (pad && lines.slice(...pad).some((l) => /=\s*(SDL|XInput|DInput)-/i.test(l))) return ini;
  const bindings = PAD.map(([key, input]) => `${key} = SDL-0/${input}`);
  if (pad) {
    const type = lines.slice(...pad).findIndex((l) => /^Type\s*=/.test(l));
    if (type < 0) bindings.unshift('Type = DualShock2');
    else if (/=\s*None\s*$/i.test(lines[pad[0] + type])) return ini; // player 1 unplugged on purpose
    lines.splice(pad[1], 0, ...bindings);
  } else lines.push('[Pad1]', 'Type = DualShock2', ...bindings, '');

  const sources = range('InputSources');
  if (!sources) lines.push('[InputSources]', 'SDL = true', '');
  else {
    const at = lines.slice(...sources).findIndex((l) => /^SDL\s*=/.test(l));
    if (at < 0) lines.splice(sources[1], 0, 'SDL = true');
    else lines[sources[0] + at] = 'SDL = true';
  }
  return lines.join(eol);
}

/**
 * Closing the window saves a "resume" state (a slot of its own, not one of the numbered ones) and asks nothing. A
 * value the user already set stays.
 */
export function saveOnClose(ini: string): string {
  const eol = ini.includes('\r\n') ? '\r\n' : '\n';
  const lines = ini.split(/\r?\n/);
  for (const [section, line] of [['EmuCore', 'SaveStateOnShutdown = true'], ['UI', 'ConfirmShutdown = false']]) {
    const key = new RegExp(`^${line.split(' ')[0]}\\s*=`);
    const start = lines.findIndex((l) => l.trim() === `[${section}]`);
    if (start < 0) {
      lines.push(`[${section}]`, line, '');
      continue;
    }
    let end = start + 1;
    while (end < lines.length && !lines[end].startsWith('[')) end++;
    if (!lines.slice(start, end).some((l) => key.test(l))) lines.splice(start + 1, 0, line);
  }
  return lines.join(eol);
}
