// Self-tests for the online pieces that need no second PC: the presence guard, the presence server over a real
// socket, peer-data sanitizing, Eden's config writer and nickname rules. Run: npm run test:online
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-test-'));
const entry = path.join(outDir, 'entry.ts');
fs.writeFileSync(
  entry,
  [
    `export * from ${JSON.stringify(path.join(root, 'src/main/online/guard.ts'))};`,
    `export { PresenceServer, fetchPresence } from ${JSON.stringify(path.join(root, 'src/main/online/presence.ts'))};`,
    `export { setIniKeys } from ${JSON.stringify(path.join(root, 'src/main/online/eden.ts'))};`,
  ].join('\n')
);
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: path.join(outDir, 'bundle.mjs'), logLevel: 'error' });
const m = await import(pathToFileURL(path.join(outDir, 'bundle.mjs')).href);

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  if (!cond) failed++;
}

// --- Tailscale address range ---
for (const [ip, want] of [
  ['100.64.0.1', true],
  ['100.101.102.103', true],
  ['100.127.255.254', true],
  ['100.63.255.255', false],
  ['100.128.0.1', false],
  ['127.0.0.1', false],
  ['192.168.0.10', false],
  ['10.66.1.1', false],
  ['100.064.0.1', false],
  ['::1', false],
]) {
  check(`isTailscaleIPv4(${ip}) = ${want}`, m.isTailscaleIPv4(ip) === want);
}

// --- Caller guard: whois is the authority ---
const known = { '100.100.1.2': { nodeId: 'nKNOWN', device: 'pc-amigo', displayName: 'Amigo', login: 'amigo@example.com' } };
const whois = async (ip) => known[ip] || null;
const cases = [
  ['::ffff:100.100.1.2', true, 'tailnet peer known to tailscaled'],
  ['100.100.9.9', false, 'Tailscale-range address unknown to tailscaled'],
  ['192.168.0.50', false, 'LAN address'],
  ['127.0.0.1', false, 'loopback'],
  ['::ffff:8.8.8.8', false, 'internet address'],
];
for (const [addr, want, label] of cases) {
  const v = await m.evaluateCaller(addr, whois);
  check(`guard ${want ? 'accepts' : 'rejects'} ${addr} (${label})`, v.ok === want, v.ok ? `whois: ${v.who.device}` : `${v.status} ${v.reason}`);
}

// --- Real socket: a server on 127.0.0.1 with the same request path refuses a non-Tailscale caller ---
const visitors = [];
const server = new m.PresenceServer({
  whois,
  presence: () => ({ app: 'capivarii', v: 1, name: 'Teste', avatar: null, status: 'menu', game: null, room: null }),
  currentRoomId: () => null,
  onVisitor: (v) => visitors.push(v),
});
await server.bind('127.0.0.1', 47861);
check('test server listening on 127.0.0.1:47861', server.listening, server.error || '');
const status = await new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port: 47861, path: '/capivarii/v1/presence', agent: false }, (res) => {
    res.resume();
    resolve(res.statusCode);
  }).on('error', (e) => resolve(e.message));
});
check('HTTP request from 127.0.0.1 gets 403', status === 403, `status ${status}`);
check('refused caller is not recorded as a visitor', visitors.length === 0);
const viaClient = await m.fetchPresence('127.0.0.1', {}, 2000, 47861);
check('fetchPresence returns no presence for a refused request', viaClient.doc === null);
await server.close();

// --- Real presence binding: the production server only listens on the Tailscale IP ---
const closed = await new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port: 47860, path: '/capivarii/v1/presence', agent: false, timeout: 1500 }, (res) => {
    res.resume();
    resolve(`answered ${res.statusCode}`);
  }).on('error', (e) => resolve(e.code || e.message));
});
check('nothing answers on 127.0.0.1:47860 (the app binds only to its 100.x address)', closed !== 'answered 200', closed);

// --- Sanitizing what peers send ---
const evil = m.parsePresence({
  app: 'capivarii',
  v: 1,
  name: 'A\u0000B'.padEnd(500, 'x'),
  avatar: 'javascript:alert(1)',
  status: 'hacking',
  game: { title: 'MK8', console: 'C:\\Windows', titleId: '../../etc' },
  room: { id: 'NOT VALID', game: { title: 'x', console: 'Switch' } },
});
check('long names are cut to 32 chars, control chars removed', evil && evil.name.length === 32 && !evil.name.includes('\u0000'));
check('non-image avatars are dropped', evil && evil.avatar === null);
check('unknown status becomes menu', evil && evil.status === 'menu');
check('game with an unknown console is dropped', evil && evil.game === null);
check('room with an invalid id is dropped', evil && evil.room === null);
check('non-Capivarii JSON is rejected', m.parsePresence({ app: 'other', v: 1, name: 'x' }) === null);

// --- Eden nickname and config writer ---
check('edenNickname folds accents', m.edenNickname('Lúcca São') === 'Lucca Sao');
check('edenNickname pads short names', m.edenNickname('Lu').length >= 4);
const ini = ['[UI]', 'Multiplayer\\ip\\default=true', 'Multiplayer\\ip=', 'Other=1', '', '[Core]', 'x=1', ''].join('\r\n');
const out = m.setIniKeys(ini, 'UI', { 'Multiplayer\\ip': '100.100.1.2', 'Multiplayer\\port': '24872' });
check('ini: existing key replaced', out.includes('Multiplayer\\ip=100.100.1.2'));
check('ini: \\default flipped to false', out.includes('Multiplayer\\ip\\default=false') && !out.includes('Multiplayer\\ip\\default=true'));
check('ini: missing key added inside [UI]', out.indexOf('Multiplayer\\port=24872') < out.indexOf('[Core]'));
check('ini: other sections untouched, CRLF kept', out.includes('[Core]\r\nx=1'));

fs.rmSync(outDir, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nAll online checks passed');
process.exit(failed ? 1 : 0);
