// Listening stats: what you played this month (songs, artists, time), and what you've played
// today (so Autoplay doesn't bring it back the same day). Kept on this device.
import { storage } from './storage';
import { primaryArtist, songKey } from './music';
import type { Track } from '../state/usePlayer';

interface SongCount {
  title: string;
  artist: string;
  cover: string | null;
  count: number;
  /** A playable copy of the song (to play it from the stats). */
  track: Track;
}
export interface Stats {
  /** "2026-12" */
  month: string;
  plays: number;
  /** Seconds listened. */
  seconds: number;
  songs: Record<string, SongCount>;
  artists: Record<string, number>;
  /** "2026-12-05", and the songs (song keys) played that day. */
  day: string;
  today: string[];
}

const KEY = 'asm:player:stats';
const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayOf = (d: Date) => `${monthOf(d)}-${pad(d.getDate())}`;
const empty = (d: Date): Stats => ({ month: monthOf(d), plays: 0, seconds: 0, songs: {}, artists: {}, day: dayOf(d), today: [] });

/** This month's stats (a new month starts empty; a new day clears "today"). */
export function readStats(now = new Date()): Stats {
  const s = storage.get<Stats>(KEY);
  if (!s || s.month !== monthOf(now)) return empty(now);
  return s.day === dayOf(now) ? s : { ...s, day: dayOf(now), today: [] };
}

/** A song counts as played once it has played `seconds` (the player calls this at 30 s). */
export function recordPlay(track: Track, seconds: number, now = new Date()) {
  const s = readStats(now);
  const key = songKey(track.title) + '|' + songKey(primaryArtist(track.artist));
  const prev = s.songs[key];
  s.songs[key] = {
    title: track.title,
    artist: track.artist,
    cover: track.cover,
    count: (prev?.count ?? 0) + 1,
    track: prev?.track ?? { ...track, url: track.url.startsWith('blob:') ? '' : track.url },
  };
  const artist = primaryArtist(track.artist);
  if (artist && artist !== '—') s.artists[artist] = (s.artists[artist] ?? 0) + 1;
  s.plays += 1;
  s.seconds += seconds;
  if (!s.today.includes(key)) s.today.push(key);
  // Keep it small: the 200 most played songs of the month are plenty.
  const entries = Object.entries(s.songs);
  if (entries.length > 200) s.songs = Object.fromEntries(entries.sort((a, b) => b[1].count - a[1].count).slice(0, 200));
  storage.set(KEY, s);
}

/** Listening time to add for the rest of a play (counted while the song plays on after 30 s). */
export function addListening(seconds: number, now = new Date()) {
  const s = readStats(now);
  s.seconds += seconds;
  storage.set(KEY, s);
}

/** Songs played today, as keys for `isPlayedToday`. */
export function playedToday(now = new Date()): Set<string> {
  return new Set(readStats(now).today);
}
export const playKey = (t: { title: string; artist: string }) => songKey(t.title) + '|' + songKey(primaryArtist(t.artist));

export function topSongs(s: Stats, n = 5) {
  return Object.values(s.songs)
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}
export function topArtists(s: Stats, n = 5) {
  return Object.entries(s.artists)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, count]) => ({ name, count }));
}
