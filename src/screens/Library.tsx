import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Grid, Shelf } from '../components/Shelf';
import { Chip } from '../components/ui';
import { useLibrary } from '../library/store';
import { facetsOf, movieCards, seriesCards, unsortedCards } from '../library/grouping';
import type { LibraryCard, LibraryFilter, SortKey } from '../types';

type Scope = 'movies' | 'series' | 'videos';
type GroupBy = 'none' | 'genre' | 'decade';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'title', label: 'A–Z' },
  { key: 'year', label: 'Year' },
  { key: 'rating', label: 'Rating' },
  { key: 'added', label: 'Recently added' },
];

const GROUPS: Array<{ key: GroupBy; label: string }> = [
  { key: 'none', label: 'All' },
  { key: 'genre', label: 'By genre' },
  { key: 'decade', label: 'By decade' },
];

const TITLES: Record<Scope, string> = {
  movies: 'Movies',
  series: 'TV Shows',
  videos: 'All videos',
};

export function Library({ scope }: { scope: Scope }) {
  const navigate = useNavigate();
  const data = useLibrary();

  const [sort, setSort] = useState<SortKey>('title');
  const [group, setGroup] = useState<GroupBy>('none');
  const [filter, setFilter] = useState<LibraryFilter>({});

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  const facets = useMemo(
    () => facetsOf(data, scope === 'videos' ? 'all' : scope),
    [data, scope],
  );

  const cards = useMemo(() => {
    if (scope === 'movies') return movieCards(data, filter, sort);
    if (scope === 'series') return seriesCards(data, filter, sort);
    return unsortedCards(data, filter, sort);
  }, [data, filter, sort, scope]);

  const grouped = useMemo(() => groupCards(cards, group, data), [cards, group, data]);

  const open = (card: LibraryCard) => {
    if (card.type === 'movie') navigate(`/movie/${encodeURIComponent(card.id)}`);
    else if (card.type === 'series') navigate(`/series/${encodeURIComponent(card.id)}`);
    else navigate(`/play/${encodeURIComponent(card.id)}`);
  };

  const toggle = <K extends keyof LibraryFilter>(key: K, value: LibraryFilter[K]) =>
    setFilter((current) => ({ ...current, [key]: current[key] === value ? undefined : value }));

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="screen">
        <div className="screen__scroll" ref={ref as never}>
          <h1 className="screen__title">{TITLES[scope]}</h1>
          <p className="screen__subtitle">{cards.length} items</p>

          <div className="toolbar">
            {SORTS.map((entry) => (
              <Chip
                key={entry.key}
                label={entry.label}
                active={sort === entry.key}
                onPress={() => setSort(entry.key)}
              />
            ))}
          </div>

          {scope !== 'videos' && (
            <div className="toolbar">
              {GROUPS.map((entry) => (
                <Chip
                  key={entry.key}
                  label={entry.label}
                  active={group === entry.key}
                  onPress={() => setGroup(entry.key)}
                />
              ))}
              <Chip
                label={filter.unwatchedOnly ? '● Unwatched' : '○ Unwatched'}
                active={!!filter.unwatchedOnly}
                onPress={() => toggle('unwatchedOnly', filter.unwatchedOnly ? undefined : true)}
              />
            </div>
          )}

          {facets.genres.length > 0 && (
            <div className="toolbar">
              {facets.genres.map((genre) => (
                <Chip
                  key={genre}
                  label={genre}
                  active={filter.genre === genre}
                  onPress={() => toggle('genre', genre)}
                />
              ))}
            </div>
          )}

          {facets.resolutions.length > 1 && (
            <div className="toolbar">
              {facets.resolutions.map((resolution) => (
                <Chip
                  key={resolution}
                  label={resolution}
                  active={filter.resolution === resolution}
                  onPress={() => toggle('resolution', resolution)}
                />
              ))}
            </div>
          )}

          {cards.length === 0 ? (
            <div className="empty">
              <strong>Nothing here</strong>
              Try clearing the filters, or run a scan from Settings.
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

function groupCards(
  cards: LibraryCard[],
  group: GroupBy,
  data: ReturnType<typeof useLibrary.getState>,
): Array<{ label: string; cards: LibraryCard[] }> {
  if (group === 'none') return [];

  const buckets = new Map<string, LibraryCard[]>();
  const push = (label: string, card: LibraryCard) =>
    buckets.set(label, [...(buckets.get(label) ?? []), card]);

  for (const card of cards) {
    if (group === 'decade') {
      push(card.year ? `${Math.floor(card.year / 10) * 10}s` : 'Unknown year', card);
      continue;
    }
    const genres =
      (card.type === 'movie' ? data.movies.get(card.id)?.genres : data.series.get(card.id)?.genres) ?? [];
    if (genres.length === 0) push('Unclassified', card);
    else genres.forEach((genre) => push(genre, card));
  }

  return [...buckets.entries()]
    .map(([label, bucketCards]) => ({ label, cards: bucketCards }))
    .sort((a, b) => (group === 'decade' ? b.label.localeCompare(a.label) : a.label.localeCompare(b.label)));
}
