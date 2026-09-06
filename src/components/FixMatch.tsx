/** Full-screen editor for correcting the metadata behind a movie or show. */

import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Chip, Field, scrollIntoView } from './ui';
import { hasTmdbKey, searchCandidates, type TmdbCandidate } from '../metadata/tmdb';
import { rematchMovie, rematchSeries, renameMovie, renameSeries } from '../library/rematch';
import { useLibrary } from '../library/store';
import { RemoteKey } from '../platform/keys';
import type { MovieRecord, SeriesRecord } from '../types';

const PANEL_KEY = 'EDITOR';
const CONFIRM_KEY = 'EDITOR_CONFIRM';
const SEARCH_FIELD_KEY = 'EDITOR_QUERY';

const CURRENT_YEAR = new Date().getFullYear();

function MatchCard({ candidate, current, onPress }: { candidate: TmdbCandidate; current: boolean; onPress: () => void }) {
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
        <div className="match__poster match__poster--empty">No art</div>
      )}
      <div className="match__body">
        <div className="match__title">{candidate.title}</div>
        <div className="match__meta">
          {[
            candidate.year ? String(candidate.year) : 'Year unknown',
            candidate.originalTitle && candidate.originalTitle !== candidate.title ? candidate.originalTitle : undefined,
            `TMDB #${candidate.tmdbId}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {candidate.overview ? (
          <p className="match__overview">{candidate.overview}</p>
        ) : (
          <p className="match__overview match__overview--empty">No synopsis on TMDB.</p>
        )}
      </div>
      {current && <span className="match__badge">In use</span>}
    </div>
  );
}

function Skeletons() {
  return (
    <div className="matches" aria-busy="true">
      {[0, 1, 2, 3].map((index) => (
        <div className="match match--ghost" key={index}>
          <div className="match__poster" />
          <div className="match__body">
            <span className="ghost ghost--title" />
            <span className="ghost ghost--meta" />
            <span className="ghost ghost--line" />
            <span className="ghost ghost--line ghost--short" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface FixMatchProps {
  record: MovieRecord | SeriesRecord;
  kind: 'movie' | 'tv';
  /** Title parsed from the file name — usually the better search term. */
  fileTitle?: string;
  /** File name of one of the videos behind the record, shown for orientation. */
  fileName?: string;
  /** How many files get repointed when a new match is applied. */
  fileCount?: number;
  onClose: () => void;
  onApplied: (recordId: string) => void;
}

export function FixMatch({ record, kind, fileTitle, fileName, fileCount = 1, onClose, onApplied }: FixMatchProps) {
  const reload = useLibrary((state) => state.reload);
  const noun = kind === 'movie' ? 'movie' : 'show';

  const [mode, setMode] = useState<'search' | 'manual'>('search');
  const [query, setQuery] = useState(fileTitle || record.title);
  const [year, setYear] = useState(record.year ? String(record.year) : '');
  const [results, setResults] = useState<TmdbCandidate[]>([]);
  const [searched, setSearched] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<TmdbCandidate>();
  const [applying, setApplying] = useState(false);

  const [title, setTitle] = useState(record.title);

  const { ref, focusKey } = useFocusable({ focusKey: PANEL_KEY, trackChildren: true, saveLastFocusedChild: true });

  useEffect(() => {
    const timer = window.setTimeout(() => setFocus(SEARCH_FIELD_KEY), 60);
    return () => window.clearTimeout(timer);
  }, []);

  // Back steps out of the confirmation before it leaves the editor.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isBack = event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape';
      if (!isBack) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (applying) return;
      if (pending) setPending(undefined);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, pending, applying]);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setFocus(CONFIRM_KEY), 60);
    return () => window.clearTimeout(timer);
  }, [pending]);

  // Keeps a slow earlier request from overwriting a newer one.
  const runId = useRef(0);

  const runSearch = useCallback(
    async (term: string, yearText: string) => {
      const needle = term.trim();
      if (!needle) {
        setResults([]);
        setSearched(undefined);
        return;
      }
      const id = ++runId.current;
      setBusy(true);
      setError(undefined);
      try {
        const found = await searchCandidates(kind, needle, yearText ? Number(yearText) : undefined);
        if (id !== runId.current) return;
        setResults(found);
        setSearched(needle);
      } catch (reason) {
        if (id !== runId.current) return;
        setError((reason as Error).message);
        setResults([]);
      } finally {
        if (id === runId.current) setBusy(false);
      }
    },
    [kind],
  );

  // First lookup is immediate; later edits settle for a moment so typing on the
  // on-screen keyboard does not fire one request per character.
  const first = useRef(true);
  useEffect(() => {
    if (mode !== 'search' || !hasTmdbKey()) return;
    if (first.current) {
      first.current = false;
      void runSearch(query, year);
      return;
    }
    const timer = window.setTimeout(() => void runSearch(query, year), 700);
    return () => window.clearTimeout(timer);
  }, [mode, query, year, runSearch]);

  const apply = async (candidate: TmdbCandidate) => {
    setApplying(true);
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
      setApplying(false);
      setPending(undefined);
    }
  };

  const yearNumber = year.trim() ? Number(year.trim()) : undefined;
  const yearValid =
    yearNumber === undefined || (Number.isInteger(yearNumber) && yearNumber >= 1880 && yearNumber <= CURRENT_YEAR + 5);

  const saveManual = async () => {
    if (!title.trim() || !yearValid) return;
    setApplying(true);
    if (kind === 'movie') await renameMovie(record as MovieRecord, title.trim(), yearNumber);
    else await renameSeries(record as SeriesRecord, title.trim(), yearNumber);
    await reload();
    onClose();
  };

  const filesLabel = `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`;

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="editor" ref={ref as never} role="dialog" aria-label={`Edit ${noun} details`}>
        {record.backdropUrl && (
          <div className="editor__backdrop" style={{ backgroundImage: `url(${record.backdropUrl})` }} />
        )}

        <div className="editor__sheet">
          <header className="editor__head">
            <div>
              <p className="editor__eyebrow">{kind === 'movie' ? 'Movie' : 'TV show'}</p>
              <h1 className="editor__title">Edit details</h1>
            </div>
            <div className="row">
              <Chip label="Match on TMDB" active={mode === 'search'} onPress={() => setMode('search')} />
              <Chip label="Enter manually" active={mode === 'manual'} onPress={() => setMode('manual')} />
            </div>
          </header>

          <div className="editor__body">
            <aside className="editor__current">
              <p className="editor__label">Currently shown as</p>
              {record.posterUrl ? (
                <img className="editor__poster" src={record.posterUrl} alt="" />
              ) : (
                <div className="editor__poster editor__poster--empty">No art</div>
              )}
              <h2 className="editor__current-title">{record.title}</h2>
              <p className="editor__current-meta">
                {[
                  record.year ? String(record.year) : 'Year unknown',
                  record.tmdbId ? `TMDB #${record.tmdbId}` : 'Not matched',
                ].join(' · ')}
              </p>
              <div className="editor__badges">
                <span className="tag">{filesLabel}</span>
                {record.locked && <span className="tag tag--accent">Set by you</span>}
              </div>
              {fileName && (
                <>
                  <p className="editor__label editor__label--spaced">On disk</p>
                  <p className="editor__file">{fileName}</p>
                </>
              )}
            </aside>

            <section className="editor__work">
              {mode === 'search' ? (
                <>
                  <div className="editor__search">
                    <Field
                      focusKey={SEARCH_FIELD_KEY}
                      label={`${kind === 'movie' ? 'Movie' : 'Show'} title`}
                      value={query}
                      onChange={setQuery}
                      hint="Results refresh as you type. Try the original-language title if nothing fits."
                    />
                    <Field
                      label="Year"
                      type="number"
                      placeholder="Any"
                      value={year}
                      onChange={setYear}
                      hint={yearValid ? 'Ranks matches; never hides them.' : 'Enter a year between 1880 and today.'}
                    />
                  </div>

                  <div className="row editor__quick">
                    {fileTitle && fileTitle !== query && (
                      <Chip label={`Use file name: ${fileTitle}`} onPress={() => setQuery(fileTitle)} />
                    )}
                    {year !== '' && <Chip label="Clear year" onPress={() => setYear('')} />}
                  </div>

                  {!hasTmdbKey() ? (
                    <div className="notice notice--error">
                      <strong>Online search unavailable</strong>
                      <span>This build has no TMDB access. Type the title in yourself, or add a key in Settings › Metadata › Advanced.</span>
                      <Button onPress={() => setMode('manual')}>Enter manually</Button>
                    </div>
                  ) : (
                    <>
                      <div className="editor__results-head">
                        <span className="editor__label">
                          {busy
                            ? 'Searching TMDB…'
                            : results.length
                              ? `${results.length} match${results.length === 1 ? '' : 'es'}${searched ? ` for “${searched}”` : ''}`
                              : 'Results'}
                        </span>
                        {results.length > 0 && <span className="editor__hint-inline">OK previews the change</span>}
                      </div>

                      {error && (
                        <div className="notice notice--error">
                          <strong>Search failed</strong>
                          <span>{error}</span>
                          <Button onPress={() => void runSearch(query, year)}>Try again</Button>
                        </div>
                      )}

                      {busy && results.length === 0 && <Skeletons />}

                      {!busy && !error && results.length === 0 && (
                        <div className="notice">
                          <strong>Nothing found</strong>
                          <span>Shorten the title, clear the year, or switch to “Enter manually” for home videos.</span>
                        </div>
                      )}

                      {results.length > 0 && (
                        <div className={['matches', busy ? 'matches--stale' : ''].filter(Boolean).join(' ')}>
                          {results.map((candidate) => (
                            <MatchCard
                              key={candidate.tmdbId}
                              candidate={candidate}
                              current={candidate.tmdbId === record.tmdbId}
                              onPress={() => setPending(candidate)}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="notice">
                    <strong>For anything TMDB does not know</strong>
                    <span>Home videos, fan films, recordings. Artwork and cast stay exactly as they are.</span>
                  </div>

                  <div className="editor__search">
                    <Field label="Title" value={title} onChange={setTitle} hint="Shown everywhere in the library." />
                    <Field
                      label="Year"
                      type="number"
                      placeholder="Optional"
                      value={year}
                      onChange={setYear}
                      hint={yearValid ? 'Leave empty if it does not apply.' : 'Enter a year between 1880 and today.'}
                    />
                  </div>

                  <p className="editor__label editor__label--spaced">Preview</p>
                  <div className="editor__preview">
                    {record.posterUrl ? (
                      <img className="editor__preview-poster" src={record.posterUrl} alt="" />
                    ) : (
                      <div className="editor__preview-poster editor__poster--empty">No art</div>
                    )}
                    <div>
                      <div className="editor__preview-title">{title.trim() || 'Untitled'}</div>
                      <div className="editor__preview-meta">{yearNumber ? String(yearNumber) : 'No year'}</div>
                    </div>
                  </div>

                  {(!title.trim() || !yearValid) && (
                    <p className="status status--error">
                      {!title.trim() ? '✕ A title is required.' : '✕ That year does not look right.'}
                    </p>
                  )}

                  <div className="row editor__actions">
                    <Button variant="primary" onPress={() => void saveManual()}>
                      ✓ Save title
                    </Button>
                    <Button onPress={onClose}>Cancel</Button>
                  </div>
                </>
              )}
            </section>
          </div>

          <footer className="editor__foot">
            <span className="editor__key">
              <kbd>OK</kbd> Select
            </span>
            <span className="editor__key">
              <kbd>Back</kbd> {pending ? 'Keep current' : 'Close'}
            </span>
            <span className="editor__key editor__key--note">Manual edits survive a full rescan.</span>
          </footer>
        </div>

        {pending && (
          <div className="confirm">
            <div className="confirm__card">
              <h2 className="confirm__title">
                {pending.tmdbId === record.tmdbId ? 'Refresh this match?' : `Use this ${noun}?`}
              </h2>
              <p className="confirm__text">
                Title, artwork, cast and {kind === 'movie' ? 'runtime' : 'episode titles'} get replaced for{' '}
                <strong>{filesLabel}</strong>. Playback progress is kept.
              </p>

              <div className="confirm__diff">
                <div className="confirm__side">
                  <span className="editor__label">From</span>
                  {record.posterUrl ? (
                    <img className="confirm__poster" src={record.posterUrl} alt="" />
                  ) : (
                    <div className="confirm__poster editor__poster--empty">No art</div>
                  )}
                  <div className="confirm__name">{record.title}</div>
                  <div className="confirm__meta">{record.year ?? '—'}</div>
                </div>
                <div className="confirm__arrow">→</div>
                <div className="confirm__side">
                  <span className="editor__label">To</span>
                  {pending.posterUrl ? (
                    <img className="confirm__poster" src={pending.posterUrl} alt="" />
                  ) : (
                    <div className="confirm__poster editor__poster--empty">No art</div>
                  )}
                  <div className="confirm__name">{pending.title}</div>
                  <div className="confirm__meta">{pending.year ?? '—'}</div>
                </div>
              </div>

              <div className="row confirm__actions">
                <Button focusKey={CONFIRM_KEY} variant="primary" onPress={() => void apply(pending)}>
                  ✓ Apply
                </Button>
                <Button onPress={() => setPending(undefined)}>← Keep current</Button>
              </div>
            </div>
          </div>
        )}

        {applying && (
          <div className="confirm confirm--busy">
            <div className="confirm__card confirm__card--busy">
              <div className="spinner" />
              <p className="confirm__title">Updating library…</p>
              <p className="confirm__text">Fetching metadata and repointing {filesLabel}.</p>
            </div>
          </div>
        )}
      </div>
    </FocusContext.Provider>
  );
}
