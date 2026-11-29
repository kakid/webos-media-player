/**
 * Rescans rebuild every record from what the source reports. These rules
 * decide what of the stored record survives, so a scan never undoes scraping
 * or a manual fix.
 */

import type { VideoRecord } from '../types';

/** True when the file still parses to the same title the stored match was made for. */
function sameGuess(a: VideoRecord, b: VideoRecord): boolean {
  return (
    a.kind === b.kind &&
    a.guessedTitle === b.guessedTitle &&
    a.guessedYear === b.guessedYear &&
    a.seasonNumber === b.seasonNumber &&
    a.episodeNumber === b.episodeNumber
  );
}

export function mergeVideoRecord(stored: VideoRecord | undefined, fresh: VideoRecord): VideoRecord {
  if (!stored) return fresh;

  // Where the file lives and what it is can change between scans; when it
  // first appeared cannot.
  const file = {
    url: fresh.url,
    fileName: fresh.fileName,
    path: fresh.path,
    sizeBytes: fresh.sizeBytes ?? stored.sizeBytes,
    tech: fresh.tech,
    addedAt: stored.addedAt,
  };

  // A hand-picked match outranks anything the source or the scraper says.
  if (stored.locked) return { ...stored, ...file, durationMs: stored.durationMs ?? fresh.durationMs };

  // The source scraped it itself (Jellyfin), so its current answer is authoritative.
  if (fresh.scrapeState === 'ok') return { ...fresh, addedAt: stored.addedAt };

  // Renamed into something else: match it again from scratch.
  if (!sameGuess(stored, fresh)) return { ...fresh, addedAt: stored.addedAt };

  return {
    ...fresh,
    addedAt: stored.addedAt,
    durationMs: fresh.durationMs ?? stored.durationMs,
    scrapeState: stored.scrapeState,
    movieId: stored.movieId,
    seriesId: stored.seriesId,
    episodeTitle: fresh.episodeTitle ?? stored.episodeTitle,
    episodeOverview: fresh.episodeOverview ?? stored.episodeOverview,
    episodeStillUrl: fresh.episodeStillUrl ?? stored.episodeStillUrl,
    airDate: stored.airDate,
  };
}
