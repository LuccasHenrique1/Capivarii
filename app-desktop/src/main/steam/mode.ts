// "Modo Steam" on this PC: is Steam ready to open this game, what is missing, and doing it.
import fs from 'node:fs';
import path from 'node:path';
import type { SteamAccount, SteamNeeds, SteamStage } from '../../shared/steam.js';
import type { SteamState } from '../../shared/squad.js';
import { addShortcuts, hasShortcut, runGameId, shortcutId, type SteamGame } from './shortcuts.js';
import { shortcutsFile, type SteamClient, type SteamInfo } from './client.js';
import type { SteamTool } from './remotePlay.js';

export type Prepared = { ok: true } | { ok: false; code: string };

const REFRESH_MS = 4000;

export class SteamMode {
  private last: SteamInfo | null = null;
  private at = 0;
  private asking: Promise<SteamInfo> | null = null;
  private busy: Promise<Prepared> | null = null;

  constructor(
    private readonly client: SteamClient,
    readonly tool: SteamTool,
    private readonly deps: { games: () => SteamGame[]; changed: () => void; stepMs?: number }
  ) {}

  private refresh(): Promise<SteamInfo> {
    return (this.asking ??= this.client
      .info()
      .then((info) => {
        this.last = info;
        this.at = Date.now();
        this.deps.changed();
        return info;
      })
      .finally(() => (this.asking = null)));
  }

  /** What is known now; asks again in the background when it is old. null: not known yet. */
  state(game: SteamGame | null): SteamState | null {
    if (Date.now() - this.at > REFRESH_MS) void this.refresh().catch((err) => console.warn('Steam:', String(err)));
    const info = this.last;
    if (!info) return null;
    if (!info.dir) return 'none';
    if (this.busy || !game || !info.signedIn) return 'setup';
    const needs = this.needsWith(info, game);
    return needs.tool || needs.shortcuts ? 'setup' : 'ready';
  }

  private read(info: SteamInfo): Buffer | null {
    if (!info.dir || !info.user) return null;
    try {
      return fs.readFileSync(shortcutsFile(info.dir, info.user));
    } catch (err: any) {
      if (err?.code === 'ENOENT') return null;
      throw err;
    }
  }

  private needsWith(info: SteamInfo, game: SteamGame): SteamNeeds {
    let missing = true;
    try {
      missing = !hasShortcut(this.read(info), game);
    } catch {
      // a file this does not understand: prepare() says so
    }
    return { tool: !this.tool.ready(), shortcuts: missing, restart: missing && info.running };
  }

  async needs(game: SteamGame): Promise<SteamNeeds> {
    return this.needsWith(await this.refresh(), game);
  }

  async accounts(): Promise<SteamAccount[]> {
    return (await this.refresh()).accounts;
  }

  /** Downloads the program, adds the games to Steam and leaves Steam open and signed in. */
  prepare(game: SteamGame, onStage: (s: SteamStage) => void): Promise<Prepared> {
    return (this.busy ??= this.run(game, onStage)
      .catch((err): Prepared => {
        console.warn('Steam setup:', String(err?.message || err));
        return { ok: false, code: 'steam-setup' };
      })
      .finally(async () => {
        this.busy = null;
        await this.refresh().catch(() => {});
      }));
  }

  private async until(ok: (i: SteamInfo) => boolean, seconds: number): Promise<SteamInfo | null> {
    const step = this.deps.stepMs ?? 1000;
    for (let i = 0; i < seconds; i++) {
      const info = await this.client.info();
      if (ok(info)) return info;
      await new Promise((r) => setTimeout(r, step));
    }
    return null;
  }

  private async run(game: SteamGame, onStage: (s: SteamStage) => void): Promise<Prepared> {
    const no = (code: string): Prepared => ({ ok: false, code });
    if (!this.tool.ready()) {
      onStage('tool');
      try {
        await this.tool.install();
      } catch (err: any) {
        console.warn('RemotePlayWhatever:', String(err?.message || err));
        return no('steam-tool');
      }
    }
    let info = await this.client.info();
    if (!info.dir) return no('steam-missing');
    if (!info.user) {
      // Nobody ever signed in here: only the person can do that.
      onStage('starting');
      if (!info.running) this.client.start();
      const signed = await this.until((i) => i.signedIn, 180);
      if (!signed) return no('steam-login');
      info = signed;
    }
    if (this.needsWith(info, game).shortcuts) {
      // Every Wii U game at once: Steam does not have to close again for the next one.
      const games = this.deps.games();
      const all = games.some((g) => g.key === game.key) ? games : [...games, game];
      addShortcuts(this.read(info), all); // a file this cannot change: say so before closing Steam
      if (info.running) {
        // Steam reads the list when it starts and may write its own copy when it closes, so it has to be closed.
        if (info.game) return no('steam-in-game');
        onStage('closing');
        await this.client.close();
        if (!(await this.until((i) => !i.running, 60))) return no('steam-wont-close');
      }
      onStage('shortcuts');
      const file = shortcutsFile(info.dir!, info.user!);
      const before = this.read(info);
      const after = addShortcuts(before, all);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (before && !fs.existsSync(`${file}.capivarii-backup`)) fs.writeFileSync(`${file}.capivarii-backup`, before);
      fs.writeFileSync(`${file}.capivarii-new`, after);
      fs.renameSync(`${file}.capivarii-new`, file);
    }
    info = await this.client.info();
    if (!info.signedIn) {
      onStage('starting');
      if (!info.running) this.client.start();
      const signed = await this.until((i) => i.signedIn, 180);
      if (!signed) return no('steam-login');
      info = signed;
    }
    // Someone else signed in: the games went to the other account. Trying again puts them in this one.
    return this.needsWith(info, game).shortcuts ? no('steam-account') : { ok: true };
  }

  open(game: SteamGame) {
    this.client.run(runGameId(shortcutId(game.key)));
  }
}
