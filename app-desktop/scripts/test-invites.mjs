// Self-tests for the invitations: the code a friend pastes, how far they are, and what the owner's PC asks Tailscale.
// Tailscale's API is a fake here: nothing leaves this PC. Run: npm run test:invites
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capivarii-invites-'));
fs.writeFileSync(path.join(dir, 'electron.js'), 'export const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from("enc:" + Buffer.from(s).toString("base64")), decryptString: (b) => Buffer.from(b.toString().slice(4), "base64").toString() };');
fs.writeFileSync(
  path.join(dir, 'entry.ts'),
  ['src/shared/inviteCode.ts', 'src/main/online/joining.ts', 'src/main/online/invites.ts'].map((f) => `export * from ${JSON.stringify(path.join(root, f))};`).join('\n')
);
await build({ entryPoints: [path.join(dir, 'entry.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'b.mjs'), alias: { electron: path.join(dir, 'electron.js') }, logLevel: 'error' });
const m = await import(pathToFileURL(path.join(dir, 'b.mjs')).href);

let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && extra ? `  (${extra})` : ''}`);
  if (!ok) failed++;
};

// --- the code
const url = (n) => `https://login.tailscale.com/admin/invite/${n}`;
const guest = { kind: 'guest', from: 'João 🦫', net: 'joao.github', links: [{ url: url('aaa'), device: 'pc-joao' }, { url: url('bbb'), device: 'pc-ana' }] };
const code = m.packInvite(guest);
check('a code reads back the same', JSON.stringify(m.readInvite(code)) === JSON.stringify(guest));
check('also from the middle of a message', m.readInvite(`Bora jogar!\n2. cole:\n${code}\nvaleu`)?.links.length === 2);
check('other text is not an invitation', m.readInvite('oi') === null && m.readInvite('CAPI-' + 'x'.repeat(40)) === null);
const evil = m.packInvite({ ...guest, links: [{ url: 'https://evil.example/admin/invite/x', device: 'a' }, { url: 'https://login.tailscale.com.evil.example/x', device: 'b' }] });
check("only Tailscale's own links are let through", m.readInvite(evil) === null);
check("a page that lets someone else's PC into the account is refused", m.readInvite(m.packInvite({ ...guest, links: [{ url: 'https://login.tailscale.com/a/1234abcd', device: 'a' }] })) === null);
check('a file: link is refused', m.readInvite(m.packInvite({ ...guest, links: [{ url: 'file:///C:/x.exe', device: 'a' }] })) === null);

// --- how far the friend is
const j = { code: guest, opened: -1, openedAt: 0 };
const at = (connected, net, shared) => m.joinProgress(j, { connected, net, shared });
check('the next link is one still missing, whatever the order', at(true, 'x', ['pc-ana']).next === 0 && at(true, 'x', ['pc-joao']).next === 1);
check('a guest accepts one PC at a time', at(true, 'x', ['PC-Joao']).accepted === 1 && !at(true, 'x', ['PC-Joao']).done);
check('a guest is in with every PC', at(true, 'x', ['pc-joao', 'pc-ana']).done);
check('signed out counts nothing', at(false, null, ['pc-joao', 'pc-ana']).accepted === 0);
const member = { code: { kind: 'member', from: 'João', net: 'joao.github', links: [{ url: url('m'), device: '' }] }, opened: 0, openedAt: 0 };
check('a member is in once in that network', m.joinProgress(member, { connected: true, net: 'joao.github', shared: [] }).done);
check('and not in another one', !m.joinProgress(member, { connected: true, net: 'outra', shared: [] }).done);

// --- the owner's PC
const calls = [];
const world = { status: 200, invite: { u1: 404, d1: { accepted: true }, d2: { accepted: false } } };
globalThis.fetch = async (u, o) => {
  const route = String(u).replace('https://api.tailscale.com/api/v2', '');
  calls.push(`${o.method} ${route}`);
  const reply = (status, v) => new Response(JSON.stringify(v), { status });
  if (world.status !== 200) return reply(world.status, { message: 'no' });
  if (route.endsWith('/devices')) return reply(200, { devices: [{ nodeId: 'n1', name: 'pc-joao.tail.ts.net', os: 'windows' }, { nodeId: 'n2', name: 'cel.tail.ts.net', os: 'android' }, { nodeId: 'n3', name: 'pc-de-fora.x', os: 'windows', isExternal: true }] });
  if (route.endsWith('/users')) return reply(200, { users: [{ type: 'member', status: 'active' }, { type: 'member', status: 'idle' }, { type: 'shared' }, { type: 'member', status: 'suspended' }] });
  if (route.endsWith('/user-invites') && o.method === 'GET') return reply(200, [{ id: 'u9' }]);
  if (o.method === 'POST') return reply(200, [{ id: 'new', inviteUrl: url('new') }]);
  const id = route.split('/').pop();
  const v = world.invite[id];
  return typeof v === 'number' ? reply(v, {}) : reply(200, v);
};
const store = m.CredentialStore.forUserData(dir);
// Made up, and put together here so that secret scanners do not take it for a real key.
await store.save(['tskey', 'api', 'kTEST1CNTRL', 'abcdefghijklmnop'].join('-'));
const onDisk = fs.readdirSync(dir).filter((f) => /credential|credencial/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
check('the credential is never plain on disk', !!onDisk && !onDisk.includes('tskey-api'));
const team = await store.team('n1');
check('places: active people, not shared ones', team.members === 2 && team.pending === 1, JSON.stringify(team));
check('only Windows PCs of this network can host', team.devices.length === 1 && team.devices[0].name === 'pc-joao');
check("the token is of this PC's network", team.owns && !(await store.team('elsewhere')).owns);
const made = await store.createDeviceInvite('n1');
check('an invitation has its link and id', made.url === url('new') && made.id === 'new' && calls.some((c) => c.startsWith('POST /device/n1/')), calls.join());
check('a used invitation is noticed', (await store.inviteUsed('member', 'u1')) && (await store.inviteUsed('guest', 'd1')) && !(await store.inviteUsed('guest', 'd2')));
world.invite.d1 = 404;
check('canceling a link that is already gone is fine', await store.revokeInvite('guest', 'd1').then(() => true, () => false));
world.status = 500;
check('canceling that failed says so', await store.revokeInvite('guest', 'd2').then(() => false, () => true));
world.status = 401;
const err = await store.team('n1').catch((e) => e);
check('an expired token says so', err?.code === 'expired');
check('and the token is not in the error', !String(err?.message).includes('tskey'));

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nAll invitation checks passed');
process.exit(failed ? 1 : 0);
