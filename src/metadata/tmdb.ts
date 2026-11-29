/** Minimal TMDB v3 client: search + details, with request coalescing and caching. */

import type { MovieRecord, Person, SeriesRecord, SeasonInfo } from '../types';
import { fetchWithTimeout } from '../utils/net';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RATE_LIMIT_RETRIES = 3;

export const posterUrl = (path?: string | null, size = 'w500') =>
  path ? `${IMG}/${size}${path}` : undefined;
export const backdropUrl = (path?: string | null, size = 'w1280') =>
  path ? `${IMG}/${size}${path}` : undefined;
export const stillUrl = (path?: string | null, size = 'w300') =>
  path ? `${IMG}/${size}${path}` : undefined;
export const profileUrl = (path?: string | null, size = 'w185') =>
  path ? `${IMG}/${size}${path}` : undefined;

const STORED_POSTER = `${IMG}/w500/`;

/**
 * Posters are stored at w500 for the details screen, but a library card never
 * draws one wider than ~290px. Decoding 500×750 bitmaps for every mounted card
 * is what fills a TV's GPU memory and makes the shelves stutter, so cards ask
 * TMDB for w342 instead. Other URLs (DLNA, Jellyfin, stills) pass through.
 */
export const cardPosterUrl = (url?: string): string | undefined =>
  url?.startsWith(STORED_POSTER) ? `${IMG}/w342/${url.slice(STORED_POSTER.length)}` : url;

const STORED_BACKDROP = `${IMG}/w1280/`;

/** The same for backdrops on 16:9 cards, which stay well under 780px even when focused. */
export const cardBackdropUrl = (url?: string): string | undefined =>
  url?.startsWith(STORED_BACKDROP) ? `${IMG}/w780/${url.slice(STORED_BACKDROP.length)}` : url;

export interface TmdbConfig {
  apiKey: string;
  language: string; // e.g. 'en-US', 'fr-FR'
}

let config: TmdbConfig = { apiKey: '', language: 'en-US' };

export function configureTmdb(next: Partial<TmdbConfig>): void {
  config = { ...config, ...next };
}

export const hasTmdbKey = () => config.apiKey.trim().length > 0;

const inflight = new Map<string, Promise<unknown>>();
const cache = new Map<string, { at: number; value: unknown }>();
const CACHE_TTL = 24 * 60 * 60 * 1000;

/** TMDB allows ~50 req/s; stay well under to avoid 429s during a big scan. */
let nextSlot = 0;
async function throttle(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 60;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  if (!hasTmdbKey()) throw new Error('TMDB API key is not configured');

  const url = new URL(API + path);
  url.searchParams.set('api_key', config.apiKey);
  url.searchParams.set('language', config.language);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  const key = url.toString().replace(config.apiKey, '*');

  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.value as T;

  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;

  const request = (async () => {
    for (let attempt = 0; ; attempt += 1) {
      await throttle();
      const response = await fetchWithTimeout(url.toString(), { timeoutMs: REQUEST_TIMEOUT_MS });
      if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        const waitMs = retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 2000 * (attempt + 1);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      if (!response.ok) throw new Error(`TMDB ${response.status} on ${path}`);
      const json = (await response.json()) as T;
      cache.set(key, { at: Date.now(), value: json });
      return json;
    }
  })().finally(() => inflight.delete(key));

  inflight.set(key, request);
  return request;
}

interface SearchResult {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  vote_average?: number;
  popularity?: number;
}

interface CreditsPayload {
  cast?: Array<{ name: string; character?: string; profile_path?: string | null; order?: number }>;
  crew?: Array<{ name: string; job?: string; department?: string }>;
}

interface ImagesPayload {
  logos?: Array<{ file_path: string; iso_639_1?: string | null; vote_average?: number }>;
}

function pickLogo(images?: ImagesPayload): string | undefined {
  const logos = images?.logos ?? [];
  if (logos.length === 0) return undefined;
  const lang = config.language.split('-')[0];
  const preferred =
    logos.find((l) => l.iso_639_1 === lang) ??
    logos.find((l) => l.iso_639_1 === 'en') ??
    logos[0];
  return posterUrl(preferred.file_path, 'w500');
}

function toCast(credits?: CreditsPayload): Person[] {
  return (credits?.cast ?? [])
    .slice(0, 20)
    .map((c) => ({ name: c.name, role: c.character, profileUrl: profileUrl(c.profile_path) }));
}

/** Scores a candidate so an exact title match beats a merely popular one. */
function scoreCandidate(candidate: SearchResult, query: string, year?: number): number {
  const name = (candidate.title ?? candidate.name ?? '').toLowerCase();
  const target = query.toLowerCase();
  let score = 0;
  if (name === target) score += 100;
  else if (name.startsWith(target) || target.startsWith(name)) score += 60;
  else if (name.includes(target) || target.includes(name)) score += 30;

  const date = candidate.release_date ?? candidate.first_air_date;
  if (year && date) {
    const delta = Math.abs(Number(date.slice(0, 4)) - year);
    if (delta === 0) score += 40;
    else if (delta === 1) score += 20;
    else score -= delta * 5;
  }
  score += Math.min(candidate.popularity ?? 0, 50) / 5;
  return score;
}

export async function searchMovie(title: string, year?: number): Promise<SearchResult | undefined> {
  const { results } = await get<{ results: SearchResult[] }>('/search/movie', {
    query: title,
    year,
    include_adult: 'false',
  });
  if (!results?.length && year) {
    // Retry without the year: release years in filenames are often wrong.
    const retry = await get<{ results: SearchResult[] }>('/search/movie', { query: title });
    return best(retry.results, title, year);
  }
  return best(results, title, year);
}

export async function searchSeries(title: string, year?: number): Promise<SearchResult | undefined> {
  const { results } = await get<{ results: SearchResult[] }>('/search/tv', { query: title });
  return best(results, title, year);
}

function best(results: SearchResult[] | undefined, title: string, year?: number) {
  if (!results?.length) return undefined;
  return [...results].sort((a, b) => scoreCandidate(b, title, year) - scoreCandidate(a, title, year))[0];
}

/** A search hit shaped for the "fix match" picker. */
export interface TmdbCandidate {
  tmdbId: number;
  title: string;
  originalTitle?: string;
  year?: number;
  overview?: string;
  posterUrl?: string;
}

function toCandidate(result: SearchResult): TmdbCandidate {
  const date = result.release_date ?? result.first_air_date;
  return {
    tmdbId: result.id,
    title: result.title ?? result.name ?? 'Unknown',
    originalTitle: result.original_title ?? result.original_name,
    year: date ? Number(date.slice(0, 4)) : undefined,
    overview: result.overview,
    posterUrl: posterUrl(result.poster_path, 'w185'),
  };
}

/** Ranked candidates for a manual re-match, newest search first. */
export async function searchCandidates(
  kind: 'movie' | 'tv',
  query: string,
  year?: number,
): Promise<TmdbCandidate[]> {
  const path = kind === 'movie' ? '/search/movie' : '/search/tv';
  const { results } = await get<{ results: SearchResult[] }>(path, {
    query,
    // TMDB only filters TV by first_air_date_year, and a wrong year hides the
    // very title the user is trying to correct, so the year is only a ranking
    // signal here.
    include_adult: 'false',
  });
  return (results ?? [])
    .sort((a, b) => scoreCandidate(b, query, year) - scoreCandidate(a, query, year))
    .slice(0, 12)
    .map(toCandidate);
}

interface MovieDetail extends SearchResult {
  runtime?: number;
  tagline?: string;
  genres?: Array<{ name: string }>;
  production_companies?: Array<{ name: string }>;
  belongs_to_collection?: { id: number; name: string } | null;
  credits?: CreditsPayload;
  images?: ImagesPayload;
  release_dates?: { results?: Array<{ iso_3166_1: string; release_dates: Array<{ certification: string }> }> };
}

export async function getMovie(tmdbId: number): Promise<MovieRecord> {
  const data = await get<MovieDetail>(`/movie/${tmdbId}`, {
    append_to_response: 'credits,images,release_dates',
    include_image_language: `${config.language.split('-')[0]},en,null`,
  });

  const region = config.language.split('-')[1] ?? 'US';
  const certification = data.release_dates?.results
    ?.find((r) => r.iso_3166_1 === region)
    ?.release_dates?.find((d) => d.certification)?.certification;

  const title = data.title ?? data.original_title ?? 'Unknown';
  return {
    id: `tmdb:movie:${tmdbId}`,
    tmdbId,
    title,
    sortTitle: sortableTitle(title),
    originalTitle: data.original_title,
    year: data.release_date ? Number(data.release_date.slice(0, 4)) : undefined,
    releaseDate: data.release_date,
    overview: data.overview,
    tagline: data.tagline,
    posterUrl: posterUrl(data.poster_path),
    backdropUrl: backdropUrl(data.backdrop_path),
    logoUrl: pickLogo(data.images),
    genres: (data.genres ?? []).map((g) => g.name),
    rating: data.vote_average,
    runtimeMin: data.runtime,
    cast: toCast(data.credits),
    directors: (data.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name),
    studios: (data.production_companies ?? []).map((c) => c.name).slice(0, 4),
    certification,
    collectionId: data.belongs_to_collection?.id,
    collectionName: data.belongs_to_collection?.name,
    updatedAt: Date.now(),
  };
}

interface SeriesDetail extends SearchResult {
  genres?: Array<{ name: string }>;
  networks?: Array<{ name: string }>;
  created_by?: Array<{ name: string }>;
  status?: string;
  credits?: CreditsPayload;
  images?: ImagesPayload;
  seasons?: Array<{
    season_number: number;
    name?: string;
    overview?: string;
    poster_path?: string | null;
    air_date?: string;
    episode_count?: number;
  }>;
}

export async function getSeries(tmdbId: number): Promise<SeriesRecord> {
  const data = await get<SeriesDetail>(`/tv/${tmdbId}`, {
    append_to_response: 'credits,images',
    include_image_language: `${config.language.split('-')[0]},en,null`,
  });

  const title = data.name ?? data.original_name ?? 'Unknown';
  const seasons: SeasonInfo[] = (data.seasons ?? []).map((s) => ({
    number: s.season_number,
    name: s.name,
    overview: s.overview,
    posterUrl: posterUrl(s.poster_path),
    airDate: s.air_date,
    episodeCount: s.episode_count,
  }));

  return {
    id: `tmdb:tv:${tmdbId}`,
    tmdbId,
    title,
    sortTitle: sortableTitle(title),
    originalTitle: data.original_name,
    year: data.first_air_date ? Number(data.first_air_date.slice(0, 4)) : undefined,
    overview: data.overview,
    posterUrl: posterUrl(data.poster_path),
    backdropUrl: backdropUrl(data.backdrop_path),
    logoUrl: pickLogo(data.images),
    genres: (data.genres ?? []).map((g) => g.name),
    rating: data.vote_average,
    cast: toCast(data.credits),
    creators: (data.created_by ?? []).map((c) => c.name),
    networks: (data.networks ?? []).map((n) => n.name).slice(0, 3),
    status: data.status,
    seasons,
    updatedAt: Date.now(),
  };
}

export interface TmdbEpisode {
  episode_number: number;
  season_number: number;
  name?: string;
  overview?: string;
  still_path?: string | null;
  air_date?: string;
  runtime?: number;
  vote_average?: number;
}

export async function getSeason(tmdbId: number, seasonNumber: number): Promise<TmdbEpisode[]> {
  const data = await get<{ episodes?: TmdbEpisode[] }>(`/tv/${tmdbId}/season/${seasonNumber}`);
  return data.episodes ?? [];
}

const LEADING_ARTICLE = /^(the|a|an|le|la|les|un|une|des|der|die|das|el|los|las)\s+/i;

export function sortableTitle(title: string): string {
  return title.replace(LEADING_ARTICLE, '').toLowerCase().trim();
}
