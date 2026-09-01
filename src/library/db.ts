/** IndexedDB schema and typed accessors for the library. */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MovieRecord, ProgressRecord, SeriesRecord, VideoRecord } from '../types';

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

export async function putMovie(record: MovieRecord): Promise<void> {
  (await db()).put('movies', record);
}

export async function putSeries(record: SeriesRecord): Promise<void> {
  (await db()).put('series', record);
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
  (await db()).put('progress', record);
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
  (await db()).delete('movies', id);
}

export async function deleteSeries(id: string): Promise<void> {
  (await db()).delete('series', id);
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
