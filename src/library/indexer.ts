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
  putMovie,
  putSeries,
  putVideos,
} from './db';
import { useSettings } from './settings';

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

export const useIndexer = create<IndexerState & IndexerActions>((set, get) => ({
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
    if (get().phase === 'scanning' || get().phase === 'scraping') return;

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

    let discovered = 0;
    for (const config of enabled) {
      if (signal.aborted) break;
      try {
        discovered += await scanSource(config, signal, (label) =>
          set({ currentLabel: `${config.label}: ${label}`, discovered }),
        );
        set({ discovered });
      } catch (error) {
        errors.push(`${config.label}: ${(error as Error).message}`);
        set({ errors: [...errors] });
      }
    }

    await collectGarbage();

    if (signal.aborted) {
      set({ phase: 'idle', currentLabel: '' });
      return;
    }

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

    set({
      phase: errors.length > 0 ? 'error' : 'done',
      currentLabel: '',
      lastRunAt: Date.now(),
    });
  },
}));

async function scanSource(
  config: SourceConfig,
  signal: AbortSignal,
  onLabel: (label: string) => void,
): Promise<number> {
  const adapter = createAdapter(config);
  const keepIds = new Set<string>();
  let count = 0;

  for await (const batch of adapter.scan((progress) => onLabel(progress.currentPath ?? ''), signal)) {
    if (signal.aborted) break;
    const records = batch
      .filter((video) => !isJunk(video.path))
      .map((video) => toVideoRecord(video, config.id));
    records.forEach((record) => keepIds.add(record.id));
    await putVideos(records);
    count += records.length;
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

function toVideoRecord(video: DiscoveredVideo, sourceId: string): VideoRecord {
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

  if (preScraped) attachHintRecords(record, hint, sourceId);
  return record;
}

/** Creates movie/series records straight from a source that already scraped. */
function attachHintRecords(record: VideoRecord, hint: MetadataHint, sourceId: string): void {
  const now = Date.now();
  if (record.kind === 'episode') {
    const title = hint.seriesTitle ?? hint.title ?? record.guessedTitle ?? 'Unknown';
    const id = hint.seriesId ? `${sourceId}:tv:${hint.seriesId}` : `hint:tv:${slug(title)}`;
    record.seriesId = id;
    void putSeries({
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
    } satisfies SeriesRecord);
  } else {
    const title = hint.title ?? record.guessedTitle ?? 'Unknown';
    const id = `${sourceId}:movie:${slug(title)}-${hint.year ?? 'na'}`;
    record.movieId = id;
    void putMovie({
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
    } satisfies MovieRecord);
  }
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
  const touched: VideoRecord[] = [];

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
    touched.push(...group);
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
    touched.push(...group);
    done += 1;
    onProgress(done, total, sample.guessedTitle ?? sample.fileName);
  }

  const skipped = pending.filter((v) => v.scrapeState === 'skipped');
  await putVideos([...touched, ...skipped]);
}
