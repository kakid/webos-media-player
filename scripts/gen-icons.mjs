// Generates the webOS launcher icons (public/icon.png 80x80, public/largeIcon.png 130x130)
// as plain RGBA PNGs so the repo carries no binary blobs.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// App mark: a fanned stack of poster cards on a dark tile, with the "Deck" name underneath; the front card carries a play glyph.
// Geometry is in unit space (the tile spans 0..1) and sampled 4x4 per pixel so edges stay clean at 80px.
const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const over = (dst, src, alpha) => mix(dst, src, clamp(alpha));

/** Signed distance to a rounded rectangle: negative inside, positive outside. */
function roundRectDistance(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return outside + Math.min(Math.max(dx, dy), 0) - radius;
}

/** Signed distance to triangle abc. */
function triangleDistance(px, py, a, b, c) {
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
  const edges = [
    [a, [b[0] - a[0], b[1] - a[1]]],
    [b, [c[0] - b[0], c[1] - b[1]]],
    [c, [a[0] - c[0], a[1] - c[1]]],
  ];
  const [, e0] = edges[0];
  const [, e2] = edges[2];
  const orient = Math.sign(e0[0] * e2[1] - e0[1] * e2[0]);
  let dist = Infinity;
  let side = Infinity;
  for (const [p, e] of edges) {
    const v = [px - p[0], py - p[1]];
    const t = clamp(dot(v, e) / dot(e, e));
    const q = [v[0] - e[0] * t, v[1] - e[1] * t];
    dist = Math.min(dist, dot(q, q));
    side = Math.min(side, orient * (v[0] * e[1] - v[1] * e[0]));
  }
  return -Math.sqrt(dist) * Math.sign(side);
}

/** Rounded play triangle of height h, optically centred on cx,cy. */
function playDistance(x, y, cx, cy, h, radius) {
  const w = h * 0.9;
  const left = cx - w * 0.42;
  const inset = radius * 1.6;
  return (
    triangleDistance(
      x,
      y,
      [left + inset, cy - h / 2 + inset * 1.1],
      [left + w - inset * 1.2, cy],
      [left + inset, cy + h / 2 - inset * 1.1],
    ) - radius
  );
}

/** Rotates the sample point about (cx, cy) so the shape appears rotated by `deg`. */
function rotate(x, y, cx, cy, deg) {
  const a = (-deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const ex = bx - ax;
  const ey = by - ay;
  const t = clamp(((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey));
  return Math.hypot(px - ax - ex * t, py - ay - ey * t);
}

/** Distance to a circular arc swept clockwise (y down) from angle a0 to a1, in degrees. */
function arcDistance(px, py, cx, cy, r, a0, a1) {
  const deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI;
  const rel = (((deg - a0) % 360) + 360) % 360;
  if (rel <= a1 - a0) return Math.abs(Math.hypot(px - cx, py - cy) - r);
  const end = (a) => Math.hypot(px - cx - r * Math.cos((a * Math.PI) / 180), py - cy - r * Math.sin((a * Math.PI) / 180));
  return Math.min(end(a0), end(a1));
}

// "Deck" wordmark, drawn as round-capped strokes so the generator needs no font.
const WORD = { baseline: 0.865, capHeight: 0.122, xHeight: 0.092, halfStroke: 0.0125, gap: 0.011 };
const WORDMARK = (() => {
  const { baseline: base, capHeight, xHeight, halfStroke: hw, gap } = WORD;
  const top = base - capHeight + hw;
  const bottom = base - hw;
  const bowl = (bottom - top) / 2;
  const ring = (xHeight - 2 * hw) / 2;
  const xMid = base - xHeight / 2;
  const glyphs = [
    // D: stem, short flats, half-round bowl.
    [hw * 2 + 0.012 + bowl, (x) => [
      ['seg', x + hw, top, x + hw, bottom],
      ['seg', x + hw, top, x + hw + 0.012, top],
      ['seg', x + hw, bottom, x + hw + 0.012, bottom],
      ['arc', x + hw + 0.012, top + bowl, bowl, -90, 90],
    ]],
    // e: ring open at the lower right, with a crossbar.
    [hw * 2 + ring * 2, (x) => [
      ['arc', x + hw + ring, xMid, ring, 50, 360],
      ['seg', x + hw, xMid, x + hw + ring * 2, xMid],
    ]],
    // c: ring open on the right; its open side needs less room.
    [hw * 2 + ring * 2 - 0.007, (x) => [['arc', x + hw + ring, xMid, ring, 50, 310]]],
    // k: stem, arm and leg.
    [hw * 2 + 0.054, (x) => [
      ['seg', x + hw, top, x + hw, bottom],
      ['seg', x + hw + 0.004, base - xHeight * 0.42, x + hw + 0.052, base - xHeight + hw],
      ['seg', x + hw + 0.02, base - xHeight * 0.5, x + hw + 0.054, bottom],
    ]],
  ];
  const width = glyphs.reduce((sum, [w]) => sum + w, 0) + gap * (glyphs.length - 1);
  let x = 0.5 - width / 2;
  const strokes = [];
  for (const [w, build] of glyphs) {
    strokes.push(...build(x));
    x += w + gap;
  }
  return strokes;
})();

function wordmarkDistance(x, y) {
  let d = Infinity;
  for (const [kind, ...p] of WORDMARK) {
    d = Math.min(d, kind === 'seg' ? segmentDistance(x, y, ...p) : arcDistance(x, y, ...p));
  }
  return d - WORD.halfStroke;
}

const TILE_RADIUS = 0.225;
// The card stack is drawn in its own 0..1 space, then scaled down and lifted to leave room for the name.
const STACK = { scale: 0.7, centerY: 0.36 };
const CARD = { halfW: 0.22, halfH: 0.31, radius: 0.058, pivotY: 0.914 };
// Back to front: [tilt in degrees, x offset, top colour, bottom colour, has play glyph].
const CARDS = [
  [-14, -0.023, hex('#7B5CFF'), hex('#3B2A8F'), false],
  [14, 0.023, hex('#FF5C8A'), hex('#8F2A55'), false],
  [0, 0, hex('#4AA3FF'), hex('#2F4BD6'), true],
];

function shade(x, y) {
  let c = mix(hex('#1B2133'), hex('#090B12'), clamp(y * 0.9 + x * 0.1));
  c = over(c, hex('#3A5BFF'), Math.exp(-((x - 0.5) ** 2 + (y - 0.62) ** 2) / 0.42 ** 2) * 0.35);

  // Faint top-lit rim so the dark tile still reads against the dark launcher.
  const edge = roundRectDistance(x, y, 0.5, 0.5, 0.5, 0.5, TILE_RADIUS);
  if (edge > -0.012) c = over(c, [255, 255, 255], 0.16 * clamp(1.1 - y));

  const sx = 0.5 + (x - 0.5) / STACK.scale;
  const sy = 0.5 + (y - STACK.centerY) / STACK.scale;
  for (const [deg, dx, top, bottom, play] of CARDS) {
    const cx = 0.5 + dx;
    const [rx, ry] = rotate(sx, sy, cx, CARD.pivotY, deg);
    const d = roundRectDistance(rx, ry, cx, 0.5, CARD.halfW, CARD.halfH, CARD.radius);
    c = over(c, [0, 0, 0], 0.45 * Math.exp(-Math.max(d + 0.01, 0) / 0.035));
    if (d > 0) continue;
    const t = clamp((ry - (0.5 - CARD.halfH)) / (CARD.halfH * 2));
    c = over(mix(top, bottom, t), [255, 255, 255], 0.18 - t * 0.27);
    if (play && playDistance(rx, ry, cx, 0.5, 0.23, 0.021) <= 0) c = [255, 255, 255];
  }
  if (wordmarkDistance(x, y) <= 0) c = [255, 255, 255];
  return c;
}

function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const samples = 4;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          if (roundRectDistance(u, v, 0.5, 0.5, 0.5, 0.5, TILE_RADIUS) > 0) continue;
          const [cr, cg, cb] = shade(u, v);
          r += cr;
          g += cg;
          b += cb;
          a += 1;
        }
      }

      if (!a) continue;
      const i = (y * size + x) * 4;
      px[i] = Math.round(r / a);
      px[i + 1] = Math.round(g / a);
      px[i + 2] = Math.round(b / a);
      px[i + 3] = Math.round((a / (samples * samples)) * 255);
    }
  }
  return encodePng(size, size, px);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'icon.png'), drawIcon(80));
writeFileSync(join(OUT_DIR, 'largeIcon.png'), drawIcon(130));
console.log('Wrote public/icon.png (80x80) and public/largeIcon.png (130x130)');
