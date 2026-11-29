/** In-memory mirror of the library, kept in sync with IndexedDB. */

import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { MovieRecord, ProgressRecord, SeriesRecord, VideoRecord } from '../types';
import {
  allMovies,
  allProgress,
  allSeries,
  allVideos,
  clearLibrary,
  collectGarbage,
  deleteSourceData,
  saveProgress,
} from './db';
import { adapterFor } from '../sources/registry';
import { useSettings } from './settings';

interface LibraryState {
  loaded: boolean;
  videos: VideoRecord[];
  movies: Map<string, MovieRecord>;
  series: Map<string, SeriesRecord>;
  progress: Map<string, ProgressRecord>;
  reload: () => Promise<void>;
  wipe: () => Promise<void>;
  /** Drops everything a removed source added: files, their progress, orphaned titles. */
  purgeSource: (sourceId: string) => Promise<void>;
  recordProgress: (video: VideoRecord, positionMs: number, durationMs: number) => Promise<void>;
  markWatched: (videoId: string, watched: boolean) => Promise<void>;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  loaded: false,
  videos: [],
  movies: new Map(),
  series: new Map(),
  progress: new Map(),

  async reload() {
    const [videos, movies, series, progress] = await Promise.all([
      allVideos(),
      allMovies(),
      allSeries(),
      allProgress(),
    ]);
    set({
      loaded: true,
      videos,
      movies: new Map(movies.map((m) => [m.id, m])),
      series: new Map(series.map((s) => [s.id, s])),
      progress: new Map(progress.map((p) => [p.videoId, p])),
    });
  },

  async wipe() {
    await clearLibrary();
    await get().reload();
  },

  async purgeSource(sourceId) {
    await deleteSourceData(sourceId);
    await collectGarbage();
    await get().reload();
  },

  async recordProgress(video, positionMs, durationMs) {
    if (!durationMs || durationMs < 1000) return;
    const threshold = useSettings.getState().finishedThreshold;
    const finished = positionMs / durationMs >= threshold;

    const record: ProgressRecord = {
      videoId: video.id,
      positionMs: finished ? 0 : positionMs,
      durationMs,
      finished,
      updatedAt: Date.now(),
    };
    await saveProgress(record);

    const progress = new Map(get().progress);
    progress.set(video.id, record);
    set({ progress });

    void adapterFor(video.sourceId)?.reportProgress?.(video.sourceItemId, positionMs, finished);
  },

  async markWatched(videoId, watched) {
    const existing = get().progress.get(videoId);
    const record: ProgressRecord = {
      videoId,
      positionMs: 0,
      durationMs: existing?.durationMs ?? 0,
      finished: watched,
      updatedAt: Date.now(),
    };
    await saveProgress(record);
    const progress = new Map(get().progress);
    progress.set(videoId, record);
    set({ progress });
  },
}));

/**
 * The library contents without the actions, re-rendering only when one of them
 * changes. Reading the whole store would also re-render on unrelated updates.
 */
export function useLibraryData() {
  return useLibrary(
    useShallow((state) => ({
      loaded: state.loaded,
      videos: state.videos,
      movies: state.movies,
      series: state.series,
      progress: state.progress,
    })),
  );
}
