import { FocusContext } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Grid } from '../components/Shelf';
import { Field } from '../components/ui';
import { useLibraryData } from '../library/store';
import { movieCards, seriesCards, unsortedCards } from '../library/grouping';
import type { LibraryCard } from '../types';

export function Search() {
  const navigate = useNavigate();
  const data = useLibraryData();
  const [query, setQuery] = useState('');

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  const results = useMemo(() => {
    const term = query.trim();
    if (term.length < 2) return [];
    const filter = { search: term };
    return [
      ...seriesCards(data, filter, 'title'),
      ...movieCards(data, filter, 'title'),
      ...unsortedCards(data, filter, 'title'),
    ];
  }, [data, query]);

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
          <h1 className="screen__title">Search</h1>
          <p className="screen__subtitle">
            {query.trim().length < 2 ? 'Type at least two characters' : `${results.length} results`}
          </p>

          <div style={{ maxWidth: 720, marginBottom: 30 }}>
            <Field label="Title" value={query} onChange={setQuery} placeholder="Press OK to open the keyboard" />
          </div>

          <Grid cards={results} onSelect={open} />
        </div>
      </div>
    </FocusContext.Provider>
  );
}
