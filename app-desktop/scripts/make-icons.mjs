#!/usr/bin/env node
// Draws Capivarii's icon (a caramel tile with two small ears and a dark "C", the same logo as
// the opening screen, .splash-logo in motion.css) with no
// dependencies, and writes every image electron-builder and the renderer need:
//   build/icon.png (1024), build/icon.icns (same PNG, as upstream ships it), build/icon.ico
//   (16-256, PNG-encoded), the NSIS header/sidebar BMPs and src/renderer/assets/logo.png.
// Usage: node scripts/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CARAMEL = [0xe3, 0xa1, 0x5f]; // --accent-bright
const EAR = [0xc9, 0x81, 0x3f]; // --accent-deep
const INK = [0x3a, 0x24, 0x10]; // --accent-ink
const GRAPHITE_TOP = [0x33, 0x35, 0x3a];
const GRAPHITE_BOTTOM = [0x1f, 0x20, 0x24];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Signed distance to a rounded square of half-size h and corner radius r (centre at origin).
function roundedBox(x, y, h, r) {
  const qx = Math.abs(x) - h + r;
  const qy = Math.abs(y) - h + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Outline of the "C" of the interface font (Rounded M+ ExtraBold), centred, in units of the font size.
const LETTER_C = [
  [0.08, 0.375], [0.027, 0.372], [-0.022, 0.364], [-0.067, 0.351], [-0.108, 0.332], [-0.145, 0.308], [-0.178, 0.278], [-0.207, 0.243],
  [-0.23, 0.204], [-0.248, 0.16], [-0.262, 0.111], [-0.269, 0.058], [-0.272, 0], [-0.269, -0.057], [-0.262, -0.11], [-0.249, -0.158],
  [-0.232, -0.202], [-0.209, -0.241], [-0.181, -0.277], [-0.149, -0.307], [-0.112, -0.331], [-0.072, -0.35], [-0.028, -0.364], [0.021, -0.372],
  [0.073, -0.375], [0.098, -0.375], [0.123, -0.374], [0.146, -0.372], [0.168, -0.37], [0.189, -0.367], [0.209, -0.364], [0.217, -0.362],
  [0.224, -0.36], [0.231, -0.356], [0.237, -0.352], [0.243, -0.346], [0.248, -0.34], [0.253, -0.333], [0.256, -0.326], [0.259, -0.319],
  [0.261, -0.311], [0.263, -0.303], [0.263, -0.295], [0.263, -0.263], [0.263, -0.256], [0.261, -0.25], [0.259, -0.244], [0.255, -0.239],
  [0.251, -0.234], [0.246, -0.23], [0.24, -0.226], [0.234, -0.224], [0.228, -0.222], [0.222, -0.222], [0.216, -0.222], [0.209, -0.223],
  [0.19, -0.228], [0.171, -0.231], [0.151, -0.234], [0.132, -0.236], [0.113, -0.238], [0.093, -0.238], [0.064, -0.236], [0.037, -0.231],
  [0.013, -0.223], [-0.009, -0.211], [-0.03, -0.196], [-0.048, -0.177], [-0.063, -0.155], [-0.076, -0.13], [-0.085, -0.102], [-0.092, -0.071],
  [-0.097, -0.037], [-0.098, 0], [-0.096, 0.037], [-0.092, 0.07], [-0.085, 0.101], [-0.074, 0.129], [-0.06, 0.155], [-0.044, 0.177],
  [-0.025, 0.196], [-0.004, 0.212], [0.019, 0.224], [0.044, 0.233], [0.071, 0.238], [0.1, 0.24], [0.12, 0.24], [0.14, 0.238],
  [0.159, 0.236], [0.179, 0.233], [0.198, 0.23], [0.217, 0.225], [0.224, 0.224], [0.23, 0.224], [0.236, 0.224], [0.243, 0.226],
  [0.249, 0.228], [0.255, 0.232], [0.26, 0.236], [0.264, 0.241], [0.268, 0.246], [0.27, 0.252], [0.272, 0.258], [0.272, 0.265],
  [0.272, 0.295], [0.272, 0.303], [0.27, 0.311], [0.268, 0.319], [0.265, 0.326], [0.261, 0.333], [0.257, 0.34], [0.251, 0.346],
  [0.245, 0.352], [0.239, 0.356], [0.232, 0.36], [0.225, 0.362], [0.217, 0.364], [0.197, 0.367], [0.176, 0.37], [0.153, 0.372],
  [0.13, 0.374], [0.105, 0.375],
];
function insideLetter(x, y) {
  if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) return false;
  let inside = false;
  for (let i = 0, j = LETTER_C.length - 1; i < LETTER_C.length; j = i++) {
    const [xi, yi] = LETTER_C[i];
    const [xj, yj] = LETTER_C[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const TILE = 1.86; // side of the tile; the canvas goes from -1 to 1
const TILE_Y = 0.045; // moved down a little to leave room for the ears

/** Renders the icon into an RGBA buffer, transparent around the tile. */
function renderIcon(size) {
  const out = Buffer.alloc(size * size * 4);
  const ss = size <= 64 ? 4 : 2; // supersampling per axis
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          // Normalised coordinates in [-1, 1].
          const x = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
          // Position inside the tile, in units of its side, from its centre.
          const u = x / TILE;
          const v = (y - TILE_Y) / TILE;
          let col = [0, 0, 0];
          let alpha = 0;
          if (Math.hypot(Math.abs(u) - 0.24, v + 0.45) <= 0.1) {
            col = EAR;
            alpha = 1;
          }
          if (roundedBox(u, v, 0.5, 0.31) <= 0) {
            col = insideLetter(u / 0.6, v / 0.6) ? INK : CARAMEL;
            alpha = 1;
          }
          r += col[0] * alpha; g += col[1] * alpha; b += col[2] * alpha; a += alpha;
        }
      }
      const n = ss * ss;
      const i = (py * size + px) * 4;
      out[i] = a ? Math.round(r / a) : 0;
      out[i + 1] = a ? Math.round(g / a) : 0;
      out[i + 2] = a ? Math.round(b / a) : 0;
      out[i + 3] = Math.round((a / n) * 255);
    }
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(sizes) {
  const images = sizes.map((s) => encodePng(s, renderIcon(s)));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    header[e] = s >= 256 ? 0 : s;
    header[e + 1] = s >= 256 ? 0 : s;
    header.writeUInt16LE(1, e + 4); // planes
    header.writeUInt16LE(32, e + 6); // bpp
    header.writeUInt32LE(images[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([header, ...images]);
}

// 24-bit bottom-up BMP, which is what NSIS expects for its header and sidebar art.
function encodeBmp(width, height, pixel) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const data = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const i = (height - 1 - y) * rowSize + x * 3;
      data[i] = b; data[i + 1] = g; data[i + 2] = r;
    }
  }
  const head = Buffer.alloc(54);
  head.write('BM', 0, 'ascii');
  head.writeUInt32LE(54 + data.length, 2);
  head.writeUInt32LE(54, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(width, 18);
  head.writeInt32LE(height, 22);
  head.writeUInt16LE(1, 26);
  head.writeUInt16LE(24, 28);
  head.writeUInt32LE(data.length, 34);
  head.writeInt32LE(2835, 38);
  head.writeInt32LE(2835, 42);
  return Buffer.concat([head, data]);
}

// Composites the icon (size s, top-left ox/oy) over a graphite gradient.
function installerArt(width, height, s, ox, oy) {
  const c = renderIcon(s);
  return encodeBmp(width, height, (x, y) => {
    let col = mix(GRAPHITE_TOP, GRAPHITE_BOTTOM, y / (height - 1));
    const lx = x - ox;
    const ly = y - oy;
    if (lx >= 0 && ly >= 0 && lx < s && ly < s) {
      const i = (ly * s + lx) * 4;
      const a = c[i + 3] / 255;
      col = mix(col, [c[i], c[i + 1], c[i + 2]], a);
    }
    return col.map((v) => Math.round(v));
  });
}

const write = (rel, buf) => {
  const file = path.join(root, rel);
  fs.writeFileSync(file, buf);
  console.log(`  ${rel} (${(buf.length / 1024).toFixed(1)} KB)`);
};

console.log('Capivarii icons:');
const big = encodePng(1024, renderIcon(1024));
write('build/icon.png', big);
write('build/icon.icns', big); // upstream also ships a PNG here; electron-builder converts it on macOS
write('src/renderer/assets/logo.png', encodePng(512, renderIcon(512)));
write('build/icon.ico', encodeIco([16, 24, 32, 48, 64, 128, 256]));
write('build/installerHeader.bmp', installerArt(150, 57, 44, 150 - 44 - 8, 6));
write('build/installerSidebar.bmp', installerArt(164, 314, 112, 26, 40));
write('build/uninstallerSidebar.bmp', installerArt(164, 314, 112, 26, 40));
