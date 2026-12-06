// Finding the same song twice in a playlist: the same id, or the same title and artist with about
// the same length (an older import of the same song from Spotify, a CSV file or a search).
import type { Track } from '../state/usePlayer';

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();

/** Lengths this close count as the same song (YouTube and Spotify differ by a second or two). */
const NEAR = 3;

function same(a: Track, b: Track) {
  if (a.id === b.id) return true;
  if (!a.title || norm(a.title) !== norm(b.title) || norm(a.artist) !== norm(b.artist)) return false;
  return a.duration == null || b.duration == null || Math.abs(a.duration - b.duration) <= NEAR;
}

/** The songs with later repeats left out (the first of each stays where it is). */
export function withoutDuplicates(tracks: Track[]): Track[] {
  const kept: Track[] = [];
  for (const t of tracks) if (!kept.some((k) => same(k, t))) kept.push(t);
  return kept;
}

/** How many songs are repeats of an earlier one. */
export const duplicateCount = (tracks: Track[]) => tracks.length - withoutDuplicates(tracks).length;
