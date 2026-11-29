/**
 * Draws a poster as an SVG data URI. The demo library has no studio key art to
 * show, and video frames are 16:9, so each title gets a typographic poster
 * instead. Fonts are system ones: an SVG inside <img> cannot load web fonts.
 */

import type { PosterMotif, PosterStyle } from './catalog';

const WIDTH = 500;
const HEIGHT = 750;
const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
/** Rough advance of a bold uppercase glyph, as a fraction of the font size. */
const GLYPH_WIDTH = 0.64;
const TEXT_WIDTH = 420;
const MAX_LINE_CHARS = 10;

const XML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => XML_ENTITIES[c]);

/** Same title, same stars: posters must not change between seeds. */
function random(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507);
    state = Math.imul(state ^ (state >>> 13), 3266489909);
    return ((state ^= state >>> 16) >>> 0) / 4294967296;
  };
}

function wrap(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.toUpperCase().split(/\s+/)) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + word.length <= MAX_LINE_CHARS) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  return lines;
}

function motif(kind: PosterMotif, accent: string, bottom: string, rnd: () => number): string {
  switch (kind) {
    case 'sun':
      return (
        `<circle cx="250" cy="290" r="230" fill="url(#glow)"/>` +
        `<circle cx="250" cy="290" r="120" fill="${accent}"/>` +
        `<path d="M0 430 Q125 350 250 410 T500 390 V750 H0Z" fill="${bottom}" opacity=".55"/>` +
        `<path d="M0 480 Q150 410 300 470 T500 450 V750 H0Z" fill="${bottom}"/>`
      );
    case 'peaks':
      return (
        `<circle cx="370" cy="160" r="150" fill="url(#glow)"/>` +
        `<circle cx="370" cy="160" r="46" fill="${accent}"/>` +
        `<polygon points="0,470 110,300 190,390 290,210 400,350 500,270 500,750 0,750" fill="${accent}" opacity=".22"/>` +
        `<polygon points="0,540 140,380 230,450 330,330 500,480 500,750 0,750" fill="${bottom}"/>`
      );
    case 'rings': {
      let rings = `<circle cx="250" cy="300" r="260" fill="url(#glow)"/>`;
      for (let r = 40, i = 0; r <= 250; r += 42, i++) {
        rings += `<circle cx="250" cy="300" r="${r}" fill="none" stroke="${accent}" stroke-width="${i % 2 ? 4 : 14}" opacity="${(0.9 - i * 0.12).toFixed(2)}"/>`;
      }
      return rings;
    }
    case 'waves': {
      let waves = `<circle cx="250" cy="250" r="260" fill="url(#glow)"/>`;
      for (let i = 0; i < 7; i++) {
        const y = 250 + i * 42;
        const amp = 26 + i * 3;
        waves +=
          `<path d="M-20 ${y} Q 60 ${y - amp} 140 ${y} T 300 ${y} T 460 ${y} T 620 ${y}" fill="none" ` +
          `stroke="${accent}" stroke-width="${10 - i}" stroke-linecap="round" opacity="${(1 - i * 0.12).toFixed(2)}"/>`;
      }
      return waves;
    }
    case 'orbit': {
      let stars = '';
      for (let i = 0; i < 40; i++) {
        const r = (rnd() * 1.6 + 0.6).toFixed(1);
        stars += `<circle cx="${Math.round(rnd() * WIDTH)}" cy="${Math.round(rnd() * 520)}" r="${r}" fill="#fff" opacity="${(rnd() * 0.6 + 0.3).toFixed(2)}"/>`;
      }
      return (
        stars +
        `<circle cx="250" cy="300" r="250" fill="url(#glow)"/>` +
        `<circle cx="250" cy="300" r="125" fill="url(#planet)"/>` +
        `<ellipse cx="250" cy="300" rx="225" ry="48" fill="none" stroke="${accent}" stroke-width="6" transform="rotate(-16 250 300)" opacity=".85"/>`
      );
    }
    case 'stripes': {
      let bands = '';
      for (let x = -400; x < 900; x += 90) {
        bands += `<rect x="${x}" y="-200" width="38" height="1200" fill="${accent}" opacity=".16"/>`;
      }
      return (
        `<g transform="rotate(-28 250 375)">${bands}</g>` +
        `<circle cx="250" cy="300" r="250" fill="url(#glow)"/>` +
        `<circle cx="250" cy="300" r="140" fill="none" stroke="${accent}" stroke-width="10"/>` +
        `<circle cx="250" cy="300" r="70" fill="${accent}" opacity=".9"/>`
      );
    }
    case 'grid': {
      let lines = '';
      for (let x = -1000; x <= 1500; x += 125) {
        lines += `<line x1="250" y1="420" x2="${x}" y2="750" stroke="${accent}" stroke-width="2" opacity=".55"/>`;
      }
      for (let i = 1; i < 9; i++) {
        const y = 420 + Math.pow(i / 8, 2) * 330;
        lines += `<line x1="0" y1="${y.toFixed(1)}" x2="${WIDTH}" y2="${y.toFixed(1)}" stroke="${accent}" stroke-width="2" opacity=".55"/>`;
      }
      return (
        `<circle cx="250" cy="420" r="260" fill="url(#glow)"/>` +
        `<path d="M110 420 A140 140 0 0 1 390 420Z" fill="${accent}"/>` +
        `<rect x="0" y="420" width="${WIDTH}" height="330" fill="${bottom}"/>` +
        lines
      );
    }
  }
}

export function posterDataUri(options: { title: string; year: number; kicker: string; style: PosterStyle }): string {
  const { title, year, kicker, style } = options;
  const [top, bottom, accent] = style.palette;
  const [main, sub] = title.split(/:\s+/);

  const lines = wrap(main);
  const longest = Math.max(...lines.map((line) => line.length));
  const size = Math.min(92, Math.floor(TEXT_WIDTH / (longest * GLYPH_WIDTH)));
  const lastBaseline = sub ? 628 : 660;
  const titleText = lines
    .map((line, index) => {
      const y = lastBaseline - (lines.length - 1 - index) * size * 0.98;
      return `<text x="250" y="${y.toFixed(1)}" font-size="${size}">${escapeXml(line)}</text>`;
    })
    .join('');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">` +
    `<defs>` +
    `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
    `<radialGradient id="glow"><stop offset="0" stop-color="${accent}" stop-opacity=".55"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="planet" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
    `<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".78"/></linearGradient>` +
    `</defs>` +
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)"/>` +
    motif(style.motif, accent, bottom, random(title)) +
    `<rect y="400" width="${WIDTH}" height="350" fill="url(#scrim)"/>` +
    `<g font-family="${FONT}" fill="#fff" text-anchor="middle">` +
    `<g font-weight="800">${titleText}</g>` +
    (sub ? `<text x="250" y="672" font-size="26" font-weight="600" letter-spacing="3">${escapeXml(sub.toUpperCase())}</text>` : '') +
    // Bottom line: library cards draw their quality badge over the top corner.
    `<text x="250" y="714" font-size="16" letter-spacing="5" opacity=".8">${escapeXml(`${kicker} · ${year}`.toUpperCase())}</text>` +
    `</g></svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
