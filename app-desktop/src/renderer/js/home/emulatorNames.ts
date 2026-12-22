/** Emulator each console opens in, for consoles without online support and for the texts before a launch. */
export const EMULATOR: Record<string, string> = {
  Switch: 'Eden',
  '3DS': 'Azahar',
  DS: 'melonDS',
  GBA: 'mGBA',
  PSP: 'PPSSPP',
  PS2: 'PCSX2',
  Wii: 'Dolphin',
  GameCube: 'Dolphin',
  WiiU: 'Cemu',
};
