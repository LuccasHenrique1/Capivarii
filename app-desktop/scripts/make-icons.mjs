#!/usr/bin/env node
// Draws Capivarii's provisional icon (a rounded caramel "C" on a graphite tile) with no
// dependencies, and writes every image electron-builder and the renderer need:
//   build/icon.png (1024), build/icon.icns (same PNG, as upstream ships it), build/icon.ico
//   (16-256, PNG-encoded), the NSIS header/sidebar BMPs and src/renderer/assets/logo.png.
// Usage: node scripts/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CARAMEL = [0xc9, 0x8a, 0x4e];
const CARAMEL_LIGHT = [0xdd, 0xa4, 0x6a];
const GRAPHITE_TOP = [0x33, 0x35, 0x3a];
const GRAPHITE_BOTTOM = [0x1f, 0x20, 0x24];

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Signed distance to a rounded square of half-size h and corner radius r (centre at origin).
function roundedBox(x, y, h, r) {
  const qx = Math.abs(x) - h + r;
  const qy = Math.abs(y) - h + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Distance to a circular arc of radius R that leaves a gap of +-gap radians around angle 0
// (the opening of the "C" faces right). Endpoints are round because we measure to points.
function arcDistance(x, y, R, gap) {
  const a = Math.atan2(y, x);
  if (Math.abs(a) >= gap) return Math.abs(Math.hypot(x, y) - R);
  const ex = R * Math.cos(gap);
  const ey = R * Math.sin(gap);
  return Math.min(Math.hypot(x - ex, y - ey), Math.hypot(x - ex, y + ey));
}

/**
 * Renders the icon into an RGBA buffer. `tile` false draws the bare "C" on transparent
 * (used inside the installer artwork, which has its own background).
 */
function renderIcon(size, { tile = true } = {}) {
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
          let col = [0, 0, 0];
          let alpha = 0;
          if (tile) {
            const inside = roundedBox(x, y, 0.94, 0.42) <= 0;
            if (inside) {
              col = mix(GRAPHITE_TOP, GRAPHITE_BOTTOM, clamp((y + 1) / 2));
              alpha = 1;
            }
          }
          const d = arcDistance(x, y + 0.0, tile ? 0.47 : 0.62, 0.72);
          const half = tile ? 0.15 : 0.2;
          if (d <= half) {
            // A soft top highlight keeps the flat "C" from looking dead at large sizes.
            col = mix(CARAMEL_LIGHT, CARAMEL, clamp((y + 0.6) / 1.2));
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

// Composites the bare "C" (size s, top-left ox/oy) over a graphite gradient.
function installerArt(width, height, s, ox, oy) {
  const c = renderIcon(s, { tile: false });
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
