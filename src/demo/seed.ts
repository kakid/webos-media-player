/**
 * Fills the library with the demo catalogue on first launch, so the GitHub
 * Pages build has something to browse without a media server. Only the demo
 * build imports this file.
 */

import type { MovieRecord, ProgressRecord, SeriesRecord, VideoRecord } from '../types';
import { allVideos, clearLibrary, putMovie, putSeries, putVideos, saveProgress } from '../library/db';
import { sortableTitle } from '../metadata/tmdb';
import { DEMO_LOOSE_FILES, DEMO_MOVIES, DEMO_SERIES, frameUrl, streamUrl, type CommonsMedia } from './catalog';
import { posterDataUri } from './posters';

export const DEMO_SOURCE_ID = 'demo';

/** Bump when the catalogue changes, so returning visitors get the new one. */
const SEED_VERSION = '1';
const SEED_MARKER = 'deck.demo.seed';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

function video(slug: string, fileName: string, path: string, media: CommonsMedia, addedAt: number, codec = 'VP9'): VideoRecord {
  return {
    id: `${DEMO_SOURCE_ID}:${slug}`,
    sourceId: DEMO_SOURCE_ID,
    sourceItemId: slug,
    url: streamUrl(media),
    fileName,
    path,
    sizeBytes: media.sizeBytes,
    durationMs: media.durationSec * 1000,
    addedAt,
    kind: 'unknown',
    scrapeState: 'ok',
    tech: { resolution: media.resolution, source: 'WEB', videoCodec: codec, audioCodec: 'Opus' },
  };
}

function build(now: number) {
  const movies: MovieRecord[] = [];
  const series: SeriesRecord[] = [];
  const videos: VideoRecord[] = [];

  // Newest releases count as the most recently added, like a library grown over time.
  const byAge = [...DEMO_MOVIES].sort((a, b) => b.year - a.year);
  byAge.forEach((movie, rank) => {
    const id = `${DEMO_SOURCE_ID}:movie:${movie.slug}`;
    movies.push({
      id,
      title: movie.title,
      sortTitle: sortableTitle(movie.title),
      year: movie.year,
      releaseDate: movie.releaseDate,
      overview: movie.overview,
      tagline: movie.tagline,
      posterUrl: posterDataUri({ title: movie.title, year: movie.year, kicker: 'Blender open movie', style: movie.poster }),
      backdropUrl: frameUrl(movie.files[0].media, 1280),
      genres: movie.genres,
      rating: movie.rating,
      runtimeMin: Math.max(1, Math.round(movie.files[0].media.durationSec / 60)),
      cast: movie.cast,
      directors: movie.directors,
      studios: ['Blender Studio'],
      // Shown in the facts row, so the attribution travels with the film inside the app.
      certification: movie.files[0].media.license,
      collectionId: movie.collection?.id,
      collectionName: movie.collection?.name,
      updatedAt: now,
    });

    movie.files.forEach((file, index) => {
      const slug = movie.files.length > 1 ? `${movie.slug}-${index + 1}` : movie.slug;
      const record = video(
        slug,
        file.fileName,
        `/Movies/${movie.title} (${movie.year})/${file.fileName}`,
        file.media,
        now - (rank + 2) * DAY - index * HOUR,
        file.codec,
      );
      record.kind = 'movie';
      record.movieId = id;
      videos.push(record);
    });
  });

  for (const show of DEMO_SERIES) {
    const id = `${DEMO_SOURCE_ID}:tv:${show.slug}`;
    series.push({
      id,
      title: show.title,
      sortTitle: sortableTitle(show.title),
      year: show.year,
      overview: show.overview,
      posterUrl: posterDataUri({ title: show.title, year: show.year, kicker: 'Blender series', style: show.poster }),
      backdropUrl: frameUrl(show.backdrop, 1280),
      genres: show.genres,
      rating: show.rating,
      cast: [],
      creators: show.creators,
      networks: ['Blender Studio'],
      status: show.status,
      seasons: show.seasons.map((season) => ({
        number: season.number,
        name: `Season ${season.number}`,
        airDate: season.airDate,
        episodeCount: season.episodes.length,
      })),
      updatedAt: now,
    });

    for (const season of show.seasons) {
      for (const episode of season.episodes) {
        const code = `s${String(season.number).padStart(2, '0')}e${String(episode.number).padStart(2, '0')}`;
        const record = video(
          `${show.slug}-${code}`,
          episode.fileName,
          `/TV/${show.title}/Season ${season.number}/${episode.fileName}`,
          episode.media,
          now - DAY - episode.number * HOUR,
        );
        Object.assign(record, {
          kind: 'episode',
          seriesId: id,
          seasonNumber: season.number,
          episodeNumber: episode.number,
          episodeTitle: episode.title,
          episodeOverview: episode.overview,
          episodeStillUrl: frameUrl(episode.media, 960),
          airDate: episode.airDate,
        } satisfies Partial<VideoRecord>);
        videos.push(record);
      }
    }
  }

  // Unmatched files are old downloads, so the posters lead "Recently added".
  DEMO_LOOSE_FILES.forEach((file, index) => {
    const record = video(file.slug, file.fileName, `/Downloads/${file.fileName}`, file.media, now - (40 + index) * DAY, 'Theora');
    record.guessedTitle = file.guessedTitle;
    record.guessedYear = file.guessedYear;
    record.scrapeState = 'failed';
    videos.push(record);
  });

  return { movies, series, videos };
}

/** A little viewing history, so "Continue watching" and the watched marks have something to show. */
function history(videos: VideoRecord[], now: number): ProgressRecord[] {
  const durationOf = (id: string) => videos.find((v) => v.id === `${DEMO_SOURCE_ID}:${id}`)?.durationMs ?? 0;
  const entry = (id: string, fraction: number, ago: number): ProgressRecord => ({
    videoId: `${DEMO_SOURCE_ID}:${id}`,
    positionMs: fraction >= 1 ? 0 : Math.round(durationOf(id) * fraction),
    durationMs: durationOf(id),
    finished: fraction >= 1,
    updatedAt: now - ago,
  });

  return [
    entry('sintel', 0.42, 2 * HOUR),
    entry('caminandes-s01e02', 0.35, 26 * HOUR),
    entry('spring', 0.2, 3 * DAY),
    entry('caminandes-s01e01', 1, 27 * HOUR),
    entry('big-buck-bunny', 1, 5 * DAY),
    entry('elephants-dream', 1, 8 * DAY),
  ];
}

export async function seedDemoLibrary(): Promise<void> {
  const seeded = localStorage.getItem(SEED_MARKER) === SEED_VERSION;
  // Clearing the library from Settings brings the catalogue back on the next visit.
  if (seeded && (await allVideos()).length > 0) return;

  const now = Date.now();
  const { movies, series, videos } = build(now);

  await clearLibrary();
  await putVideos(videos);
  await Promise.all([...movies.map(putMovie), ...series.map(putSeries)]);
  if (!seeded) await Promise.all(history(videos, now).map(saveProgress));

  localStorage.setItem(SEED_MARKER, SEED_VERSION);
}
