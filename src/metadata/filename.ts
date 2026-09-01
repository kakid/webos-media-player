/**
 * Filename → title/year/season/episode parser, modelled on the heuristics Nova
 * Video Player uses. Runs entirely offline; the result feeds the TMDB lookup.
 */

import type { TechFlags } from '../types';

export interface ParsedName {
  kind: 'movie' | 'episode';
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  /** Multi-episode files, e.g. S01E01E02. */
  extraEpisodes?: number[];
  partNumber?: number;
  tech: TechFlags;
}

const RESOLUTIONS: Array<[RegExp, TechFlags['resolution']]> = [
  [/\b(2160p|4k|uhd)\b/i, '2160p'],
  [/\b1080[pi]\b/i, '1080p'],
  [/\b720[pi]\b/i, '720p'],
  [/\b576[pi]\b/i, '576p'],
  [/\b480[pi]\b/i, '480p'],
];

const SOURCES = /\b(bluray|blu-ray|bdrip|brrip|bdremux|remux|dvdrip|dvd5|dvd9|web-?dl|webrip|web|hdtv|pdtv|hdrip|cam|ts|tc|r5|vodrip)\b/i;
const VIDEO_CODECS = /\b(x264|x265|h\.?264|h\.?265|hevc|avc|xvid|divx|av1|vp9|mpeg-?2)\b/i;
const AUDIO_CODECS = /\b(aac|ac-?3|e-?ac-?3|ddp?5\.1|dts-?hd(?:-?ma)?|dts-?x|dts|truehd|atmos|flac|mp3|opus|pcm|lpcm)\b/i;
const HDR = /\b(hdr10\+|hdr10plus|hdr10|hdr|dolby-?vision|dovi|\bdv\b)\b/i;

/** Tokens that carry no title information and should be stripped. */
const NOISE = new RegExp(
  [
    '\\b(2160p|1080[pi]|720[pi]|576[pi]|480[pi]|4k|uhd|sd|hd)\\b',
    '\\b(bluray|blu-ray|bdrip|brrip|bdremux|remux|dvdrip|dvd5|dvd9|web-?dl|webrip|web|hdtv|pdtv|hdrip|vodrip)\\b',
    '\\b(x264|x265|h\\.?264|h\\.?265|hevc|avc|xvid|divx|av1|vp9|mpeg-?2)\\b',
    '\\b(aac|ac-?3|e-?ac-?3|ddp?5\\.1|dts-?hd(?:-?ma)?|dts-?x|dts|truehd|atmos|flac|mp3|opus|lpcm)\\b',
    '\\b(hdr10\\+|hdr10plus|hdr10|hdr|dolby-?vision|dovi|sdr)\\b',
    '\\b(10-?bit|8-?bit|hi10p?)\\b',
    '\\b([2578]\\.[01]ch?|ch[2578])\\b',
    '\\b(proper|repack|internal|limited|festival|readnfo|rerip|dupe)\\b',
    '\\b(extended|uncut|unrated|remastered|imax|theatrical|directors?[.\\s-]?cut|final[.\\s-]?cut|special[.\\s-]?edition|criterion)\\b',
    '\\b(multi|multisubs?|vostfr|vost|subfrench|truefrench|vff|vfq|vfi|vf2?|subbed|dubbed|dual[.\\s-]?audio)\\b',
    '\\b(french|english|spanish|german|italian|japanese|korean|russian|dutch|nordic|latino)\\b',
    '\\b(complete|integrale|integral|coffret)\\b',
    '\\b(amzn|nf|dsnp|hmax|atvp|hulu|pcok|stan|itunes|ithd)\\b',
    '\\b(www\\.[\\w.-]+)\\b',
  ].join('|'),
  'gi',
);

const EPISODE_PATTERNS: RegExp[] = [
  // S01E02, S1.E2, S01 E02, s01e02e03
  /^(?<title>.*?)[\s._-]*[sS](?<season>\d{1,2})[\s._-]*[eExX](?<episode>\d{1,3})(?<extra>(?:[\s._-]*[eExX]\d{1,3})*)/,
  // 1x02, 01x02
  /^(?<title>.*?)[\s._-]+(?<season>\d{1,2})[xX](?<episode>\d{1,3})\b/,
  // Season 1 Episode 2 / Saison 1 Episode 2
  /^(?<title>.*?)[\s._-]*(?:season|saison|series|staffel)[\s._-]*(?<season>\d{1,2})[\s._-]*(?:episode|episodio|ep|folge)[\s._-]*(?<episode>\d{1,3})\b/i,
  // Episode 12 only (season inferred from folder or defaults to 1)
  /^(?<title>.*?)[\s._-]*(?:episode|episodio|ep)[\s._-]*(?<episode>\d{1,3})\b/i,
  // Trailing 3-4 digit code: 102 = S01E02, 1203 = S12E03. Only trusted when the
  // path already proves we are inside a season folder, and never for a year
  // (those are stripped first) or a resolution like 1080p (the \b blocks it).
  /^(?<title>.*?)[\s._-]+(?<season>\d{1,2})(?<episode>\d{2})\b/,
];

/** Index of the pattern above that needs corroboration from the folder name. */
const BARE_NUMBER_PATTERN = EPISODE_PATTERNS.length - 1;

const YEAR = /(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/g;
const PART = /\b(?:part|pt|cd|disc|disk)[\s._-]*(\d{1,2})\b/i;
// Scene groups attach with no space: "...x265-Ash61". "Men In Black- International" is a subtitle.
const GROUP = /-([A-Za-z0-9_]{2,20})$/;
// Collection folders often prefix an ordering number: "01.Harry Potter...".
const INDEX_PREFIX = /^\d{1,2}[.\-_)\s]\s*/;

/** Folder names that tell us nothing about the content. */
const GENERIC_FOLDERS =
  /^(video_ts|bdmv|stream|movies?|films?|series?|tv|tvshows?|shows?|media|downloads?|complete|season[\s._-]*\d+|saison[\s._-]*\d+|s\d{1,2}|disc\s*\d+|extras?|sample)$/i;

/** "The.Matrix.1999" uses dots as separators; "Alibi.com" and "U.N.C.L.E" do not. */
function dotsAreSeparators(raw: string): boolean {
  if (/\s/.test(raw)) return false;
  return (raw.match(/\./g) ?? []).length >= 2;
}

function normalise(raw: string, dotted = dotsAreSeparators(raw)): string {
  const spaced = dotted ? raw.replace(/[._]+/g, ' ') : raw.replace(/_+/g, ' ');
  return spaced
    .replace(/\s*[-–]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-–(\[]+|[\s.\-–)\]]+$/g, '')
    .trim();
}

/**
 * Release names put the title first and technical tokens after it, so cutting at
 * the first noise token also removes trailing junk like scene-group names.
 */
function cutAtFirstNoise(value: string): string {
  NOISE.lastIndex = 0;
  const match = NOISE.exec(value);
  NOISE.lastIndex = 0;
  return match && match.index > 2 ? value.slice(0, match.index) : value;
}

/** Only re-case titles that carry no casing information of their own. */
function titleCase(value: string): string {
  if (/[A-Z]/.test(value) && !/^[^a-z]+$/.test(value)) return value;
  return value.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function extractTech(name: string): TechFlags {
  const tech: TechFlags = {};
  for (const [pattern, value] of RESOLUTIONS) {
    if (pattern.test(name)) {
      tech.resolution = value;
      break;
    }
  }
  tech.source = name.match(SOURCES)?.[1]?.toUpperCase();
  tech.videoCodec = name.match(VIDEO_CODECS)?.[1]?.toUpperCase();
  tech.audioCodec = name.match(AUDIO_CODECS)?.[1]?.toUpperCase();

  const hdr = name.match(HDR)?.[1]?.toLowerCase();
  if (hdr) {
    if (hdr.startsWith('dolby') || hdr === 'dovi' || hdr === 'dv') tech.hdr = 'DV';
    else if (hdr.includes('+') || hdr.includes('plus')) tech.hdr = 'HDR10+';
    else tech.hdr = 'HDR';
  }
  tech.releaseGroup = name.match(GROUP)?.[1];

  // Drop undefined keys so records stay compact in IndexedDB.
  return Object.fromEntries(Object.entries(tech).filter(([, v]) => v !== undefined)) as TechFlags;
}

function extractYear(name: string): {
  year?: number;
  withoutYear: string;
  /** The year was wrapped in brackets, e.g. "Dune (2021)". */
  bracketed: boolean;
  /** Nothing meaningful follows the year. */
  trailing: boolean;
} {
  const matches = [...name.matchAll(YEAR)];
  if (matches.length === 0) return { withoutYear: name, bracketed: false, trailing: false };

  // Prefer the last plausible year: "2012 2009" → 2009 is usually the release.
  const now = new Date().getFullYear() + 2;
  const usable = matches.filter((m) => {
    const y = Number(m[1]);
    return y >= 1900 && y <= now;
  });
  if (usable.length === 0) return { withoutYear: name, bracketed: false, trailing: false };

  const chosen = usable[usable.length - 1];
  const year = Number(chosen[1]);
  const index = chosen.index! + chosen[0].indexOf(chosen[1]);
  // Splice the year out without inserting a space, which would otherwise make a
  // dot-separated release name look space-separated further down.
  const withoutYear = name.slice(0, index) + name.slice(index + 4);

  return {
    year,
    withoutYear,
    bracketed: name[index - 1] === '(' || name[index - 1] === '[',
    trailing: /^[\s.\-_)\]]*$/.test(name.slice(index + 4)),
  };
}

function cleanTitle(raw: string, dotted?: boolean): string {
  let value = raw.replace(NOISE, ' ');
  value = value.replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ');
  value = value.replace(GROUP, ' ');
  value = normalise(value, dotted ?? dotsAreSeparators(value));
  return value.replace(INDEX_PREFIX, '');
}

function seasonFromPath(path: string): number | undefined {
  const match = path.match(/(?:season|saison|staffel|series)[\s._-]*(\d{1,2})|[\\/\s._-]s(\d{1,2})(?:[\\/\s._-]|$)/i);
  if (!match) return undefined;
  const value = match[1] ?? match[2];
  return value ? Number(value) : undefined;
}

/**
 * Walks up the path looking for a folder name worth using as the title.
 * `Breaking Bad/Season 1/ep01.mkv` → "Breaking Bad".
 */
function titleFromFolders(path: string): string | undefined {
  const segments = path.split(/[\\/]/).slice(0, -1).reverse();
  for (const segment of segments) {
    if (!segment || GENERIC_FOLDERS.test(segment)) continue;
    const cleaned = cleanTitle(segment);
    if (cleaned.length >= 2) return cleaned;
  }
  return undefined;
}

export function parseFileName(path: string): ParsedName {
  const fileName = path.split(/[\\/]/).pop() ?? path;
  const stem = fileName.replace(/\.[A-Za-z0-9]{2,4}$/, '');
  const tech = extractTech(stem);
  // Decided once from the whole stem: a fragment like "Breaking.Bad" cannot tell.
  const dotted = dotsAreSeparators(stem);

  // Strip the release year up front: otherwise "The Matrix 1999" reads as S19E99.
  const { year: stemYear, withoutYear } = extractYear(stem);
  const folderSeason = seasonFromPath(path);

  for (let index = 0; index < EPISODE_PATTERNS.length; index += 1) {
    if (index === BARE_NUMBER_PATTERN && folderSeason === undefined) continue;

    const match = withoutYear.match(EPISODE_PATTERNS[index]);
    if (!match?.groups) continue;

    const { season, episode, extra } = match.groups;
    const episodeNumber = Number(episode);
    if (!Number.isFinite(episodeNumber)) continue;

    let title = cleanTitle(cutAtFirstNoise(match.groups.title ?? ''), dotted);
    if (title.length < 2) title = titleFromFolders(path) ?? title;
    // Noise stripping can empty a title that was only a release tag ("MULTi").
    if (title.length < 2) title = normalise(match.groups.title ?? '', dotted);

    const extraEpisodes = extra
      ? [...extra.matchAll(/[eExX](\d{1,3})/g)].map((m) => Number(m[1]))
      : undefined;

    return {
      kind: 'episode',
      title: titleCase(title),
      year: stemYear,
      season: season !== undefined ? Number(season) : (folderSeason ?? 1),
      episode: episodeNumber,
      extraEpisodes: extraEpisodes?.length ? extraEpisodes : undefined,
      tech,
    };
  }

  // No episode markers → treat as a movie.
  const headlineText = cutAtFirstNoise(stem);
  const hasNoise = headlineText !== stem;
  const headline = extractYear(headlineText);

  // In a cleanly named library a trailing year belongs to the title
  // ("1917", "Wonder Woman 1984") rather than marking the release.
  const yearBelongsToTitle =
    headline.year !== undefined && headline.trailing && !headline.bracketed && !hasNoise;

  let title = cleanTitle(yearBelongsToTitle ? headlineText : headline.withoutYear, dotted);
  if (title.length < 2 || (!yearBelongsToTitle && /^\d+$/.test(title))) {
    title = titleFromFolders(path) ?? title;
  }
  if (title.length < 2) title = normalise(headlineText, dotted) || normalise(stem, dotted);
  const part = stem.match(PART)?.[1];

  return {
    kind: 'movie',
    title: titleCase(normalise(title, dotted)),
    year: yearBelongsToTitle ? undefined : (headline.year ?? stemYear),
    partNumber: part ? Number(part) : undefined,
    tech,
  };
}

const VIDEO_EXTENSIONS = new Set([
  'mkv', 'mp4', 'm4v', 'avi', 'mov', 'wmv', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg',
  'vob', 'iso', 'webm', 'flv', 'ogv', 'divx', 'rmvb', '3gp', 'asf',
]);

export function isVideoFile(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

/** Skips samples, trailers and other junk so they never reach the library. */
export function isJunk(path: string): boolean {
  return /\b(sample|trailer|extras?|featurette|behind[\s._-]the[\s._-]scenes|deleted[\s._-]scenes|bonus)\b/i.test(
    path,
  );
}
