/**
 * Library indexer: walks every enabled source, turns raw files into records,
 * and enriches them with TMDB metadata.
 */

import { create } from 'zustand';
import type { MovieRecord, SeriesRecord, VideoRecord } from '../types';
import type { DiscoveredVideo, MetadataHint, SourceConfig } from '../sources/types';
import { createAdapter } from '../sources/registry';
import { parseFileName, isJunk } from '../metadata/filename';
import {
  getMovie,
  getSeason,
  getSeries,
  hasTmdbKey,
  searchMovie,
  searchSeries,
  sortableTitle,
  stillUrl,
} from '../metadata/tmdb';
import {
  allVideos,
  collectGarbage,
  pruneSource,
  putHintRecords,
  putMovie,
  putSeries,
  putVideosUnlessLocked,
  upsertScannedVideos,
} from './db';
import { useSettings } from './settings';
import { useLibrary } from './store';

/** How often the UI catches up with a running scan; each reload re-renders the screens. */
const RELOAD_INTERVAL_MS = 2500;

let reloadTimer: ReturnType<typeof setTimeout> | undefined;
let lastReloadAt = 0;

function reloadLibrary(): Promise<void> {
  clearTimeout(reloadTimer);
  reloadTimer = undefined;
  lastReloadAt = Date.now();
  return useLibrary
    .getState()
    .reload()
    .catch((error: unknown) => console.warn('Library reload failed', error));
}

/** Lets new posters show up while a scan runs, without reloading on every batch. */
function scheduleReload(): void {
  if (reloadTimer !== undefined) return;
  const wait = Math.max(0, lastReloadAt + RELOAD_INTERVAL_MS - Date.now());
  reloadTimer = setTimeout(() => void reloadLibrary(), wait);
}

export type IndexPhase = 'idle' | 'scanning' | 'scraping' | 'done' | 'error';

interface IndexerState {
  phase: IndexPhase;
  discovered: number;
  scraped: number;
  scrapeTotal: number;
  currentLabel: string;
  errors: string[];
  lastRunAt?: number;
}

interface IndexerActions {
  run: (options?: { rescrape?: boolean }) => Promise<void>;
  cancel: () => void;
}

let controller: AbortController | undefined;
/** The run in flight; a cancelled run keeps it until it has actually unwound. */
let running: Promise<void> | undefined;

export const useIndexer = create<IndexerState & IndexerActions>((set) => ({
  phase: 'idle',
  discovered: 0,
  scraped: 0,
  scrapeTotal: 0,
  currentLabel: '',
  errors: [],

  cancel() {
    controller?.abort();
    set({ phase: 'idle', currentLabel: '' });
  },

  async run(options) {
    if (running) {
      if (!controller?.signal.aborted) return running;
      // Scan pressed again right after Cancel: let the old run unwind first.
      await running;
      if (running) return running;
    }
    const current = runIndexer(set, options);
    running = current;
    try {
      await current;
    } finally {
      if (running === current) running = undefined;
    }
  },
}));

type SetIndexer = (patch: Partial<IndexerState>) => void;

async function runIndexer(set: SetIndexer, options?: { rescrape?: boolean }): Promise<void> {
  controller = new AbortController();
  const { signal } = controller;
  const errors: string[] = [];
  set({ phase: 'scanning', discovered: 0, scraped: 0, scrapeTotal: 0, errors, currentLabel: '' });

  const settings = useSettings.getState();
  const enabled = settings.sources.filter((s) => s.enabled);

  if (enabled.length === 0) {
    set({ phase: 'done', currentLabel: 'No sources configured', lastRunAt: Date.now() });
    return;
  }

  try {
    let discovered = 0;
    for (const config of enabled) {
      if (signal.aborted) break;
      try {
        discovered += await scanSource(config, signal, (label) =>
          set({ currentLabel: `${config.label}: ${label}`, discovered }),
        );
        set({ discovered });
      } catch (error) {
        if (signal.aborted) break;
        errors.push(`${config.label}: ${(error as Error).message}`);
        set({ errors: [...errors] });
      }
    }

    if (signal.aborted) {
      set({ phase: 'idle', currentLabel: '' });
      return;
    }

    await collectGarbage();

    if (settings.scrapeEnabled && hasTmdbKey()) {
      set({ phase: 'scraping', currentLabel: 'Fetching metadata…' });
      try {
        await scrapeLibrary(signal, options?.rescrape ?? false, (done, total, label) =>
          set({ scraped: done, scrapeTotal: total, currentLabel: label }),
        );
      } catch (error) {
        errors.push(`Scraper: ${(error as Error).message}`);
        set({ errors: [...errors] });
      }
    }

    if (signal.aborted) {
      set({ phase: 'idle', currentLabel: '' });
      return;
    }

    set({
      phase: errors.length > 0 ? 'error' : 'done',
      currentLabel: '',
      lastRunAt: Date.now(),
    });
  } finally {
    await reloadLibrary();
  }
}

/** A scanned file plus the movie/series record its source already described. */
interface ScannedVideo {
  record: VideoRecord;
  movie?: MovieRecord;
  series?: SeriesRecord;
}

async function scanSource(
  config: SourceConfig,
  signal: AbortSignal,
  onLabel: (label: string) => void,
): Promise<number> {
  const adapter = createAdapter(config);
  const keepIds = new Set<string>();
  let count = 0;
  // Removing a source mid-scan purges its files; writing more would bring them back.
  const removed = () => !useSettings.getState().sources.some((source) => source.id === config.id);

  for await (const batch of adapter.scan((progress) => onLabel(progress.currentPath ?? ''), signal)) {
    if (signal.aborted || removed()) return count;
    const scanned = batch.filter((video) => !isJunk(video.path)).map((video) => toScanned(video, config.id));
    scanned.forEach(({ record }) => keepIds.add(record.id));

    const merged = await upsertScannedVideos(scanned.map(({ record }) => record));

    // Only metadata a stored file still points at is worth writing: a locked
    // file keeps its hand-picked match instead of the source's.
    const movies = new Map<string, MovieRecord>();
    const series = new Map<string, SeriesRecord>();
    merged.forEach((record, index) => {
      const { movie, series: show } = scanned[index];
      if (movie && record.movieId === movie.id) movies.set(movie.id, movie);
      if (show && record.seriesId === show.id) series.set(show.id, show);
    });
    await putHintRecords([...movies.values()], [...series.values()]);

    count += scanned.length;
    scheduleReload();
  }

  if (!signal.aborted && keepIds.size > 0) await pruneSource(config.id, keepIds);
  return count;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function toScanned(video: DiscoveredVideo, sourceId: string): ScannedVideo {
  const parsed = parseFileName(video.path || video.name);
  const hint = video.hint ?? {};
  const kind = hint.kind ?? parsed.kind;
  const isEpisode = kind === 'episode';

  // A source that already ships artwork does not need scraping.
  const preScraped = Boolean(hint.posterUrl);

  const record: VideoRecord = {
    id: `${sourceId}:${video.sourceItemId}`,
    sourceId,
    sourceItemId: video.sourceItemId,
    url: video.url,
    fileName: video.name,
    path: video.path,
    sizeBytes: video.sizeBytes,
    durationMs: video.durationMs ?? (hint.runtimeMin ? hint.runtimeMin * 60_000 : undefined),
    addedAt: Date.now(),
    kind,
    scrapeState: preScraped ? 'ok' : 'pending',
    tech: parsed.tech,
    guessedTitle: hint.title ?? hint.seriesTitle ?? parsed.title,
    guessedYear: hint.year ?? parsed.year,
  };

  if (isEpisode) {
    record.seasonNumber = hint.seasonNumber ?? parsed.season ?? 1;
    record.episodeNumber = hint.episodeNumber ?? parsed.episode;
    record.episodeTitle = hint.episodeTitle;
    record.episodeOverview = hint.overview;
    record.episodeStillUrl = hint.stillUrl;
  }

  return preScraped ? { record, ...hintRecords(record, hint, sourceId) } : { record };
}

/** Builds movie/series records straight from a source that already scraped, and links the file to them. */
function hintRecords(
  record: VideoRecord,
  hint: MetadataHint,
  sourceId: string,
): { movie?: MovieRecord; series?: SeriesRecord } {
  const now = Date.now();
  if (record.kind === 'episode') {
    const title = hint.seriesTitle ?? hint.title ?? record.guessedTitle ?? 'Unknown';
    const id = hint.seriesId ? `${sourceId}:tv:${hint.seriesId}` : `hint:tv:${slug(title)}`;
    record.seriesId = id;
    return {
      series: {
        id,
        title,
        sortTitle: sortableTitle(title),
        year: hint.year,
        overview: undefined,
        posterUrl: hint.posterUrl,
        backdropUrl: hint.backdropUrl,
        genres: hint.genres ?? [],
        rating: hint.rating,
        cast: [],
        creators: [],
        networks: [],
        seasons: [],
        updatedAt: now,
      },
    };
  }
  const title = hint.title ?? record.guessedTitle ?? 'Unknown';
  const id = `${sourceId}:movie:${slug(title)}-${hint.year ?? 'na'}`;
  record.movieId = id;
  return {
    movie: {
      id,
      title,
      sortTitle: sortableTitle(title),
      year: hint.year,
      overview: hint.overview,
      posterUrl: hint.posterUrl,
      backdropUrl: hint.backdropUrl,
      genres: hint.genres ?? [],
      rating: hint.rating,
      runtimeMin: hint.runtimeMin,
      cast: [],
      directors: [],
      studios: [],
      updatedAt: now,
    },
  };
}

/**
 * Resolves pending videos against TMDB. Lookups are grouped by title so a
 * 12-episode season costs one series search, not twelve.
 */
async function scrapeLibrary(
  signal: AbortSignal,
  rescrape: boolean,
  onProgress: (done: number, total: number, label: string) => void,
): Promise<void> {
  const videos = await allVideos();
  // A hand-picked match outranks anything the scraper would guess.
  const pending = videos.filter((v) => !v.locked && (rescrape || v.scrapeState === 'pending'));
  if (pending.length === 0) return;

  const movieGroups = new Map<string, VideoRecord[]>();
  const seriesGroups = new Map<string, VideoRecord[]>();

  for (const video of pending) {
    const title = video.guessedTitle?.trim();
    if (!title) {
      video.scrapeState = 'skipped';
      continue;
    }
    if (video.kind === 'episode') {
      const key = slug(title);
      seriesGroups.set(key, [...(seriesGroups.get(key) ?? []), video]);
    } else {
      const key = `${slug(title)}|${video.guessedYear ?? ''}`;
      movieGroups.set(key, [...(movieGroups.get(key) ?? []), video]);
    }
  }

  const total = movieGroups.size + seriesGroups.size;
  let done = 0;

  const skipped = pending.filter((v) => v.scrapeState === 'skipped');
  if (skipped.length > 0) await putVideosUnlessLocked(skipped);

  for (const group of movieGroups.values()) {
    if (signal.aborted) break;
    const sample = group[0];
    onProgress(done, total, sample.guessedTitle ?? sample.fileName);
    try {
      const hit = await searchMovie(sample.guessedTitle!, sample.guessedYear);
      if (hit) {
        const movie = await getMovie(hit.id);
        await putMovie(movie);
        for (const video of group) {
          video.movieId = movie.id;
          video.scrapeState = 'ok';
          video.durationMs ??= movie.runtimeMin ? movie.runtimeMin * 60_000 : undefined;
        }
      } else {
        group.forEach((video) => (video.scrapeState = 'failed'));
      }
    } catch {
      group.forEach((video) => (video.scrapeState = 'failed'));
    }
    await saveScraped(group);
    done += 1;
    onProgress(done, total, sample.guessedTitle ?? sample.fileName);
  }

  for (const group of seriesGroups.values()) {
    if (signal.aborted) break;
    const sample = group[0];
    onProgress(done, total, sample.guessedTitle ?? sample.fileName);
    try {
      const hit = await searchSeries(sample.guessedTitle!, sample.guessedYear);
      if (hit) {
        const series = await getSeries(hit.id);
        await putSeries(series);

        const seasonNumbers = [...new Set(group.map((v) => v.seasonNumber ?? 1))];
        const episodesBySeason = new Map<number, Awaited<ReturnType<typeof getSeason>>>();
        for (const seasonNumber of seasonNumbers) {
          if (signal.aborted) break;
          try {
            episodesBySeason.set(seasonNumber, await getSeason(series.tmdbId!, seasonNumber));
          } catch {
            episodesBySeason.set(seasonNumber, []);
          }
        }

        for (const video of group) {
          video.seriesId = series.id;
          video.scrapeState = 'ok';
          const episode = episodesBySeason
            .get(video.seasonNumber ?? 1)
            ?.find((e) => e.episode_number === video.episodeNumber);
          if (episode) {
            video.episodeTitle = episode.name;
            video.episodeOverview = episode.overview;
            video.episodeStillUrl = stillUrl(episode.still_path);
            video.airDate = episode.air_date;
            video.durationMs ??= episode.runtime ? episode.runtime * 60_000 : undefined;
          }
        }
      } else {
        group.forEach((video) => (video.scrapeState = 'failed'));
      }
    } catch {
      group.forEach((video) => (video.scrapeState = 'failed'));
    }
    await saveScraped(group);
    done += 1;
    onProgress(done, total, sample.guessedTitle ?? sample.fileName);
  }
}

/** Saves one title's worth of results straight away, so its poster shows up mid-scrape. */
async function saveScraped(group: VideoRecord[]): Promise<void> {
  await putVideosUnlessLocked(group);
  scheduleReload();
}
