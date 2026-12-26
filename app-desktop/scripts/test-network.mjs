// Self-tests for switching between Tailscale networks, against a pretend tailscale.exe. Run: npm run test:network
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-net-'));
// An empty file is enough for the "is it installed?" check; nothing runs it.
fs.mkdirSync(path.join(dir, 'Tailscale'));
fs.writeFileSync(path.join(dir, 'Tailscale', 'tailscale.exe'), '');
process.env.ProgramFiles = dir;
fs.writeFileSync(
  path.join(dir, 'electron.cjs'),
  `module.exports={app:{getPath:()=>${JSON.stringify(dir)},getVersion:()=>'0'},shell:{openExternal:async()=>{}},safeStorage:{isEncryptionAvailable:()=>false},net:{}}`
);
const fake = path.join(root, 'scripts', 'fake-tailscale.cjs');
await build({
  entryPoints: [path.join(root, 'src/main/online/service.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: path.join(dir, 'service.cjs'),
  alias: { electron: path.join(dir, 'electron.cjs') },
  // Pretend to be Windows everywhere: this is about the networks, and the pretend install lives in ProgramFiles.
  define: { __CAPIVARII_DEV__: 'false', 'process.platform': '"win32"' },
  plugins: [{ name: 'fake-cp', setup: (b) => b.onResolve({ filter: /^(node:)?child_process$/ }, () => ({ path: fake, external: true })) }],
  logLevel: 'error',
});
const { OnlineService } = require(path.join(dir, 'service.cjs'));
const { world } = require(fake);

let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !extra ? '' : `  (${extra})`}`);
  if (!cond) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FRIEND = { tailnet: 'amigo@example.com', ip: '100.64.0.9', node: 'nNEW', peer: true };

async function fresh() {
  Object.assign(world, { current: 'aaaa', state: 'Running', json: true, login: null, calls: [], loginDelay: 60 });
  world.profiles = { aaaa: { tailnet: 'eu@example.com', ip: '100.64.0.1', node: 'nOLD' } };
  const s = new OnlineService({ getConfig: () => ({ settings: {}, profile: { name: 'Eu' } }), updateSettings() {} }, () => {});
  s.presence.bind = async () => {}; // no sockets here
  await s.refreshStatus();
  return s;
}
const ts = (s) => s.view().tailscale;

let s = await fresh();
check('starts on my network', ts(s).stage === 'connected' && ts(s).tailnet === 'eu@example.com' && !ts(s).canGoBack);

// Joining another network, with a status poll while the old one still runs.
let joining = s.joinOtherNetwork();
await sleep(35);
await s.refreshStatus();
check('a poll before the old network drops does not end the login', ts(s).stage === 'logging-in' && s.busy === 'login', ts(s).stage);
await joining;
check('waits in the browser, with a way back', ts(s).stage === 'logging-in' && ts(s).canGoBack && !!ts(s).authUrl);
world.login.finish('bbbb', FRIEND);
await sleep(40);
check('ends on the new network by itself', ts(s).stage === 'connected' && ts(s).tailnet === 'amigo@example.com' && !ts(s).canGoBack);
check('the friend is listed', s.friends().some((f) => f.device === 'pc-amigo'));
check('both networks stay saved', (await s.networks()).length === 2);
let res = await s.switchNetwork('aaaa');
check('one click goes back to a saved network', res.ok && ts(s).tailnet === 'eu@example.com' && s.friends().length === 0);
check('an unknown network is refused', (await s.switchNetwork('--help')).code === 'network' && !world.calls.includes('switch --help'));

s = await fresh();
await s.joinOtherNetwork();
res = await s.goBack();
check('cancelling restores my network', res.ok && ts(s).stage === 'connected' && ts(s).tailnet === 'eu@example.com' && !ts(s).canGoBack && s.busy === null);

s = await fresh();
await s.joinOtherNetwork();
world.login.fail();
await sleep(60);
check('a login that fails or times out restores my network', ts(s).stage === 'connected' && ts(s).tailnet === 'eu@example.com');

s = await fresh();
await s.joinOtherNetwork();
await s.login(); // "try again"
check('trying again keeps the way back', ts(s).canGoBack);
await s.goBack();
check('and it still works', ts(s).tailnet === 'eu@example.com');

s = await fresh();
await s.joinOtherNetwork();
world.login.finish('bbbb', FRIEND, 'NeedsMachineAuth');
await s.refreshStatus();
check('approval pending is shown, with a way back', ts(s).errorCode === 'machine-auth' && ts(s).canGoBack);
world.login.fail(); // the CLI gives up waiting
await sleep(40);
check('waiting for approval is not undone', world.current === 'bbbb');
world.state = 'Running';
await s.refreshStatus();
check('connects once approved', ts(s).stage === 'connected' && ts(s).tailnet === 'amigo@example.com' && !ts(s).canGoBack);

s = await fresh();
await s.joinOtherNetwork();
world.login.finish('aaaa', world.profiles.aaaa);
await sleep(40);
check('picking the same network ends the login too', ts(s).stage === 'connected' && s.busy === null && !ts(s).canGoBack);

s = await fresh();
s.room = { role: 'host' };
check('not while in a room', (await s.joinOtherNetwork()).code === 'in-room' && (await s.switchNetwork('aaaa')).code === 'in-room');

s = await fresh();
world.json = false;
const table = await s.networks();
check('reads the text list of versions without --json', table.length === 1 && table[0].id === 'aaaa' && table[0].selected && table[0].tailnet === 'eu@example.com');

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nAll network checks passed');
process.exit(failed ? 1 : 0);
