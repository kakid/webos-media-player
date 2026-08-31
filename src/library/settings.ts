/** Persisted app settings: sources, scraper options, playback preferences. */

import { create } from 'zustand';
import type { SourceConfig } from '../sources/types';
import { configureTmdb } from '../metadata/tmdb';

const STORAGE_KEY = 'novaos.settings.v1';

export interface Settings {
  sources: SourceConfig[];
  tmdbApiKey: string;
  tmdbLanguage: string;
  scrapeEnabled: boolean;
  /** Seconds to jump with the left/right arrows during playback. */
  seekStepSec: number;
  /** Treat a title as finished past this fraction of its duration. */
  finishedThreshold: number;
  posterSize: 'small' | 'medium' | 'large';
  showBackdrops: boolean;
}

const DEFAULTS: Settings = {
  sources: [],
  tmdbApiKey: import.meta.env.VITE_TMDB_API_KEY ?? '',
  tmdbLanguage: 'en-US',
  scrapeEnabled: true,
  seekStepSec: 10,
  finishedThreshold: 0.92,
  posterSize: 'medium',
  showBackdrops: true,
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULTS;
  }
}

interface SettingsState extends Settings {
  update: (patch: Partial<Settings>) => void;
  upsertSource: (source: SourceConfig) => void;
  removeSource: (id: string) => void;
}

export const useSettings = create<SettingsState>((set, get) => ({
  ...load(),

  update(patch) {
    set(patch);
    persist(get());
  },

  upsertSource(source) {
    const sources = get().sources.slice();
    const index = sources.findIndex((s) => s.id === source.id);
    if (index >= 0) sources[index] = source;
    else sources.push(source);
    set({ sources });
    persist(get());
  },

  removeSource(id) {
    set({ sources: get().sources.filter((s) => s.id !== id) });
    persist(get());
  },
}));

function persist(state: Settings): void {
  const { sources, tmdbApiKey, tmdbLanguage, scrapeEnabled, seekStepSec, finishedThreshold, posterSize, showBackdrops } =
    state;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        sources,
        tmdbApiKey,
        tmdbLanguage,
        scrapeEnabled,
        seekStepSec,
        finishedThreshold,
        posterSize,
        showBackdrops,
      }),
    );
  } catch {
    /* Quota errors are not worth crashing over. */
  }
  configureTmdb({ apiKey: tmdbApiKey, language: tmdbLanguage });
}

// Seed the TMDB client with whatever was restored from disk.
configureTmdb({ apiKey: useSettings.getState().tmdbApiKey, language: useSettings.getState().tmdbLanguage });

export const newSourceId = () => `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
