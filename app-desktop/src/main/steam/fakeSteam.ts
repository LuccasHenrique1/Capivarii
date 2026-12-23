// DEV ONLY (compiled out of releases, like testNet.ts): a pretend Steam for scripts/duo.mjs. CAPIVARII_FAKE_STEAM is a
// folder laid out like Steam's, where the shortcuts file is really written; CAPIVARII_FAKE_RPW is a script that speaks
// RemotePlayWhatever's protocol. The real Steam is never read or touched.
import fs from 'node:fs';
import path from 'node:path';
import { parseLoginUsers, accountOf, type SteamClient, type SteamInfo } from './client.js';
import type { SteamTool } from './remotePlay.js';

export class FakeSteam implements SteamClient {
  private up = true;
  constructor(private readonly dir: string | null) {}

  async info(): Promise<SteamInfo> {
    if (!this.dir) return { dir: null, running: false, user: null, signedIn: false, game: 0, accounts: [] };
    const users = parseLoginUsers(fs.readFileSync(path.join(this.dir, 'config', 'loginusers.vdf'), 'utf8'));
    return { dir: this.dir, running: this.up, signedIn: this.up, user: accountOf(users[0].id), game: 0, accounts: users.map(({ id, name }) => ({ id, name })) };
  }
  async close() {
    setTimeout(() => (this.up = false), 1500);
  }
  start() {
    setTimeout(() => (this.up = true), 1500);
  }
  run(gameId: string) {
    console.log('[test] steam://rungameid/' + gameId);
  }
}

export class FakeTool implements SteamTool {
  constructor(private readonly dir: string, private readonly script: string) {}
  private get mark() {
    return path.join(this.dir, 'tool-installed');
  }
  ready() {
    return fs.existsSync(this.mark);
  }
  async install() {
    await new Promise((r) => setTimeout(r, 1200));
    fs.writeFileSync(this.mark, '');
  }
  command() {
    return { file: process.execPath, args: [this.script], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  }
}
