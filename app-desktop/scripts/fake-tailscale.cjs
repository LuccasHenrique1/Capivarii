// A pretend tailscale.exe for the tests: it answers the CLI calls Capivarii makes and never starts a program.
const { EventEmitter } = require('node:events');

const world = {
  current: 'aaaa', // selected profile; null while a login is under way
  profiles: { aaaa: { tailnet: 'eu@example.com', ip: '100.64.0.1', node: 'nOLD' } },
  state: 'Running',
  json: true, // false: a version whose `switch --list` has no --json
  loginDelay: 60, // ms before `login` leaves the old network, as the real one takes a moment
  login: null,
  calls: [],
};

function status() {
  const p = world.profiles[world.current];
  const running = world.state === 'Running' && p;
  return {
    BackendState: world.state,
    AuthURL: '',
    Self: p ? { ID: p.node, HostName: 'meu-pc', UserID: 1, TailscaleIPs: running ? [p.ip] : [] } : null,
    User: { 1: { ID: 1, LoginName: 'eu@example.com', DisplayName: 'Eu' } },
    CurrentTailnet: running ? { Name: p.tailnet } : null,
    Peer: running && p.peer ? { k: { ID: 'nPEER', HostName: 'pc-amigo', UserID: 2, TailscaleIPs: ['100.64.0.77'], Online: true } } : {},
  };
}

function execFile(exe, args, opts, cb) {
  world.calls.push(args.join(' '));
  const reply = (err, out = '') => setTimeout(() => cb(err ? new Error(err) : null, out, err || ''), 5);
  if (args[0] === 'status') return reply(null, JSON.stringify(status()));
  if (args[0] === 'switch' && args[1] === '--list') {
    const list = Object.entries(world.profiles).map(([id, p]) => ({ id, tailnet: p.tailnet, account: 'eu@example.com', selected: id === world.current }));
    if (args[2] === '--json') return world.json ? reply(null, JSON.stringify(list)) : reply('flag provided but not defined: -json');
    return reply(null, ['ID    Tailnet  Account', ...list.map((n) => `${n.id}  ${n.tailnet}  ${n.account}${n.selected ? '*' : ''}`)].join('\n'));
  }
  if (args[0] === 'switch') {
    if (!world.profiles[args[1]]) return reply('No profile found');
    world.current = args[1];
    world.state = 'Running';
    return reply(null);
  }
  return reply(`unexpected call: ${args.join(' ')}`);
}

function spawn(exe, args) {
  world.calls.push(`spawn ${args.join(' ')}`);
  const child = new EventEmitter();
  Object.assign(child, { stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, unref() {} });
  const exit = (code) => {
    if (child.exitCode !== null || child.killed) return;
    child.exitCode = code;
    child.emit('exit', code);
  };
  child.kill = () => {
    child.killed = true;
    setTimeout(() => child.emit('exit', null), 5);
  };
  if (args[0] === 'login') {
    world.login = {
      /** The user finished in the browser. */
      finish(id, profile, state = 'Running') {
        world.profiles[id] = profile;
        world.current = id;
        world.state = state;
        if (state === 'Running') exit(0);
      },
      fail: () => exit(1),
    };
    setTimeout(() => {
      if (child.killed) return;
      world.current = null;
      world.state = 'NeedsLogin';
      child.stderr.emit('data', Buffer.from('To authenticate, visit:\n\n\thttps://login.tailscale.com/a/abc123\n'));
    }, world.loginDelay);
  }
  return child;
}

module.exports = { execFile, spawn, exec: execFile, world };
