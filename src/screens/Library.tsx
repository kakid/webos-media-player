import { FocusContext } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useCallback, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { GRID_FOCUS_KEY, Grid, Shelf, shelfFocusKey } from '../components/Shelf';
import { LibraryFilterBar, activeFilterCount, activeFilterLabels } from '../components/FilterBar';
import { useLibraryData } from '../library/store';
import { facetsOf, movieCards, pruneFilter, seriesCards, unsortedCards, type LibraryData } from '../library/grouping';
import { useLibraryView } from '../library/view';
import type { GroupBy, LibraryCard } from '../types';

type Scope = 'movies' | 'series' | 'videos';

const TITLES: Record<Scope, string> = {
  movies: 'Movies',
  series: 'TV Shows',
  videos: 'All videos',
};

const NOUNS: Record<Scope, [one: string, many: string]> = {
  movies: ['movie', 'movies'],
  series: ['show', 'shows'],
  videos: ['video', 'videos'],
};

export function Library({ scope }: { scope: Scope }) {
  const navigate = useNavigate();
  const data = useLibraryData();

  const [{ sort, group, filter }, setView] = useLibraryView(scope);

  const facets = useMemo(
    () => facetsOf(data, scope === 'videos' ? 'all' : scope),
    [data, scope],
  );

  useEffect(() => {
    if (!data.loaded) return;
    const pruned = pruneFilter(filter, facets);
    if (pruned !== filter) setView({ filter: pruned });
  }, [data.loaded, facets, filter, setView]);

  const cards = useMemo(() => {
    if (scope === 'movies') return movieCards(data, filter, sort);
    if (scope === 'series') return seriesCards(data, filter, sort);
    return unsortedCards(data, filter, sort);
  }, [data, filter, sort, scope]);

  const total = useMemo(() => {
    if (scope === 'movies') return movieCards(data).length;
    if (scope === 'series') return seriesCards(data).length;
    return unsortedCards(data).length;
  }, [data, scope]);

  const grouped = useMemo(() => groupCards(cards, group, data), [cards, group, data]);

  // Arriving on the screen lands on the titles, not on the Sort button above them.
  const firstList =
    cards.length === 0 ? undefined : group === 'none' ? GRID_FOCUS_KEY : grouped[0] && shelfFocusKey(grouped[0].label);

  const { ref, focusKey } = useFocusable({
    focusKey: 'SCREEN',
    trackChildren: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: firstList,
  });

  const noun = NOUNS[scope][total === 1 ? 0 : 1];
  const filtered = activeFilterCount(filter) > 0;
  const summary = filtered
    ? `${cards.length} of ${total} ${noun} · ${activeFilterLabels(filter).join(' · ')}`
    : `${total} ${noun}`;

  const open = useCallback(
    (card: LibraryCard) => {
      if (card.type === 'movie') navigate(`/movie/${encodeURIComponent(card.id)}`);
      else if (card.type === 'series') navigate(`/series/${encodeURIComponent(card.id)}`);
      else navigate(`/play/${encodeURIComponent(card.id)}`);
    },
    [navigate],
  );

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen">
        <div className="screen__scroll" ref={ref as never}>
          <h1 className="screen__title">{TITLES[scope]}</h1>
          <p className="screen__subtitle">{summary}</p>

          <LibraryFilterBar
            scope={scope}
            facets={facets}
            sort={sort}
            onSortChange={(next) => setView({ sort: next })}
            group={group}
            onGroupChange={(next) => setView({ group: next })}
            filter={filter}
            onFilterChange={(next) => setView({ filter: next })}
          />

          {cards.length === 0 ? (
            <div className="empty">
              <strong>{filtered ? 'No matches' : 'Nothing here yet'}</strong>
              {filtered
                ? 'No title matches every filter. Use “Clear filters” above to see everything again.'
                : 'Run a scan from Settings to add a source and build your library.'}
            </div>
          ) : group === 'none' ? (
            <Grid cards={cards} onSelect={open} />
          ) : (
            grouped.map((bucket) => (
              <Shelf key={bucket.label} title={bucket.label} cards={bucket.cards} onSelect={open} />
            ))
          )}
        </div>
      </div>
    </FocusContext.Provider>
  );
}

const UNKNOWN_YEAR = 'Unknown year';

function groupCards(
  cards: LibraryCard[],
  group: GroupBy,
  data: LibraryData,
): Array<{ label: string; cards: LibraryCard[] }> {
  if (group === 'none') return [];

  const buckets = new Map<string, LibraryCard[]>();
  const push = (label: string, card: LibraryCard) => {
    // Appending in place: rebuilding the array per card made grouping quadratic
    // in the size of the bucket, which a few hundred titles feel straight away.
    const bucket = buckets.get(label);
    if (bucket) bucket.push(card);
    else buckets.set(label, [card]);
  };

  for (const card of cards) {
    if (group === 'decade' || group === 'year') {
      if (!card.year) push(UNKNOWN_YEAR, card);
      else push(group === 'year' ? String(card.year) : `${Math.floor(card.year / 10) * 10}s`, card);
      continue;
    }
    const genres =
      (card.type === 'movie' ? data.movies.get(card.id)?.genres : data.series.get(card.id)?.genres) ?? [];
    if (genres.length === 0) push('Unclassified', card);
    else genres.forEach((genre) => push(genre, card));
  }

  const newestFirst = group === 'decade' || group === 'year';

  return [...buckets.entries()]
    .map(([label, bucketCards]) => ({ label, cards: bucketCards }))
    .sort((a, b) => {
      if (a.label === UNKNOWN_YEAR) return 1;
      if (b.label === UNKNOWN_YEAR) return -1;
      return newestFirst
        ? b.label.localeCompare(a.label, undefined, { numeric: true })
        : a.label.localeCompare(b.label);
    });
}
