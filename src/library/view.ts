/**
 * Sort / group / filter state for the library screens.
 *
 * These used to be component state, so they reset every time you left the
 * screen or reloaded the app. They live here instead, one entry per scope,
 * mirrored to localStorage like settings.
 */

import { useCallback } from 'react';
import { create } from 'zustand';
import type { GroupBy, LibraryFilter, SortKey } from '../types';

const STORAGE_KEY = 'novaos.view.v1';

export type LibraryScope = 'movies' | 'series' | 'videos';

export interface LibraryView {
  sort: SortKey;
  group: GroupBy;
  filter: LibraryFilter;
}

const DEFAULT_VIEW: LibraryView = { sort: 'title', group: 'none', filter: {} };

type Views = Record<LibraryScope, LibraryView>;

const DEFAULTS: Views = { movies: DEFAULT_VIEW, series: DEFAULT_VIEW, videos: DEFAULT_VIEW };

/** The old year-only sort became the date-accurate one. */
function migrate(view?: LibraryView): LibraryView {
  const merged = { ...DEFAULT_VIEW, ...view };
  return (merged.sort as string) === 'year' ? { ...merged, sort: 'released' } : merged;
}

function load(): Views {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<Views>;
    return {
      movies: migrate(saved.movies),
      series: migrate(saved.series),
      videos: migrate(saved.videos),
    };
  } catch {
    return DEFAULTS;
  }
}

interface ViewState {
  views: Views;
  setView: (scope: LibraryScope, patch: Partial<LibraryView>) => void;
}

const useViews = create<ViewState>((set, get) => ({
  views: load(),

  setView(scope, patch) {
    const views = { ...get().views, [scope]: { ...get().views[scope], ...patch } };
    set({ views });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(views));
    } catch {
      /* Quota errors are not worth crashing over. */
    }
  },
}));

export function useLibraryView(scope: LibraryScope) {
  const view = useViews((state) => state.views[scope]);
  const setView = useViews((state) => state.setView);
  return [view, useCallback((patch: Partial<LibraryView>) => setView(scope, patch), [scope, setView])] as const;
}
