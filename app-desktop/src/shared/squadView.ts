// What the window knows about the squad. No path, address or credential crosses here.
import type { GameCheck, SquadState } from './squad.js';
import type { GuideStep } from './onlineTypes.js';
import type { SteamNeeds, SteamStage } from './steam.js';
import type { SquadNotice } from '../main/squad/engine.js';

export interface InviteView {
  squad: string;
  leader: string;
  names: string[];
  count: number;
  /** Seconds until it goes away. */
  left: number;
}

/** This PC's side of the game being opened. */
export interface RoundScreen {
  round: string;
  host: boolean;
  stage: 'opening' | 'open' | 'failed';
  /** The click the emulator still needs, when Capivarii cannot make it. */
  steps: GuideStep[];
  code?: string;
}

/** The host's PC being prepared to open a game through Steam. stage null: waiting for the person's yes. */
export interface SteamSetup {
  title: string;
  needs: SteamNeeds;
  stage: SteamStage | null;
}

/** "Salve no jogo antes de sair". */
export interface ExitAsk {
  title: string;
  console: string;
  emulator: string;
  /** The emulator has no save state, or it did not make one. */
  why: 'no-state' | 'failed';
}

export interface SquadView {
  me: string;
  state: SquadState | null;
  /** Pictures of the people I know, by squad id. */
  faces: Record<string, string>;
  invites: InviteView[];
  asked: string | null;
  notice: SquadNotice | null;
  checks: Record<string, GameCheck>;
  screen: RoundScreen | null;
  playing: { title: string; console: string; save: 'state' | 'in-game' } | null;
  ask: ExitAsk | null;
  steamSetup: SteamSetup | null;
}
