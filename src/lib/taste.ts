// What you like and don't, from what you do: songs you skip early, songs you said you're not
// interested in, and what you play and like. Song radio, Autoplay and the mixes use it.
import { storage } from './storage';
import { primaryArtist, songKey } from './music';
import { playKey, type Stats } from './stats';
import type { Track } from '../state/usePlayer';

/** A song you said you're not interested in (kept by title and artist, so every video of it counts). */
export interface HiddenSong {
  key: string;
  title: string;
  artist: string;
}

interface Skips {
  songs: Record<string, number>;
  artists: Record<string, number>;
}

const SKIPS = 'asm:player:skips';
/** A song skipped this many times (and not played through more often) isn't suggested again. */
const SKIP_LIMIT = 2;
/** An artist skipped this many times, and never played through, isn't suggested either. */
const ARTIST_SKIP_LIMIT = 4;
const KEEP = 300;

export const artistKey = (artist: string) => songKey(primaryArtist(artist));

export function readSkips(): Skips {
  const s = storage.get<Skips>(SKIPS);
  return s && typeof s.songs === 'object' && typeof s.artists === 'object' ? s : { songs: {}, artists: {} };
}

/** You pressed Next before a song had played 30 s. */
export function recordSkip(track: Pick<Track, 'title' | 'artist'>) {
  const s = readSkips();
  const k = playKey(track);
  s.songs[k] = (s.songs[k] ?? 0) + 1;
  const a = artistKey(track.artist);
  if (a) s.artists[a] = (s.artists[a] ?? 0) + 1;
  // Keep it small: the most skipped are the ones that matter.
  const songs = Object.entries(s.songs);
  if (songs.length > KEEP) s.songs = Object.fromEntries(songs.sort((x, y) => y[1] - x[1]).slice(0, KEEP));
  storage.set(SKIPS, s);
}

export const clearSkips = () => storage.remove(SKIPS);

/**
 * What suggestions should leave out, as keys for lib/music's `similarTracks`:
 * `play:<song>` for hidden songs and songs you keep skipping, `artist:<artist>` for artists you
 * always skip. Something you play through more often than you skip it stays.
 */
export function avoidKeys(hidden: HiddenSong[], stats: Stats, skips = readSkips()): string[] {
  const played = new Map<string, number>();
  for (const [k, v] of Object.entries(stats.songs)) played.set(k, v.count);
  const artistPlays = new Map<string, number>();
  for (const [name, n] of Object.entries(stats.artists)) artistPlays.set(songKey(name), n);
  const out = hidden.map((h) => `play:${h.key}`);
  for (const [k, n] of Object.entries(skips.songs)) if (n >= SKIP_LIMIT && n > (played.get(k) ?? 0)) out.push(`play:${k}`);
  for (const [a, n] of Object.entries(skips.artists)) if (n >= ARTIST_SKIP_LIMIT && !artistPlays.get(a)) out.push(`artist:${a}`);
  return out;
}

export interface TasteInput {
  stats: Stats;
  liked: Track[];
  history: Track[];
  playlists: { tracks: Track[] }[];
}

export interface TasteArtist {
  name: string;
  key: string;
  score: number;
  /** Your songs by them (liked, played, in your history), most liked first. */
  known: Track[];
}

/**
 * Your artists, most loved first. A play this month counts 1, a liked song 3, a recent play 1,
 * a song in one of your playlists 0.5; early skips take 1 off.
 */
export function tasteArtists(input: TasteInput, skips = readSkips()): TasteArtist[] {
  const by = new Map<string, TasteArtist>();
  const add = (artist: string, score: number, track?: Track) => {
    const name = primaryArtist(artist);
    const key = songKey(name);
    if (!key || name === '—') return;
    const a = by.get(key) ?? { name, key, score: 0, known: [] };
    a.score += score;
    if (track && !track.url.startsWith('blob:') && !a.known.some((t) => t.id === track.id || playKey(t) === playKey(track))) a.known.push(track);
    by.set(key, a);
  };
  for (const t of input.liked) add(t.artist, 3, t);
  for (const s of Object.values(input.stats.songs)) add(s.artist, s.count, s.track);
  for (const t of input.history) add(t.artist, 1, t);
  for (const p of input.playlists) for (const t of p.tracks) add(t.artist, 0.5, t);
  for (const [k, n] of Object.entries(skips.songs)) {
    const a = by.get(k.split('|')[1] ?? '');
    if (a) a.score -= n;
  }
  return [...by.values()].filter((a) => a.score > 0).sort((x, y) => y.score - x.score);
}

/** Artists that share playlists with `key` (yours): the closest thing to "similar artists" we have. */
export function neighbours(key: string, playlists: { tracks: Track[] }[], liked: Track[]): string[] {
  const count = new Map<string, number>();
  for (const list of [...playlists.map((p) => p.tracks), liked]) {
    const keys = new Set(list.map((t) => artistKey(t.artist)).filter(Boolean));
    if (!keys.has(key)) continue;
    for (const k of keys) if (k !== key) count.set(k, (count.get(k) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}
