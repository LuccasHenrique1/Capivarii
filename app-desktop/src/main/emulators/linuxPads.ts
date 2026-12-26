// The controllers of a Linux PC, with the identity SDL gives them: Cemu finds a controller by it.

export interface Pad {
  name: string;
  bus: number;
  vendor: number;
  product: number;
  version: number;
}

/** From /proc/bus/input/devices: what has a "js" handler is a controller. */
export function parsePads(devices: string): Pad[] {
  const pads: Pad[] = [];
  for (const block of devices.split(/\n\n+/)) {
    const id = block.match(/^I: Bus=([0-9a-f]+) Vendor=([0-9a-f]+) Product=([0-9a-f]+) Version=([0-9a-f]+)/m);
    const name = block.match(/^N: Name="(.*)"$/m)?.[1];
    if (!id || name === undefined || !/^H: Handlers=.*\bjs\d+/m.test(block)) continue;
    const [bus, vendor, product, version] = id.slice(1).map((x) => parseInt(x, 16));
    pads.push({ name, bus, vendor, product, version });
  }
  return pads;
}

/** SDL_crc16 */
function crc16(data: Buffer): number {
  let crc = 0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return crc;
}

/** SDL_CreateJoystickGUID, as SDL 2.26 and later write it: bus, checksum of the name, vendor, product, version. */
export function sdlGuid(pad: Pad): string {
  const b = Buffer.alloc(16);
  b.writeUInt16LE(pad.bus, 0);
  b.writeUInt16LE(crc16(Buffer.from(pad.name, 'utf8')), 2);
  b.writeUInt16LE(pad.vendor, 4);
  b.writeUInt16LE(pad.product, 8);
  b.writeUInt16LE(pad.version, 12);
  return b.toString('hex');
}

/** Inside a game opened by Steam, every controller is one of these, the friends' in Remote Play Together too. */
export const steamPad = (player: number): Pad => ({ name: `Microsoft X-Box 360 pad ${player}`, bus: 3, vendor: 0x28de, product: 0x11ff, version: 1 });
export const isSteamPad = (pad: Pad) => pad.vendor === 0x28de && pad.product === 0x11ff;
