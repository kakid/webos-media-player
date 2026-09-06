/**
 * "Did the scraper attach the right title?" heuristic. Compares what the file
 * name claims against the record TMDB returned, so an obviously wrong match can
 * be flagged on the details screen instead of waiting for the user to notice
 * the poster belongs to another film.
 */

import type { MovieRecord, SeriesRecord, VideoRecord } from '../types';

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Words too common to count as evidence that two titles are the same. */
const STOP = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'to',
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et',
  'el', 'los', 'las', 'il', 'lo', 'der', 'die', 'das', 'ein', 'eine',
]);

const words = (value: string) => normalize(value).split(' ').filter((word) => word && !STOP.has(word));

/** Share of the file's words that also show up in the matched title, 0..1. */
function coverage(fileWords: string[], titleWords: string[]): number {
  if (fileWords.length === 0) return 1;
  const inTitle = new Set(titleWords);
  return fileWords.filter((word) => inTitle.has(word)).length / fileWords.length;
}

/**
 * Returns a short sentence explaining why the match looks wrong, or undefined
 * when nothing is suspicious. Records the user fixed by hand are never doubted.
 */
export function matchDoubt(record: MovieRecord | SeriesRecord, video?: VideoRecord): string | undefined {
  if (!video || record.locked) return undefined;

  if (video.scrapeState === 'failed') return `No metadata was found for “${video.fileName}”.`;

  const guessedYear = video.guessedYear;
  if (guessedYear && record.year && Math.abs(guessedYear - record.year) >= 2) {
    return `The file says ${guessedYear}, this entry is from ${record.year}.`;
  }

  const guessedTitle = video.guessedTitle;
  if (!guessedTitle) return undefined;

  const titleWords = [...words(record.title), ...words(record.originalTitle ?? '')];
  if (coverage(words(guessedTitle), titleWords) < 0.6) return `The file is named “${guessedTitle}”.`;

  return undefined;
}
