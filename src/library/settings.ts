/** Persisted app settings: sources, scraper options, playback preferences. */

import { create } from 'zustand';
import type { SourceConfig } from '../sources/types';
import { configureTmdb } from '../metadata/tmdb';

const STORAGE_KEY = 'novaos.settings.v1';

/** Baked in at build time so metadata works with no setup; a user key overrides it. */
const BUILTIN_TMDB_KEY = (import.meta.env.VITE_TMDB_API_KEY ?? '').trim();

export const hasBuiltinTmdbKey = () => BUILTIN_TMDB_KEY.length > 0;

export interface Settings {
  sources: SourceConfig[];
  /** Optional override. Empty means "use the key shipped with the app". */
  tmdbApiKey: string;
  tmdbLanguage: string;
  scrapeEnabled: boolean;
  /** Seconds to jump with the left/right arrows during playback. */
  seekStepSec: number;
  /** Treat a title as finished past this fraction of its duration. */
  finishedThreshold: number;
  posterSize: 'small' | 'medium' | 'large';
  /** Overall size of the interface, on top of fitting it to the screen width. */
  uiScale: 'compact' | 'standard' | 'large';
  /** Keep the title and year under every poster, not just the focused one. */
  alwaysShowTitles: boolean;
  showBackdrops: boolean;
  /** Print the source file name on details screens and episode rows. */
  showFileNames: boolean;
}

const DEFAULTS: Settings = {
  sources: [],
  tmdbApiKey: '',
  tmdbLanguage: 'en-US',
  scrapeEnabled: true,
  seekStepSec: 10,
  finishedThreshold: 0.92,
  posterSize: 'medium',
  uiScale: 'standard',
  alwaysShowTitles: false,
  showBackdrops: true,
  showFileNames: false,
};

const effectiveTmdbKey = (key: string) => key.trim() || BUILTIN_TMDB_KEY;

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
  const {
    sources,
    tmdbApiKey,
    tmdbLanguage,
    scrapeEnabled,
    seekStepSec,
    finishedThreshold,
    posterSize,
    uiScale,
    alwaysShowTitles,
    showBackdrops,
    showFileNames,
  } = state;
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
        uiScale,
        alwaysShowTitles,
        showBackdrops,
        showFileNames,
      }),
    );
  } catch {
    /* Quota errors are not worth crashing over. */
  }
  configureTmdb({ apiKey: effectiveTmdbKey(tmdbApiKey), language: tmdbLanguage });
}

// Seed the TMDB client with whatever was restored from disk.
configureTmdb({
  apiKey: effectiveTmdbKey(useSettings.getState().tmdbApiKey),
  language: useSettings.getState().tmdbLanguage,
});

export const newSourceId = () => `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
