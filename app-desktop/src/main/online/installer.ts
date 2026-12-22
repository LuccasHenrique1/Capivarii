// One-click Tailscale install, only after the user confirms it in the UI.
//
// 1. Download the official MSI from pkgs.tailscale.com (redirects are followed only inside that host).
// 2. Check its Authenticode signature with Get-AuthenticodeSignature: it must be Valid and signed by Tailscale Inc.
// 3. Only then run msiexec elevated (Windows shows UAC; the user approves it), quietly, without launching the GUI.
// Steps 2 and 3 run in the same PowerShell process, and the file path goes in through an environment variable,
// never pasted into the command text.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKGS_HOST = 'pkgs.tailscale.com';

export function installerUrl(arch = process.arch): string {
  return `https://${PKGS_HOST}/stable/tailscale-setup-latest-${arch === 'arm64' ? 'arm64' : 'amd64'}.msi`;
}

export class InstallError extends Error {
  constructor(public readonly code: 'download' | 'signature' | 'uac-cancelled' | 'msi' | 'platform', message: string) {
    super(message);
  }
}

/** Download the MSI into a fresh temp folder. Returns the file path. */
export async function downloadInstaller(onProgress: (percent: number) => void): Promise<string> {
  if (process.platform !== 'win32') throw new InstallError('platform', 'Automatic install is only available on Windows');
  let url = installerUrl();
  let res: Response | null = null;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== PKGS_HOST) {
      throw new InstallError('download', `Refusing to download from ${u.hostname}: only ${PKGS_HOST} is allowed`);
    }
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      url = new URL(loc, url).toString();
      continue;
    }
    break;
  }
  if (!res || !res.ok || !res.body) throw new InstallError('download', `Download failed (HTTP ${res?.status ?? '?'})`);
  const name = path.basename(new URL(url).pathname);
  if (!/^tailscale-setup-[0-9.]+-(amd64|arm64)\.msi$/.test(name)) {
    throw new InstallError('download', `Unexpected installer name: ${name}`);
  }
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > 400 * 1024 * 1024) throw new InstallError('download', 'Installer is unexpectedly large');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-tailscale-'));
  const file = path.join(dir, name);
  const out = fs.createWriteStream(file);
  let received = 0;
  let lastPercent = -1;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > 400 * 1024 * 1024) throw new InstallError('download', 'Installer is unexpectedly large');
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
      const percent = total ? Math.floor((received / total) * 100) : 0;
      if (percent !== lastPercent) {
        lastPercent = percent;
        onProgress(percent);
      }
    }
  } finally {
    await new Promise<void>((r) => out.end(() => r()));
  }
  if (total && received !== total) throw new InstallError('download', 'Download was interrupted');
  return file;
}

// Constant script: nothing from outside is interpolated into it.
const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$p = $env:CAPIVARII_TS_MSI
$s = Get-AuthenticodeSignature -LiteralPath $p
$subject = ''
if ($s.SignerCertificate) { $subject = $s.SignerCertificate.Subject }
$okCN = $subject -match '(^|, )CN=Tailscale Inc\\.(,|$)'
$okO = $subject -match '(^|, )O=Tailscale Inc\\.(,|$)'
if ($s.Status -ne 'Valid' -or -not $okCN -or -not $okO) {
  Write-Output ('SIGFAIL|' + $s.Status + '|' + $subject)
  exit 10
}
Write-Output ('SIGOK|' + $subject)
if ($env:CAPIVARII_TS_VERIFY_ONLY -eq '1') { exit 0 }
$msiArgs = '/i "{0}" /quiet /norestart TS_NOLAUNCH=1' -f $p
try {
  $proc = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\msiexec.exe') -ArgumentList $msiArgs -Verb RunAs -Wait -PassThru
} catch {
  Write-Output 'UACCANCEL'
  exit 11
}
Write-Output ('MSIEXIT|' + $proc.ExitCode)
exit 0
`;

function powershell(env: Record<string, string>, timeoutMs: number): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFile(
      exe,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      { env: { ...process.env, ...env }, windowsHide: true, timeout: timeoutMs, encoding: 'utf8' },
      (err, stdout) => resolve({ code: err ? (typeof (err as any).code === 'number' ? (err as any).code : 1) : 0, out: String(stdout || '') })
    );
  });
}

export interface SignatureCheck {
  valid: boolean;
  status: string;
  subject: string;
}

function parseSig(out: string): SignatureCheck {
  const ok = out.match(/^SIGOK\|(.*)$/m);
  if (ok) return { valid: true, status: 'Valid', subject: ok[1].trim() };
  const fail = out.match(/^SIGFAIL\|([^|]*)\|(.*)$/m);
  if (fail) return { valid: false, status: fail[1].trim() || 'Unknown', subject: fail[2].trim() };
  return { valid: false, status: 'Unknown', subject: '' };
}

/** Signature check only (used by the self-test script; never runs the file). */
export async function verifyInstaller(file: string): Promise<SignatureCheck> {
  const { out } = await powershell({ CAPIVARII_TS_MSI: file, CAPIVARII_TS_VERIFY_ONLY: '1' }, 60_000);
  return parseSig(out);
}

/** Verify, then install elevated. Throws InstallError with a code the UI can explain. */
export async function verifyAndInstall(file: string): Promise<{ rebootRequired: boolean }> {
  const { out } = await powershell({ CAPIVARII_TS_MSI: file, CAPIVARII_TS_VERIFY_ONLY: '0' }, 15 * 60_000);
  const sig = parseSig(out);
  if (!sig.valid) {
    try {
      fs.rmSync(path.dirname(file), { recursive: true, force: true });
    } catch {
      // leave it
    }
    throw new InstallError('signature', `Signature check failed (${sig.status}${sig.subject ? `, ${sig.subject}` : ''}). Nothing was installed.`);
  }
  if (/^UACCANCEL/m.test(out)) throw new InstallError('uac-cancelled', 'The administrator permission (UAC) was not granted');
  const exit = Number(out.match(/^MSIEXIT\|(-?\d+)/m)?.[1] ?? NaN);
  try {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  } catch {
    // temp folder cleanup is best effort
  }
  if (exit === 0) return { rebootRequired: false };
  if (exit === 3010) return { rebootRequired: true };
  if (exit === 1602) throw new InstallError('uac-cancelled', 'The installation was cancelled');
  throw new InstallError('msi', `The Tailscale installer failed (msiexec exit code ${Number.isNaN(exit) ? '?' : exit})`);
}
