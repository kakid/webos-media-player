/** Shared domain model for the library. */

export type VideoKind = 'movie' | 'episode' | 'unknown';

export type ScrapeState = 'pending' | 'ok' | 'failed' | 'skipped';

/** Technical flags parsed from the filename or reported by the source. */
export interface TechFlags {
  resolution?: '480p' | '576p' | '720p' | '1080p' | '2160p';
  source?: string; // BluRay, WEB-DL, HDTV...
  videoCodec?: string; // x264, HEVC, AV1...
  audioCodec?: string; // DTS, AC3, TrueHD, EAC3...
  hdr?: 'HDR' | 'HDR10+' | 'DV';
  releaseGroup?: string;
  language?: string;
}

/** A single playable file, the atom of the library. */
export interface VideoRecord {
  id: string; // `${sourceId}:${sourceItemId}`
  sourceId: string;
  sourceItemId: string;
  url: string;
  fileName: string;
  path: string;
  sizeBytes?: number;
  durationMs?: number;
  addedAt: number;
  kind: VideoKind;
  scrapeState: ScrapeState;
  tech: TechFlags;

  /** Set when kind === 'movie'. */
  movieId?: string;

  /** Set when kind === 'episode'. */
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  episodeOverview?: string;
  episodeStillUrl?: string;
  airDate?: string;

  /** Fallback display title when nothing was scraped. */
  guessedTitle?: string;
  guessedYear?: number;

  /** Set when the user picked the match by hand; rescans leave it alone. */
  locked?: boolean;
}

export interface Person {
  name: string;
  role?: string;
  profileUrl?: string;
}

export interface MovieRecord {
  id: string;
  tmdbId?: number;
  title: string;
  sortTitle: string;
  originalTitle?: string;
  year?: number;
  releaseDate?: string;
  overview?: string;
  tagline?: string;
  posterUrl?: string;
  backdropUrl?: string;
  logoUrl?: string;
  genres: string[];
  rating?: number; // 0-10
  runtimeMin?: number;
  cast: Person[];
  directors: string[];
  studios: string[];
  certification?: string;
  collectionId?: number;
  collectionName?: string;
  locked?: boolean;
  updatedAt: number;
}

export interface SeasonInfo {
  number: number;
  name?: string;
  overview?: string;
  posterUrl?: string;
  airDate?: string;
  episodeCount?: number;
}

export interface SeriesRecord {
  id: string;
  tmdbId?: number;
  title: string;
  sortTitle: string;
  originalTitle?: string;
  year?: number;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  logoUrl?: string;
  genres: string[];
  rating?: number;
  cast: Person[];
  creators: string[];
  networks: string[];
  status?: string;
  seasons: SeasonInfo[];
  locked?: boolean;
  updatedAt: number;
}

export interface ProgressRecord {
  videoId: string;
  positionMs: number;
  durationMs: number;
  finished: boolean;
  updatedAt: number;
}

/** Unified card used by every grid/row in the UI. */
export interface LibraryCard {
  id: string;
  type: 'movie' | 'series' | 'video' | 'episode';
  title: string;
  subtitle?: string;
  posterUrl?: string;
  backdropUrl?: string;
  /** Landscape artwork (episode still or backdrop) for 16:9 cards. */
  thumbUrl?: string;
  year?: number;
  /** ISO date (YYYY-MM-DD) when known, for date-accurate sorting. */
  releaseDate?: string;
  rating?: number;
  progressPct?: number;
  badge?: string;
  /** Number of unwatched episodes, for series cards. */
  unwatched?: number;
}

export type SortKey = 'title' | 'released' | 'added' | 'rating';

export type GroupBy = 'none' | 'genre' | 'decade' | 'year';

export interface LibraryFilter {
  genre?: string;
  year?: number;
  decade?: number;
  resolution?: string;
  unwatchedOnly?: boolean;
  search?: string;
}
