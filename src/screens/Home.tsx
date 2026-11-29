import { FocusContext } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shelf } from '../components/Shelf';
import { Button } from '../components/ui';
import { useLibraryData } from '../library/store';
import { useIndexer } from '../library/indexer';
import { useSettings } from '../library/settings';
import { collections, continueWatching, movieCards, recentlyAdded, seriesCards } from '../library/grouping';
import type { LibraryCard } from '../types';

const BACKDROP_DELAY_MS = 300;

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

export function Home() {
  const navigate = useNavigate();
  const data = useLibraryData();
  const run = useIndexer((state) => state.run);
  const sources = useSettings((state) => state.sources);
  const showBackdrops = useSettings((state) => state.showBackdrops);
  const [hero, setHero] = useState<LibraryCard | undefined>();

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  const shelves = useMemo(
    () => ({
      resume: continueWatching(data),
      recent: recentlyAdded(data),
      movies: movieCards(data, {}, 'title').slice(0, 30),
      series: seriesCards(data, {}, 'title').slice(0, 30),
      collections: collections(data).slice(0, 4),
      movieCount: movieCards(data).length,
      seriesCount: seriesCards(data).length,
    }),
    [data],
  );

  // Every arrow press focuses a new card; only the one the user settles on is
  // worth fetching and decoding a full-screen backdrop for.
  const backdropUrl = useDebouncedValue(hero?.backdropUrl, BACKDROP_DELAY_MS);

  const open = useCallback(
    (card: LibraryCard) => {
      if (card.type === 'movie') navigate(`/movie/${encodeURIComponent(card.id)}`);
      else if (card.type === 'series') navigate(`/series/${encodeURIComponent(card.id)}`);
      else navigate(`/play/${encodeURIComponent(card.id)}`);
    },
    [navigate],
  );

  const isEmpty = data.loaded && data.videos.length === 0;

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen">
        {showBackdrops && (
          <div
            className={['hero-bg', backdropUrl ? 'hero-bg--on' : ''].filter(Boolean).join(' ')}
            style={backdropUrl ? { backgroundImage: `url("${encodeURI(backdropUrl)}")` } : undefined}
          />
        )}

        <div className="screen__scroll" ref={ref as never} style={{ position: 'relative' }}>
          <h1 className="screen__title">{hero?.title ?? greeting()}</h1>
          <p className="screen__subtitle">
            {hero
              ? // A movie's subtitle is its year, which would otherwise read twice.
                [...new Set([hero.year ? String(hero.year) : undefined, hero.subtitle])].filter(Boolean).join(' · ')
              : `${data.videos.length} files · ${shelves.movieCount} movies · ${shelves.seriesCount} shows`}
          </p>

          {isEmpty && (
            <div className="empty">
              <strong>Your library is empty</strong>
              {sources.length === 0 ? (
                <>Add a Jellyfin server, a DLNA server or a USB drive under Settings, then run a scan.</>
              ) : (
                <>You have {sources.length} source(s) configured. Run a scan to index them.</>
              )}
              <div className="row" style={{ marginTop: 26 }}>
                <Button variant="primary" onPress={() => navigate('/settings')}>
                  ⚙ Open settings
                </Button>
                {sources.length > 0 && (
                  <Button onPress={() => void run()}>⟳ Scan now</Button>
                )}
              </div>
            </div>
          )}

          <Shelf title="Continue watching" cards={shelves.resume} onSelect={open} onCardFocus={setHero} wide />
          <Shelf title="Recently added" cards={shelves.recent} onSelect={open} onCardFocus={setHero} />
          {shelves.collections.map((collection) => (
            <Shelf
              key={collection.name}
              title={collection.name}
              cards={collection.cards}
              onSelect={open}
              onCardFocus={setHero}
            />
          ))}
          <Shelf title="Movies" cards={shelves.movies} onSelect={open} onCardFocus={setHero} />
          <Shelf title="TV Shows" cards={shelves.series} onSelect={open} onCardFocus={setHero} />
        </div>
      </div>
    </FocusContext.Provider>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}
