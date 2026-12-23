// The invitations of one game on the host's screen: who gets which, who came in, who has to be let out.
import type { Round, StreamState } from '../../shared/squad.js';
import { RemotePlay, type ToolCommand } from './remotePlay.js';

export interface HostStreamDeps {
  command: ToolCommand;
  me: string;
  /** Linked Steam account of someone in the squad. */
  steamId(id: string): string | null;
  /** Tell the squad. */
  update(stream: StreamState): void;
  /** Something the host should know: 'watch-only', or why inviting failed. */
  trouble(code: string): void;
  /** Between tries while Steam still does not see the game. */
  retryMs?: number;
}

const TRIES = 20;

export class HostStream {
  private readonly play: RemotePlay;
  private round: Round;
  private invited = new Map<string, { friend: string | null; guest: number }>();
  private inside = new Map<string, string | null>();
  private removed = new Set<string>();
  private state: StreamState = { stage: 'inviting', links: {}, sent: [], joined: [], others: 0 };
  private over = false;

  constructor(round: Round, private readonly deps: HostStreamDeps) {
    this.round = round;
    this.play = new RemotePlay(deps.command, {
      joined: (who) => {
        this.inside.set(who.key, this.whoIs(who));
        this.count();
      },
      left: (key) => this.gone(key),
      onlyWatching: () => deps.trouble('watch-only'),
    });
    void this.run();
  }

  private others() {
    return this.round.players.filter((p) => p !== this.deps.me && !this.round.out.includes(p));
  }

  private tell(change: Partial<StreamState>) {
    if (this.over) return;
    this.state = { ...this.state, ...change };
    this.deps.update(this.state);
  }

  private async run() {
    const problem = await this.play.start();
    if (this.over) return void this.play.quit();
    if (problem) {
      this.deps.trouble(problem);
      return this.tell({ stage: 'manual' });
    }
    const friends = await this.play.friends();
    // One at a time, and each friend hears about theirs at once.
    let good = 0;
    for (const id of this.others()) if (await this.invite(id, friends)) good++;
    this.tell({ stage: good ? 'ready' : 'manual' });
  }

  private async invite(id: string, friends: Set<string>): Promise<boolean> {
    const account = this.deps.steamId(id);
    let friend = account && friends.has(account) ? account : null;
    for (let i = 0; i < TRIES && !this.over && this.others().includes(id); i++) {
      const res = await this.play.invite(friend);
      if (res && !('error' in res)) {
        this.invited.set(id, { friend, guest: res.guest });
        this.tell({
          links: res.link ? { ...this.state.links, [id]: res.link } : this.state.links,
          sent: friend ? [...new Set([...this.state.sent, id])] : this.state.sent,
        });
        return true;
      }
      if (res?.error === 'no-game') {
        // Cemu is on the screen before Steam says a game is running.
        await new Promise((r) => setTimeout(r, this.deps.retryMs ?? 2000));
      } else if (friend) friend = null; // Steam refused the friend: a link still works
      else {
        this.deps.trouble(res?.error || 'no-answer');
        return false;
      }
    }
    if (!this.over) this.deps.trouble('no-game');
    return false;
  }

  private whoIs(who: { steamId: string | null; guest: number | null }): string | null {
    const free = this.others().filter((id) => ![...this.inside.values()].includes(id));
    const byGuest = who.guest !== null && free.find((id) => this.invited.get(id)?.guest === who.guest);
    const byAccount = who.steamId && free.find((id) => this.deps.steamId(id) === who.steamId);
    // Someone who opened the link in a Steam account they did not link: certain only when one person is missing.
    return byGuest || byAccount || (who.steamId && free.length === 1 ? free[0] : null);
  }

  private count() {
    const people = [...this.inside.values()];
    this.tell({ joined: people.filter((p): p is string => !!p), others: people.filter((p) => !p).length });
  }

  private gone(key: string) {
    const id = this.inside.get(key);
    this.inside.delete(key);
    this.count();
    // A link lets one person in once: whoever dropped gets a new one.
    if (id && !this.over && this.others().includes(id)) void this.play.friends().then((f) => this.invite(id, f));
  }

  /** The squad changed: whoever left the game also leaves the screen. */
  sync(round: Round) {
    this.round = round;
    for (const id of round.out) {
      if (id === this.deps.me || this.removed.has(id)) continue;
      this.removed.add(id);
      const key = [...this.inside].find(([, who]) => who === id)?.[0];
      const inv = this.invited.get(id);
      if (key) this.play.remove(key);
      else if (inv) this.play.cancel(inv.friend, inv.guest);
      const { [id]: _, ...links } = this.state.links;
      this.tell({ links, sent: this.state.sent.filter((x) => x !== id) });
    }
  }

  async end() {
    this.over = true;
    await this.play.end();
  }
}
