/** IndexedDB schema and typed accessors for the library. */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MovieRecord, ProgressRecord, SeriesRecord, VideoRecord } from '../types';
import { mergeVideoRecord } from './merge';

interface LibrarySchema extends DBSchema {
  videos: {
    key: string;
    value: VideoRecord;
    indexes: {
      bySource: string;
      byMovie: string;
      bySeries: string;
      byKind: string;
      byAdded: number;
    };
  };
  movies: {
    key: string;
    value: MovieRecord;
    indexes: { bySortTitle: string; byYear: number };
  };
  series: {
    key: string;
    value: SeriesRecord;
    indexes: { bySortTitle: string };
  };
  progress: {
    key: string;
    value: ProgressRecord;
    indexes: { byUpdated: number };
  };
}

let dbPromise: Promise<IDBPDatabase<LibrarySchema>> | undefined;

export function db(): Promise<IDBPDatabase<LibrarySchema>> {
  dbPromise ??= openDB<LibrarySchema>('novaos-library', 1, {
    upgrade(database) {
      const videos = database.createObjectStore('videos', { keyPath: 'id' });
      videos.createIndex('bySource', 'sourceId');
      videos.createIndex('byMovie', 'movieId');
      videos.createIndex('bySeries', 'seriesId');
      videos.createIndex('byKind', 'kind');
      videos.createIndex('byAdded', 'addedAt');

      const movies = database.createObjectStore('movies', { keyPath: 'id' });
      movies.createIndex('bySortTitle', 'sortTitle');
      movies.createIndex('byYear', 'year');

      const series = database.createObjectStore('series', { keyPath: 'id' });
      series.createIndex('bySortTitle', 'sortTitle');

      const progress = database.createObjectStore('progress', { keyPath: 'videoId' });
      progress.createIndex('byUpdated', 'updatedAt');
    },
  });
  return dbPromise;
}

export async function putVideos(records: VideoRecord[]): Promise<void> {
  const database = await db();
  const tx = database.transaction('videos', 'readwrite');
  await Promise.all(records.map((record) => tx.store.put(record)));
  await tx.done;
}

/**
 * Stores scraper results over the records they were read from, skipping files
 * the user re-matched, or whose source was removed, while the scraper ran.
 */
export async function putVideosUnlessLocked(records: VideoRecord[]): Promise<void> {
  const database = await db();
  const tx = database.transaction('videos', 'readwrite');
  await Promise.all(
    records.map(async (record) => {
      const stored = await tx.store.get(record.id);
      if (stored && !stored.locked) await tx.store.put(record);
    }),
  );
  await tx.done;
}

/** Stores freshly scanned records, merged with what is already known about them. */
export async function upsertScannedVideos(records: VideoRecord[]): Promise<VideoRecord[]> {
  const database = await db();
  const tx = database.transaction('videos', 'readwrite');
  const merged = await Promise.all(
    records.map(async (fresh) => {
      const record = mergeVideoRecord(await tx.store.get(fresh.id), fresh);
      await tx.store.put(record);
      return record;
    }),
  );
  await tx.done;
  return merged;
}

/** Writes metadata a source supplied, leaving records the user corrected alone. */
export async function putHintRecords(movies: MovieRecord[], series: SeriesRecord[]): Promise<void> {
  if (movies.length === 0 && series.length === 0) return;
  const database = await db();
  const tx = database.transaction(['movies', 'series'], 'readwrite');
  const movieStore = tx.objectStore('movies');
  const seriesStore = tx.objectStore('series');
  await Promise.all([
    ...movies.map(async (movie) => {
      if (!(await movieStore.get(movie.id))?.locked) await movieStore.put(movie);
    }),
    ...series.map(async (show) => {
      if (!(await seriesStore.get(show.id))?.locked) await seriesStore.put(show);
    }),
  ]);
  await tx.done;
}

export async function putMovie(record: MovieRecord): Promise<void> {
  await (await db()).put('movies', record);
}

export async function putSeries(record: SeriesRecord): Promise<void> {
  await (await db()).put('series', record);
}

export async function allVideos(): Promise<VideoRecord[]> {
  return (await db()).getAll('videos');
}

export async function allMovies(): Promise<MovieRecord[]> {
  return (await db()).getAll('movies');
}

export async function allSeries(): Promise<SeriesRecord[]> {
  return (await db()).getAll('series');
}

export async function allProgress(): Promise<ProgressRecord[]> {
  return (await db()).getAll('progress');
}

export async function getVideo(id: string): Promise<VideoRecord | undefined> {
  return (await db()).get('videos', id);
}

export async function saveProgress(record: ProgressRecord): Promise<void> {
  await (await db()).put('progress', record);
}

export async function videosBySource(sourceId: string): Promise<VideoRecord[]> {
  return (await db()).getAllFromIndex('videos', 'bySource', sourceId);
}

export async function videosByMovie(movieId: string): Promise<VideoRecord[]> {
  return (await db()).getAllFromIndex('videos', 'byMovie', movieId);
}

export async function videosBySeries(seriesId: string): Promise<VideoRecord[]> {
  return (await db()).getAllFromIndex('videos', 'bySeries', seriesId);
}

export async function deleteMovie(id: string): Promise<void> {
  await (await db()).delete('movies', id);
}

export async function deleteSeries(id: string): Promise<void> {
  await (await db()).delete('series', id);
}

/** Forgets every file a source contributed, with its watch progress. */
export async function deleteSourceData(sourceId: string): Promise<number> {
  const database = await db();
  const tx = database.transaction(['videos', 'progress'], 'readwrite');
  const videos = tx.objectStore('videos');
  const progress = tx.objectStore('progress');
  const ids = await videos.index('bySource').getAllKeys(sourceId);
  await Promise.all(ids.flatMap((id) => [videos.delete(id), progress.delete(id)]));
  await tx.done;
  return ids.length;
}

/** Removes everything belonging to a source that a rescan no longer reports. */
export async function pruneSource(sourceId: string, keepIds: Set<string>): Promise<number> {
  const database = await db();
  const tx = database.transaction('videos', 'readwrite');
  const existing = await tx.store.index('bySource').getAllKeys(sourceId);
  const stale = existing.filter((id) => !keepIds.has(id as string));
  await Promise.all(stale.map((id) => tx.store.delete(id)));
  await tx.done;
  return stale.length;
}

export async function clearLibrary(): Promise<void> {
  const database = await db();
  const tx = database.transaction(['videos', 'movies', 'series'], 'readwrite');
  await Promise.all([
    tx.objectStore('videos').clear(),
    tx.objectStore('movies').clear(),
    tx.objectStore('series').clear(),
  ]);
  await tx.done;
}

/** Drops orphaned movie/series records after a prune. */
export async function collectGarbage(): Promise<void> {
  const database = await db();
  const videos = await database.getAll('videos');
  const liveMovies = new Set(videos.map((v) => v.movieId).filter(Boolean) as string[]);
  const liveSeries = new Set(videos.map((v) => v.seriesId).filter(Boolean) as string[]);

  const tx = database.transaction(['movies', 'series'], 'readwrite');
  const movieKeys = await tx.objectStore('movies').getAllKeys();
  const seriesKeys = await tx.objectStore('series').getAllKeys();
  await Promise.all([
    ...movieKeys.filter((k) => !liveMovies.has(k)).map((k) => tx.objectStore('movies').delete(k)),
    ...seriesKeys.filter((k) => !liveSeries.has(k)).map((k) => tx.objectStore('series').delete(k)),
  ]);
  await tx.done;
}
