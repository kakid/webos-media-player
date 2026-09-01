/**
 * Manual metadata correction: repoint a movie/series at a different TMDB
 * entry, or drop back to the file name when TMDB has nothing sensible.
 *
 * Anything touched here is marked `locked` so a "full rescan" does not
 * silently undo the user's choice.
 */

import type { MovieRecord, SeriesRecord, VideoRecord } from '../types';
import {
  deleteMovie,
  deleteSeries,
  putMovie,
  putSeries,
  putVideos,
  videosByMovie,
  videosBySeries,
} from './db';
import { getMovie, getSeason, getSeries, sortableTitle, stillUrl } from '../metadata/tmdb';

/** Repoints every file of `currentId` at `tmdbId`. Returns the new record id. */
export async function rematchMovie(currentId: string, tmdbId: number): Promise<string> {
  const movie = await getMovie(tmdbId);
  await putMovie({ ...movie, locked: true });

  const videos = await videosByMovie(currentId);
  await putVideos(
    videos.map((video) => ({
      ...video,
      movieId: movie.id,
      scrapeState: 'ok' as const,
      locked: true,
    })),
  );

  if (movie.id !== currentId) await deleteMovie(currentId);
  return movie.id;
}

/** Same for a show; episode titles and stills are refreshed for the seasons on disk. */
export async function rematchSeries(currentId: string, tmdbId: number): Promise<string> {
  const series = await getSeries(tmdbId);
  await putSeries({ ...series, locked: true });

  const videos = await videosBySeries(currentId);
  const seasons = [...new Set(videos.map((video) => video.seasonNumber ?? 1))];

  const episodes = new Map<number, Awaited<ReturnType<typeof getSeason>>>();
  for (const number of seasons) {
    try {
      episodes.set(number, await getSeason(tmdbId, number));
    } catch {
      episodes.set(number, []);
    }
  }

  await putVideos(
    videos.map((video) => {
      const episode = episodes
        .get(video.seasonNumber ?? 1)
        ?.find((candidate) => candidate.episode_number === video.episodeNumber);
      return {
        ...video,
        seriesId: series.id,
        scrapeState: 'ok' as const,
        locked: true,
        episodeTitle: episode?.name ?? video.episodeTitle,
        episodeOverview: episode?.overview ?? video.episodeOverview,
        episodeStillUrl: stillUrl(episode?.still_path) ?? video.episodeStillUrl,
        airDate: episode?.air_date ?? video.airDate,
      };
    }),
  );

  if (series.id !== currentId) await deleteSeries(currentId);
  return series.id;
}

/** Overrides the title/year TMDB returned without changing the match. */
export async function renameMovie(movie: MovieRecord, title: string, year?: number): Promise<void> {
  await putMovie({ ...movie, title, sortTitle: sortableTitle(title), year, locked: true, updatedAt: Date.now() });
  await lockVideos(await videosByMovie(movie.id));
}

export async function renameSeries(series: SeriesRecord, title: string, year?: number): Promise<void> {
  await putSeries({ ...series, title, sortTitle: sortableTitle(title), year, locked: true, updatedAt: Date.now() });
  await lockVideos(await videosBySeries(series.id));
}

function lockVideos(videos: VideoRecord[]): Promise<void> {
  return putVideos(videos.map((video) => ({ ...video, locked: true })));
}
