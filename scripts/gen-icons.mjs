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

// App mark: a "vitrine" (display case) framing a play glyph, on a blue-indigo tile.
// Shapes are sampled 4x4 per pixel so the curves stay clean at 80px.
const STOPS = [
  [0.0, [74, 163, 255]], // #4AA3FF
  [0.46, [10, 132, 255]], // #0A84FF
  [1.0, [94, 92, 230]], // #5E5CE6
];

function gradient(t) {
  let i = 1;
  while (i < STOPS.length - 1 && t > STOPS[i][0]) i++;
  const [t0, c0] = STOPS[i - 1];
  const [t1, c1] = STOPS[i];
  const k = Math.min(Math.max((t - t0) / (t1 - t0), 0), 1);
  return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
}

/** Signed distance to a rounded rectangle: negative inside, positive outside. */
function roundRectDistance(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - (halfW - radius);
  const dy = Math.abs(y - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return outside + Math.min(Math.max(dx, dy), 0) - radius;
}

function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4);
  const samples = 4;
  const step = 1 / samples;

  const half = size / 2;
  const tileRadius = size * 0.225;

  const frameInset = size * 0.205;
  const frameHalf = half - frameInset;
  const frameRadius = size * 0.125;
  const strokeHalf = size * 0.024;

  // Play triangle, optically centred (a triangle's visual centre sits left of its bbox centre).
  const triHeight = size * 0.27;
  const triWidth = triHeight * 0.88;
  const triLeft = half - triWidth * 0.42;

  const inTriangle = (x, y) => {
    const lx = x - triLeft;
    if (lx < 0 || lx > triWidth) return false;
    return Math.abs(y - half) <= (triHeight / 2) * (1 - lx / triWidth);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px0 = x + (sx + 0.5) * step;
          const py0 = y + (sy + 0.5) * step;
          if (roundRectDistance(px0, py0, half, half, half, half, tileRadius) > 0) continue;

          let [cr, cg, cb] = gradient((px0 / size) * 0.45 + (py0 / size) * 0.55);
          // Light falls from the top-left, as on the in-app logo.
          const lift = Math.max(0, 1 - (px0 + py0) / (size * 1.2)) * 26;
          cr = Math.min(255, cr + lift);
          cg = Math.min(255, cg + lift);
          cb = Math.min(255, cb + lift);

          const onFrame = Math.abs(roundRectDistance(px0, py0, half, half, frameHalf, frameHalf, frameRadius)) <= strokeHalf;
          if (onFrame || inTriangle(px0, py0)) {
            cr = 255;
            cg = 255;
            cb = 255;
          }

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
