import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveredVideo, MediaSourceAdapter, SourceConfig } from '../sources/types';

let files: DiscoveredVideo[] = [];

vi.mock('../sources/registry', () => ({
  createAdapter: (config: SourceConfig): MediaSourceAdapter => ({
    config,
    test: async () => 'ok',
    resolvePlaybackUrl: async (video) => video.url,
    async *scan() {
      yield files;
    },
  }),
  adapterFor: () => undefined,
}));

const { useIndexer } = await import('./indexer');
const { useLibrary } = await import('./store');
const { useSettings } = await import('./settings');
const db = await import('./db');

const SOURCE: SourceConfig = { id: 'nas', kind: 'usb', label: 'NAS', enabled: true };

const file = (id: string, name: string, hint?: DiscoveredVideo['hint']): DiscoveredVideo => ({
  sourceItemId: id,
  name,
  path: `/Movies/${name}`,
  url: `http://nas/${id}`,
  hint,
});

const scan = () => useIndexer.getState().run();

beforeEach(async () => {
  await db.clearLibrary();
  useSettings.setState({ sources: [SOURCE], scrapeEnabled: false });
  files = [];
});

describe('rescan', () => {
  it('keeps the match, a manual fix and the date added', async () => {
    files = [file('1', 'Inception (2010).mkv'), file('2', 'Heat (1995).mkv')];
    await scan();

    // What the scraper and a manual fix leave behind.
    const movie = { id: 'tmdb:27205', title: 'Inception', sortTitle: 'inception', genres: [], cast: [], directors: [], studios: [], updatedAt: 0 };
    await db.putMovie(movie);
    await db.putMovie({ ...movie, id: 'tmdb:949', title: 'Heat (my cut)', locked: true });
    const [inception, heat] = await Promise.all([db.getVideo('nas:1'), db.getVideo('nas:2')]);
    await db.putVideos([
      { ...inception!, movieId: 'tmdb:27205', scrapeState: 'ok', addedAt: 1 },
      { ...heat!, movieId: 'tmdb:949', scrapeState: 'ok', locked: true, addedAt: 2 },
    ]);

    await scan();

    expect(await db.getVideo('nas:1')).toMatchObject({ movieId: 'tmdb:27205', scrapeState: 'ok', addedAt: 1 });
    expect(await db.getVideo('nas:2')).toMatchObject({ movieId: 'tmdb:949', locked: true, addedAt: 2 });
    expect((await db.allMovies()).map((m) => m.id).sort()).toEqual(['tmdb:27205', 'tmdb:949']);
    expect(useLibrary.getState().movies.size).toBe(2);
  });

  it('re-matches a file that was renamed into a different title', async () => {
    files = [file('1', 'Inception (2010).mkv')];
    await scan();
    const stored = await db.getVideo('nas:1');
    await db.putVideos([{ ...stored!, movieId: 'tmdb:27205', scrapeState: 'ok' }]);

    files = [file('1', 'Interstellar (2014).mkv')];
    await scan();

    const renamed = await db.getVideo('nas:1');
    expect(renamed).toMatchObject({ guessedTitle: 'Interstellar', scrapeState: 'pending' });
    expect(renamed?.movieId).toBeUndefined();
  });

  it('does not let source metadata overwrite a title the user renamed', async () => {
    const hint = { kind: 'movie' as const, title: 'Heat', year: 1995, posterUrl: 'http://nas/heat.jpg' };
    files = [file('1', 'Heat.mkv', hint)];
    await scan();
    const [movie] = await db.allMovies();
    await db.putMovie({ ...movie, title: 'Heat (director’s cut)', locked: true });

    await scan();

    expect((await db.allMovies())[0].title).toBe('Heat (director’s cut)');
  });
});

describe('purgeSource', () => {
  it('drops the source’s files, their progress and titles nothing else uses', async () => {
    files = [file('1', 'Inception (2010).mkv')];
    await scan();
    await db.putMovie({ id: 'tmdb:27205', title: 'Inception', sortTitle: 'inception', genres: [], cast: [], directors: [], studios: [], updatedAt: 0 });
    const stored = await db.getVideo('nas:1');
    await db.putVideos([{ ...stored!, movieId: 'tmdb:27205' }]);
    await db.saveProgress({ videoId: 'nas:1', positionMs: 1000, durationMs: 9000, finished: false, updatedAt: 0 });

    await useLibrary.getState().purgeSource('nas');

    expect(await db.allVideos()).toEqual([]);
    expect(await db.allProgress()).toEqual([]);
    expect(await db.allMovies()).toEqual([]);
    expect(useLibrary.getState().videos).toEqual([]);
  });
});
