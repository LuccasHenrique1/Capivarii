// Leaving a game without losing progress: ask the emulator for a save state, see the file appear, and only then
// close its window the way the user would. Nothing here kills an emulator before it had the chance to finish.
//
// The state goes to the LAST slot (8), so it never writes over the slots people use by hand. PCSX2 is different: it
// has a slot of its own for this ("resume"), written when it closes.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linuxDataDir, linuxProcessTree } from './linuxPaths.js';
import { closeX11Windows, pressX11 } from './x11.js';

const VK: Record<string, number> = { Shift: 0x10, Ctrl: 0x11, F8: 0x77, C: 0x43 };

interface SavePlan {
  keys: string[];
  /** Where a new state shows up, and what it is called. */
  dirs: string[];
  file: RegExp;
}

const roaming = () => process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

/** null: this emulator cannot save by itself in this situation. 'on-close': it does when its window closes. */
export function savePlan(console: string, exe: string, romPath: string, documents: string): SavePlan | 'on-close' | null {
  const dir = path.dirname(exe);
  const romDir = path.dirname(romPath);
  const linux = process.platform === 'linux';
  switch (console) {
    case 'GameCube':
    case 'Wii':
      return { keys: ['Shift', 'F8'], dirs: linux ? [path.join(linuxDataDir(exe, 'dolphin-emu'), 'StateSaves')] : [path.join(dir, 'User'), path.join(documents, 'Dolphin Emulator'), path.join(roaming(), 'Dolphin Emulator')].map((d) => path.join(d, 'StateSaves')), file: /\.s08$/i };
    case 'DS':
      return { keys: ['Shift', 'F8'], dirs: [romDir, dir], file: /\.ml8$/i };
    case 'GBA':
      return { keys: ['Shift', 'F8'], dirs: [romDir, dir], file: /\.ss8$/i };
    case '3DS':
      // "Save to Oldest Non-Quicksave Slot": Azahar picks the slot nobody used for the longest time.
      return { keys: ['Ctrl', 'C'], dirs: linux ? [path.join(linuxDataDir(exe, 'azahar-emu'), 'states')] : [path.join(dir, 'user', 'states'), path.join(roaming(), 'Azahar', 'states')], file: /\.cst$/i };
    case 'PS2':
      return 'on-close';
    default:
      return null; // Eden and Cemu have no save states; PPSSPP refuses them while the ad hoc network is on.
  }
}

/** The newest state among `dirs` changed after `since`. */
export function newState(plan: SavePlan, since: number): boolean {
  for (const dir of plan.dirs) {
    try {
      for (const name of fs.readdirSync(dir)) if (plan.file.test(name) && fs.statSync(path.join(dir, name)).mtimeMs >= since) return true;
    } catch {
      // that folder is not used
    }
  }
  return false;
}

// Brings the emulator to the front and presses the keys there, and only there: if another window is in front, nothing
// is pressed. Windows only lets a program take the front from the one that has it, hence AttachThreadInput.
const SCRIPT = `
$ErrorActionPreference='Stop'
Add-Type -Namespace Capivarii -Name W -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on);
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);
[DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, uint f, UIntPtr e);
'@
$target=__PID__; $keys=@(__KEYS__)
$h=(Get-Process -Id $target).MainWindowHandle
if($h -eq 0){'no-window';exit}
$p=0
for($i=0;$i -lt 10;$i++){
  $f=[Capivarii.W]::GetForegroundWindow(); $t=[Capivarii.W]::GetWindowThreadProcessId($f,[ref]$p)
  if($p -eq $target){break}
  $me=[Capivarii.W]::GetCurrentThreadId()
  if([Capivarii.W]::IsIconic($h)){[void][Capivarii.W]::ShowWindow($h,9)}
  [void][Capivarii.W]::AttachThreadInput($me,$t,$true)
  [void][Capivarii.W]::SetForegroundWindow($h)
  [void][Capivarii.W]::AttachThreadInput($me,$t,$false)
  Start-Sleep -Milliseconds 120
}
[void][Capivarii.W]::GetWindowThreadProcessId([Capivarii.W]::GetForegroundWindow(),[ref]$p)
if($p -ne $target){'no-focus';exit}
Start-Sleep -Milliseconds 200
foreach($k in $keys){[Capivarii.W]::keybd_event($k,[Capivarii.W]::MapVirtualKey($k,0),0,[UIntPtr]::Zero);Start-Sleep -Milliseconds 40}
Start-Sleep -Milliseconds 120
[array]::Reverse($keys)
foreach($k in $keys){[Capivarii.W]::keybd_event($k,[Capivarii.W]::MapVirtualKey($k,0),2,[UIntPtr]::Zero);Start-Sleep -Milliseconds 40}
'ok'
`;

/** Presses keys in that program's window. Resolves to 'ok', 'no-window', 'no-focus' or 'error'. */
export function pressIn(pid: number, keys: string[]): Promise<string> {
  if (process.platform === 'linux') return pressX11(linuxProcessTree(pid), keys);
  if (process.platform !== 'win32' || !Number.isInteger(pid)) return Promise.resolve('error');
  const script = SCRIPT.replace('__PID__', String(pid)).replace('__KEYS__', keys.map((k) => VK[k]).join(','));
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => ps.kill(), 15_000);
    ps.stdout.on('data', (d) => (out += d));
    ps.on('error', () => resolve('error'));
    ps.on('close', () => {
      clearTimeout(timer);
      resolve(out.trim().split(/\s+/).pop() || 'error');
    });
  });
}

function terminate(pid: number) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // already gone
  }
}

/** Asks the program's window to close, as its X button does. */
export function askToClose(pid: number): Promise<void> {
  if (process.platform === 'linux') {
    // Many emulators ignore SIGTERM (SDL keeps it for itself), and the others may end without writing the save file.
    return closeX11Windows(linuxProcessTree(pid)).then((asked) => {
      if (!asked) terminate(pid);
    });
  }
  if (process.platform !== 'win32') {
    terminate(pid);
    return Promise.resolve();
  }
  return new Promise((resolve) => execFile('taskkill.exe', ['/PID', String(pid)], { windowsHide: true }, () => resolve()));
}

export async function saveState(plan: SavePlan, pid: number): Promise<boolean> {
  const since = Date.now() - 1000;
  if ((await pressIn(pid, plan.keys)) !== 'ok') return false;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (newState(plan, since)) {
      await new Promise((r) => setTimeout(r, 600)); // let it finish writing
      return true;
    }
  }
  return false;
}
