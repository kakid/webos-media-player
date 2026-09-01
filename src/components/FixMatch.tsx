/** Side panel for correcting a wrong TMDB match on a movie or show. */

import { FocusContext, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useState } from 'react';
import { Button, Chip, Field, Spinner, scrollIntoView } from './ui';
import { hasTmdbKey, searchCandidates, type TmdbCandidate } from '../metadata/tmdb';
import { rematchMovie, rematchSeries, renameMovie, renameSeries } from '../library/rematch';
import { useLibrary } from '../library/store';
import { RemoteKey } from '../platform/keys';
import type { MovieRecord, SeriesRecord } from '../types';

const PANEL_KEY = 'FIXMATCH';

function MatchRow({ candidate, current, onPress }: { candidate: TmdbCandidate; current: boolean; onPress: () => void }) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <div
      ref={ref as never}
      className={['match', current ? 'match--current' : '', focused ? 'match--focused' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onPress}
    >
      {candidate.posterUrl ? (
        <img className="match__poster" src={candidate.posterUrl} alt="" loading="lazy" />
      ) : (
        <div className="match__poster" />
      )}
      <div className="match__body">
        <div className="match__title">
          {candidate.title} {candidate.year ? `(${candidate.year})` : ''}
        </div>
        <div className="match__meta">
          {current ? 'Current match · ' : ''}
          TMDB #{candidate.tmdbId}
          {candidate.originalTitle && candidate.originalTitle !== candidate.title
            ? ` · ${candidate.originalTitle}`
            : ''}
        </div>
        {candidate.overview && <p className="match__overview">{candidate.overview}</p>}
      </div>
    </div>
  );
}

interface FixMatchProps {
  record: MovieRecord | SeriesRecord;
  kind: 'movie' | 'tv';
  /** Title parsed from the file name — usually the better search term. */
  fileTitle?: string;
  onClose: () => void;
  onApplied: (recordId: string) => void;
}

export function FixMatch({ record, kind, fileTitle, onClose, onApplied }: FixMatchProps) {
  const reload = useLibrary((state) => state.reload);

  const [mode, setMode] = useState<'search' | 'manual'>('search');
  const [query, setQuery] = useState(fileTitle || record.title);
  const [year, setYear] = useState(record.year ? String(record.year) : '');
  const [results, setResults] = useState<TmdbCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [applying, setApplying] = useState<number>();

  const [title, setTitle] = useState(record.title);

  const { ref, focusKey } = useFocusable({ focusKey: PANEL_KEY, trackChildren: true, saveLastFocusedChild: true });

  useEffect(() => {
    const timer = window.setTimeout(() => setFocus(PANEL_KEY), 60);
    return () => window.clearTimeout(timer);
  }, []);

  // Back closes the panel rather than leaving the details screen.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isBack = event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape';
      if (!isBack) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const search = async (term = query) => {
    if (!term.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      setResults(await searchCandidates(kind, term.trim(), year ? Number(year) : undefined));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (hasTmdbKey()) void search();
    // Only the initial lookup is automatic; later searches are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = async (candidate: TmdbCandidate) => {
    setApplying(candidate.tmdbId);
    setError(undefined);
    try {
      const id =
        kind === 'movie'
          ? await rematchMovie(record.id, candidate.tmdbId)
          : await rematchSeries(record.id, candidate.tmdbId);
      await reload();
      onApplied(id);
    } catch (reason) {
      setError((reason as Error).message);
      setApplying(undefined);
    }
  };

  const saveManual = async () => {
    if (!title.trim()) return;
    const parsedYear = year ? Number(year) : undefined;
    if (kind === 'movie') await renameMovie(record as MovieRecord, title.trim(), parsedYear);
    else await renameSeries(record as SeriesRecord, title.trim(), parsedYear);
    await reload();
    onClose();
  };

  return (
    <FocusContext.Provider value={focusKey}>
      <aside className="panel panel--wide" ref={ref as never}>
        <h2 className="panel__title">Fix match</h2>
        <p className="card__meta" style={{ marginBottom: 20 }}>
          Currently shown as <strong>{record.title}</strong>
          {record.year ? ` (${record.year})` : ''}
          {record.locked ? ' · set by you' : ''}
        </p>

        <div className="row" style={{ marginBottom: 24 }}>
          <Chip label="Search TMDB" active={mode === 'search'} onPress={() => setMode('search')} />
          <Chip label="Type it myself" active={mode === 'manual'} onPress={() => setMode('manual')} />
        </div>

        {mode === 'search' ? (
          <>
            <Field label="Title to look for" value={query} onChange={setQuery} />
            <Field label="Year (optional)" type="number" placeholder="1999" value={year} onChange={setYear} />

            <div className="row" style={{ marginBottom: 22 }}>
              <Button variant="primary" onPress={() => void search()}>
                🔍 Search
              </Button>
              {busy && <Spinner />}
            </div>

            {!hasTmdbKey() && (
              <p className="status status--error">
                ✕ No TMDB key yet — add one in Settings › Metadata to search.
              </p>
            )}
            {error && <p className="status status--error">✕ {error}</p>}

            {!busy && hasTmdbKey() && results.length === 0 && !error && (
              <p className="card__meta">Nothing found. Try a shorter title, or the original-language one.</p>
            )}

            {results.map((candidate) => (
              <MatchRow
                key={candidate.tmdbId}
                candidate={candidate}
                current={candidate.tmdbId === record.tmdbId}
                onPress={() => void apply(candidate)}
              />
            ))}

            {applying !== undefined && <p className="status">Applying…</p>}
          </>
        ) : (
          <>
            <p className="card__meta" style={{ marginBottom: 18 }}>
              For home videos and anything TMDB does not know. Artwork stays as it is.
            </p>
            <Field label="Title" value={title} onChange={setTitle} />
            <Field label="Year (optional)" type="number" placeholder="1999" value={year} onChange={setYear} />
            <Button variant="primary" onPress={() => void saveManual()}>
              ✓ Save title
            </Button>
          </>
        )}

        <Button block style={{ marginTop: 26 }} onPress={onClose}>
          ← Close
        </Button>
      </aside>
    </FocusContext.Provider>
  );
}
