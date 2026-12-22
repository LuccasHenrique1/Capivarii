// DEV ONLY. Loaded only when the build defines __CAPIVARII_DEV__ = true AND CAPIVARII_FAKE_PEER=1 is set.
// Release builds define __CAPIVARII_DEV__ = false, so esbuild drops the import and this file is not in the app.
// The fake friend enters at the data layer: Friends, Sessions and Join run their real code on it.
import type { FriendView } from '../../shared/onlineTypes.js';

export const FAKE_PEER_MARKER = 'capivarii-fake-peer-dev-only';
export const FAKE_GUEST_NAME = 'Capivara de Teste';
/** Stand-in "my Tailscale IP" so a dev build can show the host screens without Tailscale. */
export const FAKE_SELF_IP = '100.101.102.100';

export function fakeFriends(now: number): FriendView[] {
  const game = { title: 'Mario Kart 8 Deluxe', console: 'Switch', titleId: '0100152000022000' };
  return [
    {
      id: 'fake:capivara',
      ip: '100.101.102.103',
      device: 'pc-da-capivara',
      owner: FAKE_GUEST_NAME,
      mine: false,
      tailscaleOnline: true,
      sharedWithMe: false,
      guest: false,
      member: true,
      lastSeen: now,
      fake: true,
      presence: {
        app: 'capivarii',
        v: 1,
        name: FAKE_GUEST_NAME,
        avatar: null,
        status: 'playing',
        game,
        room: {
          id: 'fakeroom01',
          mode: 'rede',
          console: 'Switch',
          emulator: 'Eden',
          game,
          port: 24872,
          members: [FAKE_GUEST_NAME],
          max: 8,
          startedAt: now - 4 * 60_000,
        },
      },
    },
    {
      id: 'fake:ana',
      ip: '100.101.102.104',
      device: 'notebook-da-ana',
      owner: 'Ana (teste)',
      mine: false,
      tailscaleOnline: true,
      sharedWithMe: false,
      guest: false,
      member: true,
      lastSeen: now,
      fake: true,
      presence: null,
    },
  ];
}
