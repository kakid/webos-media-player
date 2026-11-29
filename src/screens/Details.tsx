import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Chip, scrollIntoView } from '../components/ui';
import { FixMatch } from '../components/FixMatch';
import { rememberFocus } from '../components/focusMemory';
import { useLibrary, useLibraryData } from '../library/store';
import { useSettings } from '../library/settings';
import { matchDoubt } from '../library/match';
import { episodesOf, filesOfMovie, nextEpisode, pad, seasonNumbersOf } from '../library/grouping';
import { formatRuntime, formatSize } from '../utils/format';
import type { MovieRecord, Person, SeriesRecord, VideoRecord } from '../types';

function CastRow({ cast }: { cast: Person[] }) {
  if (cast.length === 0) return null;
  return (
    <section className="details__section">
      <h2 className="details__section-title">Cast</h2>
      <div className="credits">
        {cast.map((person) => (
          <div className="credit" key={`${person.name}-${person.role ?? ''}`}>
            {person.profileUrl ? (
              <img className="credit__photo" src={person.profileUrl} alt="" loading="lazy" />
            ) : (
              <div className="credit__photo" />
            )}
            <div className="credit__name">{person.name}</div>
            {person.role && <div className="credit__role">{person.role}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Facts({ items }: { items: Array<string | undefined> }) {
  const visible = items.filter(Boolean) as string[];
  if (visible.length === 0) return null;
  return (
    <div className="details__facts">
      {visible.map((item, index) => (
        <span key={item + index} className="details__fact">
          {item}
        </span>
      ))}
    </div>
  );
}

function techLine(video?: VideoRecord): string | undefined {
  if (!video) return undefined;
  const parts = [
    video.tech.resolution,
    video.tech.hdr,
    video.tech.videoCodec,
    video.tech.audioCodec,
    formatSize(video.sizeBytes),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/** The file behind the entry, so a wrong poster can be traced back to its source. */
function FileLine({ video, others = 0 }: { video?: VideoRecord; others?: number }) {
  if (!video) return null;
  return (
    <div className="details__file">
      <span className="details__file-label">File</span>
      <span className="details__file-name" title={video.path}>
        {video.fileName}
      </span>
      {others > 0 && <span className="details__file-more">+{others} more</span>}
    </div>
  );
}

/** Shown when the file name and the matched title disagree; opens the editor. */
function MatchNotice({ reason, onFix }: { reason: string; onFix: () => void }) {
  const { ref, focused } = useFocusable({
    onEnterPress: onFix,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <div
      ref={ref as never}
      className={['notice', focused ? 'notice--focused' : ''].filter(Boolean).join(' ')}
      onClick={onFix}
    >
      <span className="notice__icon">⚠</span>
      <span className="notice__body">
        <span className="notice__title">Is this the right title?</span>
        <span className="notice__text">{reason} Press OK to pick the correct one.</span>
      </span>
    </div>
  );
}

export function MovieDetails() {
  const { id = '' } = useParams();
  const movieId = decodeURIComponent(id);
  const movie = useLibrary((state) => state.movies.get(movieId));

  // Guard before any focus hook runs, so we never register a node-less focusable.
  if (!movie) return <div className="empty">This movie is no longer in the library.</div>;
  return <MovieDetailsView movie={movie} />;
}

function MovieDetailsView({ movie }: { movie: MovieRecord }) {
  const navigate = useNavigate();
  const data = useLibraryData();
  const markWatched = useLibrary((state) => state.markWatched);
  const showFileNames = useSettings((state) => state.showFileNames);

  const files = useMemo(() => filesOfMovie(data, movie.id), [data, movie.id]);
  const primary = files[0];
  const progress = primary ? data.progress.get(primary.id) : undefined;
  const doubt = useMemo(() => matchDoubt(movie, primary), [movie, primary]);

  const [fixing, setFixing] = useState(false);

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  // The panel steals focus while open; hand it back when it closes.
  useEffect(() => {
    if (fixing) return;
    const timer = window.setTimeout(() => setFocus('SCREEN'), 60);
    return () => window.clearTimeout(timer);
  }, [fixing]);

  const resumeAt = progress && !progress.finished && progress.positionMs > 30_000 ? progress.positionMs : 0;

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="details">
        {movie.backdropUrl && (
          <div className="details__backdrop" style={{ backgroundImage: `url("${encodeURI(movie.backdropUrl)}")` }} />
        )}
        <div className="details__scrim" />

        <div className="details__scroll" ref={ref as never}>
          <div className="details__hero">
            {movie.posterUrl && (
              <img className="details__poster" src={movie.posterUrl} alt="" />
            )}

            <div className="details__info">
              {movie.logoUrl ? (
                <img className="details__logo" src={movie.logoUrl} alt={movie.title} />
              ) : (
                <h1 className="details__title">{movie.title}</h1>
              )}

              {movie.tagline && <p className="details__tagline">{movie.tagline}</p>}

              <Facts
                items={[
                  movie.year ? String(movie.year) : undefined,
                  formatRuntime(movie.runtimeMin),
                  movie.rating ? `★ ${movie.rating.toFixed(1)}` : undefined,
                  movie.certification,
                  movie.genres.slice(0, 3).join(', ') || undefined,
                ]}
              />

              {movie.overview && <p className="details__overview">{movie.overview}</p>}

              <div className="details__actions">
                <Button
                  variant="primary"
                  onPress={() =>
                    primary && navigate(`/play/${encodeURIComponent(primary.id)}${resumeAt ? '?resume=1' : ''}`)
                  }
                >
                  ▶ {resumeAt ? 'Resume' : 'Play'}
                </Button>
                {resumeAt > 0 && (
                  <Button onPress={() => primary && navigate(`/play/${encodeURIComponent(primary.id)}`)}>
                    ↺ Play from start
                  </Button>
                )}
                <Button
                  onPress={() => primary && void markWatched(primary.id, !progress?.finished)}
                >
                  {progress?.finished ? '✓ Watched' : '○ Mark watched'}
                </Button>
                <Button onPress={() => setFixing(true)}>✎ Edit details</Button>
                <Button onPress={() => navigate(-1)}>← Back</Button>
              </div>

              {doubt && <MatchNotice reason={doubt} onFix={() => setFixing(true)} />}

              <Facts
                items={[
                  techLine(primary),
                  movie.directors.length ? `Directed by ${movie.directors.join(', ')}` : undefined,
                  movie.studios.length ? movie.studios.join(', ') : undefined,
                ]}
              />

              {(showFileNames || !!doubt) && <FileLine video={primary} others={files.length - 1} />}

              {files.length > 1 && (
                <section className="details__section">
                  <h2 className="details__section-title">{files.length} versions</h2>
                  <div className="row">
                    {files.map((file) => (
                      <Chip
                        key={file.id}
                        label={`${file.tech.resolution ?? '?'} · ${formatSize(file.sizeBytes) ?? file.fileName}`}
                        onPress={() => navigate(`/play/${encodeURIComponent(file.id)}`)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>

          <CastRow cast={movie.cast} />
        </div>

        {fixing && (
          <FixMatch
            record={movie}
            kind="movie"
            fileTitle={primary?.guessedTitle}
            fileName={primary?.fileName}
            fileCount={files.length}
            onClose={() => setFixing(false)}
            onApplied={(id) => {
              setFixing(false);
              navigate(`/movie/${encodeURIComponent(id)}`, { replace: true });
            }}
          />
        )}
      </div>
    </FocusContext.Provider>
  );
}

function EpisodeRow({
  video,
  watched,
  progressPct,
  showFileName,
  onPress,
}: {
  video: VideoRecord;
  watched: boolean;
  progressPct?: number;
  showFileName: boolean;
  onPress: () => void;
}) {
  const focusKey = `EP:${video.id}`;
  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: onPress,
    onFocus: ({ node }) => {
      scrollIntoView(node as HTMLElement);
      rememberFocus(focusKey);
    },
  });

  return (
    <div
      ref={ref as never}
      className={['episode', focused ? 'episode--focused' : '', watched ? 'episode--watched' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onPress}
    >
      {video.episodeStillUrl ? (
        <img className="episode__still" src={video.episodeStillUrl} alt="" loading="lazy" />
      ) : (
        <div className="episode__still" />
      )}

      <div className="episode__body">
        <div className="episode__title">
          {video.episodeNumber ?? '?'}. {video.episodeTitle ?? video.fileName}
        </div>
        <div className="episode__meta">
          {[
            video.airDate,
            video.tech.resolution,
            formatSize(video.sizeBytes),
            watched ? 'Watched' : progressPct ? `${Math.round(progressPct)}% watched` : undefined,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {video.episodeOverview && <p className="episode__overview">{video.episodeOverview}</p>}
        {showFileName && <div className="episode__file">{video.fileName}</div>}
      </div>
    </div>
  );
}

/**
 * The season each show was left on, so coming back from an episode of season 3
 * shows season 3 again — with that episode still there to take focus.
 */
const seasonShown = new Map<string, number>();

export function SeriesDetails() {
  const { id = '' } = useParams();
  const seriesId = decodeURIComponent(id);
  const show = useLibrary((state) => state.series.get(seriesId));

  if (!show) return <div className="empty">This show is no longer in the library.</div>;
  return <SeriesDetailsView show={show} />;
}

function SeriesDetailsView({ show }: { show: SeriesRecord }) {
  const navigate = useNavigate();
  const data = useLibraryData();
  const seriesId = show.id;
  const showFileNames = useSettings((state) => state.showFileNames);

  const seasons = useMemo(() => seasonNumbersOf(data, seriesId), [data, seriesId]);
  const [season, pickSeason] = useState<number | undefined>(() => seasonShown.get(seriesId));
  const setSeason = (number: number) => {
    seasonShown.set(seriesId, number);
    pickSeason(number);
  };
  const activeSeason = season !== undefined && seasons.includes(season) ? season : seasons[0];
  const episodes = useMemo(() => episodesOf(data, seriesId, activeSeason), [data, seriesId, activeSeason]);
  const next = useMemo(() => nextEpisode(data, seriesId), [data, seriesId]);
  const seriesFileCount = useMemo(
    () => data.videos.filter((video) => video.seriesId === seriesId).length,
    [data.videos, seriesId],
  );
  const doubt = useMemo(() => matchDoubt(show, episodes[0]), [show, episodes]);

  const [fixing, setFixing] = useState(false);

  const { ref, focusKey } = useFocusable({ focusKey: 'SCREEN', trackChildren: true, saveLastFocusedChild: true });

  useEffect(() => {
    if (fixing) return;
    const timer = window.setTimeout(() => setFocus('SCREEN'), 60);
    return () => window.clearTimeout(timer);
  }, [fixing]);

  const seasonMeta = show.seasons.find((s) => s.number === activeSeason);

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="details">
        {show.backdropUrl && (
          <div className="details__backdrop" style={{ backgroundImage: `url("${encodeURI(show.backdropUrl)}")` }} />
        )}
        <div className="details__scrim" />

        <div className="details__scroll" ref={ref as never}>
          <div className="details__hero">
            {(seasonMeta?.posterUrl ?? show.posterUrl) && (
              <img className="details__poster" src={seasonMeta?.posterUrl ?? show.posterUrl} alt="" />
            )}

            <div className="details__info">
              {show.logoUrl ? (
                <img className="details__logo" src={show.logoUrl} alt={show.title} />
              ) : (
                <h1 className="details__title">{show.title}</h1>
              )}

              <Facts
                items={[
                  show.year ? String(show.year) : undefined,
                  show.status,
                  show.rating ? `★ ${show.rating.toFixed(1)}` : undefined,
                  `${seasons.length} season${seasons.length > 1 ? 's' : ''}`,
                  show.genres.slice(0, 3).join(', ') || undefined,
                  show.networks.join(', ') || undefined,
                ]}
              />

              {(seasonMeta?.overview || show.overview) && (
                <p className="details__overview">{seasonMeta?.overview || show.overview}</p>
              )}

              <div className="details__actions">
                {next && (
                  <Button variant="primary" onPress={() => navigate(`/play/${encodeURIComponent(next.id)}?resume=1`)}>
                    ▶ Play S{pad(next.seasonNumber)}E{pad(next.episodeNumber)}
                  </Button>
                )}
                <Button onPress={() => setFixing(true)}>✎ Edit details</Button>
                <Button onPress={() => navigate(-1)}>← Back</Button>
              </div>

              {doubt && <MatchNotice reason={doubt} onFix={() => setFixing(true)} />}

              {(showFileNames || !!doubt) && (
                <FileLine video={episodes[0]} others={Math.max(seriesFileCount - 1, 0)} />
              )}

              {seasons.length > 1 && (
                <div className="toolbar">
                  {seasons.map((number) => (
                    <Chip
                      key={number}
                      label={number === 0 ? 'Specials' : `Season ${number}`}
                      active={number === activeSeason}
                      onPress={() => setSeason(number)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          <section className="details__section">
            <h2 className="details__section-title">
              {activeSeason === 0 ? 'Specials' : `Season ${activeSeason}`} · {episodes.length} episodes
            </h2>
            {episodes.map((episode) => {
              const progress = data.progress.get(episode.id);
              return (
                <EpisodeRow
                  key={episode.id}
                  video={episode}
                  watched={progress?.finished === true}
                  showFileName={showFileNames}
                  progressPct={
                    progress && !progress.finished && progress.durationMs
                      ? (progress.positionMs / progress.durationMs) * 100
                      : undefined
                  }
                  onPress={() => navigate(`/play/${encodeURIComponent(episode.id)}?resume=1`)}
                />
              );
            })}
          </section>

          <CastRow cast={show.cast} />
        </div>

        {fixing && (
          <FixMatch
            record={show}
            kind="tv"
            fileTitle={episodes[0]?.guessedTitle}
            fileName={episodes[0]?.fileName}
            fileCount={seriesFileCount}
            onClose={() => setFixing(false)}
            onApplied={(id) => {
              setFixing(false);
              navigate(`/series/${encodeURIComponent(id)}`, { replace: true });
            }}
          />
        )}
      </div>
    </FocusContext.Provider>
  );
}
