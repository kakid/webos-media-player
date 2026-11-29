/** Pure selectors that turn library records into the rows/grids the UI renders. */

import type {
  LibraryCard,
  LibraryFilter,
  MovieRecord,
  ProgressRecord,
  SeriesRecord,
  SortKey,
  VideoRecord,
} from '../types';

export interface LibraryData {
  videos: VideoRecord[];
  movies: Map<string, MovieRecord>;
  series: Map<string, SeriesRecord>;
  progress: Map<string, ProgressRecord>;
}

const pct = (progress?: ProgressRecord): number | undefined => {
  if (!progress || progress.finished || !progress.durationMs) return undefined;
  const value = (progress.positionMs / progress.durationMs) * 100;
  return value > 1 && value < 98 ? value : undefined;
};

const isWatched = (progress?: ProgressRecord) => progress?.finished === true;

function matches(filter: LibraryFilter, card: { genres: string[]; year?: number; title: string }): boolean {
  if (filter.genre && !card.genres.includes(filter.genre)) return false;
  if (filter.year && card.year !== filter.year) return false;
  if (filter.decade !== undefined) {
    if (card.year === undefined) return false;
    if (Math.floor(card.year / 10) * 10 !== filter.decade) return false;
  }
  if (filter.search) {
    const needle = filter.search.toLowerCase();
    if (!card.title.toLowerCase().includes(needle)) return false;
  }
  return true;
}

/** Sortable key that degrades to the year (then to nothing) when no exact date is known. */
function releaseKey(card: LibraryCard): string {
  if (card.releaseDate) return card.releaseDate;
  return card.year ? `${card.year}-00-00` : '';
}

/** A show's premiere = the air date of its earliest real season. */
function premiereDate(show: SeriesRecord): string | undefined {
  return show.seasons
    .filter((season) => season.number > 0 && season.airDate)
    .map((season) => season.airDate as string)
    .sort()[0];
}

function sortCards(cards: LibraryCard[], key: SortKey, addedAt: Map<string, number>): LibraryCard[] {
  const sorted = cards.slice();
  switch (key) {
    case 'released':
      sorted.sort((a, b) => releaseKey(b).localeCompare(releaseKey(a)) || a.title.localeCompare(b.title));
      break;
    case 'rating':
      sorted.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title));
      break;
    case 'added':
      sorted.sort((a, b) => (addedAt.get(b.id) ?? 0) - (addedAt.get(a.id) ?? 0));
      break;
    default:
      sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  }
  return sorted;
}

export function movieCards(data: LibraryData, filter: LibraryFilter = {}, sort: SortKey = 'title'): LibraryCard[] {
  const addedAt = new Map<string, number>();
  const cards = new Map<string, LibraryCard>();

  for (const video of data.videos) {
    if (video.kind !== 'movie' || !video.movieId) continue;
    const movie = data.movies.get(video.movieId);
    if (!movie) continue;

    const progress = data.progress.get(video.id);
    if (filter.unwatchedOnly && isWatched(progress)) continue;
    if (filter.resolution && video.tech.resolution !== filter.resolution) continue;
    if (!matches(filter, { genres: movie.genres, year: movie.year, title: movie.title })) continue;

    addedAt.set(movie.id, Math.max(addedAt.get(movie.id) ?? 0, video.addedAt));
    cards.set(movie.id, {
      id: movie.id,
      type: 'movie',
      title: movie.title,
      subtitle: movie.year ? String(movie.year) : undefined,
      posterUrl: movie.posterUrl,
      backdropUrl: movie.backdropUrl,
      year: movie.year,
      releaseDate: movie.releaseDate,
      rating: movie.rating,
      progressPct: pct(progress),
      badge: video.tech.resolution,
    });
  }
  return sortCards([...cards.values()], sort, addedAt);
}

export function seriesCards(data: LibraryData, filter: LibraryFilter = {}, sort: SortKey = 'title'): LibraryCard[] {
  const addedAt = new Map<string, number>();
  const episodeCount = new Map<string, number>();
  const unwatched = new Map<string, number>();
  const cards = new Map<string, LibraryCard>();

  for (const video of data.videos) {
    if (video.kind !== 'episode' || !video.seriesId) continue;
    const show = data.series.get(video.seriesId);
    if (!show) continue;
    if (!matches(filter, { genres: show.genres, year: show.year, title: show.title })) continue;
    if (filter.resolution && video.tech.resolution !== filter.resolution) continue;

    episodeCount.set(show.id, (episodeCount.get(show.id) ?? 0) + 1);
    if (!isWatched(data.progress.get(video.id))) {
      unwatched.set(show.id, (unwatched.get(show.id) ?? 0) + 1);
    }
    addedAt.set(show.id, Math.max(addedAt.get(show.id) ?? 0, video.addedAt));

    cards.set(show.id, {
      id: show.id,
      type: 'series',
      title: show.title,
      posterUrl: show.posterUrl,
      backdropUrl: show.backdropUrl,
      year: show.year,
      releaseDate: premiereDate(show),
      rating: show.rating,
    });
  }

  let list = [...cards.values()].map((card) => ({
    ...card,
    unwatched: unwatched.get(card.id) ?? 0,
    subtitle: `${episodeCount.get(card.id) ?? 0} episodes`,
  }));

  if (filter.unwatchedOnly) list = list.filter((card) => (card.unwatched ?? 0) > 0);
  return sortCards(list, sort, addedAt);
}

/** Files we could not attach to a movie or series — Nova's "All videos". */
export function unsortedCards(data: LibraryData, filter: LibraryFilter = {}, sort: SortKey = 'title'): LibraryCard[] {
  const addedAt = new Map<string, number>();
  const cards: LibraryCard[] = [];

  for (const video of data.videos) {
    if (video.movieId || video.seriesId) continue;
    const title = video.guessedTitle || video.fileName;
    if (filter.resolution && video.tech.resolution !== filter.resolution) continue;
    if (filter.unwatchedOnly && isWatched(data.progress.get(video.id))) continue;
    if (!matches(filter, { genres: [], year: video.guessedYear, title })) continue;

    addedAt.set(video.id, video.addedAt);
    cards.push({
      id: video.id,
      type: 'video',
      title,
      subtitle: video.fileName,
      year: video.guessedYear,
      progressPct: pct(data.progress.get(video.id)),
      badge: video.tech.resolution,
    });
  }
  return sortCards(cards, sort, addedAt);
}

export function continueWatching(data: LibraryData, limit = 20): LibraryCard[] {
  const inProgress = [...data.progress.values()]
    .filter((p) => !p.finished && p.positionMs > 30_000)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const cards: LibraryCard[] = [];
  for (const entry of inProgress) {
    const video = data.videos.find((v) => v.id === entry.videoId);
    if (!video) continue;
    cards.push(videoCard(data, video));
    if (cards.length >= limit) break;
  }
  return cards;
}

export function recentlyAdded(data: LibraryData, limit = 20): LibraryCard[] {
  const seen = new Set<string>();
  const cards: LibraryCard[] = [];

  for (const video of [...data.videos].sort((a, b) => b.addedAt - a.addedAt)) {
    const groupId = video.movieId ?? video.seriesId ?? video.id;
    if (seen.has(groupId)) continue;
    seen.add(groupId);

    if (video.movieId) {
      const movie = data.movies.get(video.movieId);
      if (movie) {
        cards.push({
          id: movie.id,
          type: 'movie',
          title: movie.title,
          subtitle: movie.year ? String(movie.year) : undefined,
          posterUrl: movie.posterUrl,
          backdropUrl: movie.backdropUrl,
          year: movie.year,
          rating: movie.rating,
        });
      }
    } else if (video.seriesId) {
      const show = data.series.get(video.seriesId);
      if (show) {
        cards.push({
          id: show.id,
          type: 'series',
          title: show.title,
          posterUrl: show.posterUrl,
          backdropUrl: show.backdropUrl,
          year: show.year,
          rating: show.rating,
        });
      }
    } else {
      cards.push(videoCard(data, video));
    }
    if (cards.length >= limit) break;
  }
  return cards;
}

/** Card for a single playable file, resolving artwork from its parent record. */
export function videoCard(data: LibraryData, video: VideoRecord): LibraryCard {
  const progress = data.progress.get(video.id);

  if (video.kind === 'episode' && video.seriesId) {
    const show = data.series.get(video.seriesId);
    return {
      id: video.id,
      type: 'episode',
      title: video.episodeTitle ?? `Episode ${video.episodeNumber ?? '?'}`,
      subtitle: `${show?.title ?? ''} · S${pad(video.seasonNumber)}E${pad(video.episodeNumber)}`.trim(),
      posterUrl: video.episodeStillUrl ?? show?.posterUrl,
      backdropUrl: show?.backdropUrl,
      thumbUrl: video.episodeStillUrl ?? show?.backdropUrl,
      progressPct: pct(progress),
      badge: video.tech.resolution,
    };
  }

  const movie = video.movieId ? data.movies.get(video.movieId) : undefined;
  return {
    id: video.id,
    type: 'video',
    title: movie?.title ?? video.guessedTitle ?? video.fileName,
    subtitle: movie?.year ? String(movie.year) : video.fileName,
    posterUrl: movie?.posterUrl,
    backdropUrl: movie?.backdropUrl,
    thumbUrl: movie?.backdropUrl,
    year: movie?.year ?? video.guessedYear,
    rating: movie?.rating,
    progressPct: pct(progress),
    badge: video.tech.resolution,
  };
}

export const pad = (value?: number) => String(value ?? 0).padStart(2, '0');

export function episodesOf(data: Pick<LibraryData, 'videos'>, seriesId: string, seasonNumber?: number): VideoRecord[] {
  return data.videos
    .filter((v) => v.seriesId === seriesId && (seasonNumber === undefined || v.seasonNumber === seasonNumber))
    .sort(
      (a, b) =>
        (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0) || (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0),
    );
}

export function seasonNumbersOf(data: LibraryData, seriesId: string): number[] {
  const numbers = new Set<number>();
  for (const video of data.videos) {
    if (video.seriesId === seriesId) numbers.add(video.seasonNumber ?? 1);
  }
  return [...numbers].sort((a, b) => a - b);
}

/** First unwatched episode, used by the series "Play" button. */
export function nextEpisode(data: LibraryData, seriesId: string): VideoRecord | undefined {
  const episodes = episodesOf(data, seriesId);
  return episodes.find((e) => !isWatched(data.progress.get(e.id))) ?? episodes[0];
}

export function filesOfMovie(data: LibraryData, movieId: string): VideoRecord[] {
  return data.videos.filter((v) => v.movieId === movieId).sort((a, b) => b.addedAt - a.addedAt);
}

export interface Facets {
  genres: string[];
  decades: number[];
  resolutions: string[];
}

export function facetsOf(data: LibraryData, scope: 'movies' | 'series' | 'all'): Facets {
  const genres = new Set<string>();
  const decades = new Set<number>();
  const resolutions = new Set<string>();

  for (const video of data.videos) {
    if (video.tech.resolution) resolutions.add(video.tech.resolution);

    if (scope !== 'series' && video.movieId) {
      const movie = data.movies.get(video.movieId);
      movie?.genres.forEach((g) => genres.add(g));
      if (movie?.year) decades.add(Math.floor(movie.year / 10) * 10);
    }
    if (scope !== 'movies' && video.seriesId) {
      const show = data.series.get(video.seriesId);
      show?.genres.forEach((g) => genres.add(g));
      if (show?.year) decades.add(Math.floor(show.year / 10) * 10);
    }
  }

  return {
    genres: [...genres].sort(),
    decades: [...decades].sort((a, b) => b - a),
    resolutions: [...resolutions].sort().reverse(),
  };
}

/**
 * Drops filter values the library no longer offers. Filters are remembered
 * across reloads, so a rescan could otherwise leave you staring at an empty
 * grid filtered by a genre that has since disappeared.
 */
export function pruneFilter(filter: LibraryFilter, facets: Facets): LibraryFilter {
  const staleGenre = filter.genre !== undefined && !facets.genres.includes(filter.genre);
  const staleDecade = filter.decade !== undefined && !facets.decades.includes(filter.decade);
  const staleResolution = filter.resolution !== undefined && !facets.resolutions.includes(filter.resolution);
  if (!staleGenre && !staleDecade && !staleResolution) return filter;

  return {
    ...filter,
    genre: staleGenre ? undefined : filter.genre,
    decade: staleDecade ? undefined : filter.decade,
    resolution: staleResolution ? undefined : filter.resolution,
  };
}

/** Movie collections (Star Wars, MCU…) become their own shelf on Home. */
export function collections(data: LibraryData): Array<{ name: string; cards: LibraryCard[] }> {
  const groups = new Map<string, { name: string; cards: LibraryCard[] }>();

  for (const movie of data.movies.values()) {
    if (!movie.collectionId || !movie.collectionName) continue;
    const key = String(movie.collectionId);
    const group = groups.get(key) ?? { name: movie.collectionName, cards: [] };
    group.cards.push({
      id: movie.id,
      type: 'movie',
      title: movie.title,
      subtitle: movie.year ? String(movie.year) : undefined,
      posterUrl: movie.posterUrl,
      year: movie.year,
      rating: movie.rating,
    });
    groups.set(key, group);
  }

  return [...groups.values()]
    .filter((group) => group.cards.length > 1)
    .map((group) => ({ ...group, cards: group.cards.sort((a, b) => (a.year ?? 0) - (b.year ?? 0)) }));
}
