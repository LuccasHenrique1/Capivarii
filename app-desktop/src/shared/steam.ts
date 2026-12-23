// "Modo Steam": one person opens the game through Steam and the others play on that screen (Remote Play Together).
// What the window and the main process both need to know about it.

/** A person's SteamID64, as text: it does not fit a JavaScript number. */
export const isSteamId = (v: unknown): v is string => typeof v === 'string' && /^7656119\d{10}$/.test(v);

/** A Remote Play Together invitation. The only kind of link a squad message may carry. */
export const isInviteLink = (v: unknown): v is string => typeof v === 'string' && v.length <= 300 && /^https:\/\/s\.team\/[A-Za-z0-9/_\-?=&.%+]+$/.test(v);

/** What Capivarii still has to do on the host's PC before a game can be opened through Steam. */
export interface SteamNeeds {
  /** Download the program that starts Remote Play Together. */
  tool: boolean;
  /** Add the games to Steam's library. */
  shortcuts: boolean;
  /** Steam has to be closed for that. */
  restart: boolean;
}

export type SteamStage = 'tool' | 'closing' | 'shortcuts' | 'starting';

export const STEAM_TOOL = {
  name: 'RemotePlayWhatever',
  by: 'Casual-Gamer8001',
  page: 'https://github.com/Casual-Gamer8001/RemotePlayWhatever',
};

/** The Steam account linked in the person's profile. */
export interface SteamAccount {
  id: string;
  name: string;
}
