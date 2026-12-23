// A pretend RemotePlayWhatever --serve, for tests: it speaks the protocol (docs/serve-protocol.md in that repository)
// and never touches Steam. FAKE_RPW, space separated:
//   no-steam | methods-missing   it cannot start          silent     it never says anything
//   late                          the first two invitations find no game
//   no-invites                    Steam refuses them all   refuse-friends   Steam refuses friends, links work
//   join=<ms>                     whoever is invited comes in that much later (default: nobody comes in)
//   account=<steamid64>           whoever uses a link is signed in to this account
//   friends=<id>,<id>             the friend list
const flags = (process.env.FAKE_RPW || '').split(' ').filter(Boolean);
const has = (f) => flags.includes(f);
const value = (f) => flags.find((x) => x.startsWith(`${f}=`))?.slice(f.length + 1);
const say = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
if (has('silent')) setInterval(() => {}, 1000);
else if (has('no-steam') || has('methods-missing')) {
  say({ event: 'error', error: has('no-steam') ? 'steam-not-running' : 'methods-missing', message: 'x' });
  process.exitCode = 1;
} else {
  let guest = 0;
  let blind = has('late') ? 2 : 0;
  const log = process.env.FAKE_RPW_LOG && ((l) => require('node:fs').appendFileSync(process.env.FAKE_RPW_LOG, `${l}\n`));
  const inside = new Map();
  console.log('not a protocol line');
  say({ event: 'ready', protocol: 1, build: 144, steamid: '76561190000000001', name: 'Host' });
  const invite = (command, id) => {
    if (blind-- > 0) return say({ event: 'error', command, error: 'no-game', message: 'Start a game through Steam first.' });
    const n = ++guest;
    if (has('no-invites') || (id !== '0' && has('refuse-friends'))) return say({ event: 'invite', steamid: id, guest: n, result: 'failed', code: 3, message: 'x' });
    setTimeout(() => say({ event: 'invite', steamid: id, guest: n, result: 'ok', url: `https://s.team/remoteplay/connect/${1000 + n}` }), 30);
    const ms = value('join');
    if (!ms) return;
    const steamid = id !== '0' ? id : value('account') || '0';
    const key = steamid !== '0' ? steamid : ((0xffffffffn << 32n) | BigInt(n)).toString();
    setTimeout(() => {
      inside.set(key, steamid);
      say({ event: 'joined', key, steamid, name: `Steam Link guest ${n}` });
    }, 30 + Number(ms));
  };
  let text = '';
  process.stdin.on('data', (d) => {
    text += d;
    const lines = text.split('\n');
    text = lines.pop();
    for (const line of lines) {
      log?.(line);
      const [cmd, a] = line.trim().split(' ');
      if (cmd === 'link') invite('link', '0');
      else if (cmd === 'invite') invite('invite', a);
      else if (cmd === 'friends') say({ event: 'friends', friends: (value('friends') || '').split(',').filter(Boolean).map((steamid) => ({ steamid, name: 'x', state: 'online', game: '' })) });
      else if (cmd === 'remove') {
        if (inside.has(a)) say({ event: 'left', key: a, steamid: inside.get(a), name: 'x' });
        inside.delete(a);
      } else if (cmd === 'end') say({ event: 'ended' });
      else if (cmd === 'quit') {
        say({ event: 'bye' });
        process.exit(0);
      }
    }
  });
  process.stdin.on('end', () => process.exit(0));
}
