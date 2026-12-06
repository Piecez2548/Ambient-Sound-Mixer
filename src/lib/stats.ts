// Listening stats: what you played this month (songs, artists, time), and what you've played
// today (so Autoplay doesn't bring it back the same day). Kept on this device.
import { storage } from './storage';
import { primaryArtist, songKey } from './music';
import type { Track } from '../state/usePlayer';

export interface SongCount {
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
  /** Plays by hour of the day (0–23), and the number of days you listened (newer stats only). */
  hours?: number[];
  days?: number;
}

/** A finished month, kept small for the listening recap (the top songs and artists only). */
export interface MonthSummary {
  month: string;
  plays: number;
  seconds: number;
  days: number;
  hours: number[];
  songs: SongCount[];
  artists: { name: string; count: number }[];
  /** How many different artists (the list above keeps only the top ones). */
  artistCount?: number;
}

const KEY = 'asm:player:stats';
const ARCHIVE = 'asm:player:statsArchive';
const KEEP = 20;
const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const dayOf = (d: Date) => `${monthOf(d)}-${pad(d.getDate())}`;
const empty = (d: Date): Stats => ({ month: monthOf(d), plays: 0, seconds: 0, songs: {}, artists: {}, day: dayOf(d), today: [], hours: Array(24).fill(0), days: 0 });

/** A month's stats, reduced to what the recap shows. */
export function summarize(s: Stats): MonthSummary {
  return {
    month: s.month,
    plays: s.plays,
    seconds: s.seconds,
    days: s.days ?? (s.plays > 0 ? 1 : 0),
    hours: s.hours?.length === 24 ? s.hours : Array(24).fill(0),
    songs: topSongs(s, KEEP),
    artists: topArtists(s, KEEP),
    artistCount: Object.keys(s.artists).length,
  };
}

/** Finished months, newest first. */
export function readArchive(): MonthSummary[] {
  const a = storage.get<Record<string, MonthSummary>>(ARCHIVE) ?? {};
  return Object.values(a).sort((x, y) => (x.month < y.month ? 1 : -1));
}

/** Several months as one (a year): totals added up, top songs and artists counted together. */
export function combine(months: MonthSummary[], label: string): MonthSummary {
  const songs = new Map<string, SongCount>();
  const artists = new Map<string, number>();
  const hours = Array(24).fill(0) as number[];
  for (const m of months) {
    m.hours.forEach((n, h) => (hours[h] += n));
    for (const s of m.songs) {
      const k = playKey(s);
      const prev = songs.get(k);
      songs.set(k, prev ? { ...prev, count: prev.count + s.count } : { ...s });
    }
    for (const a of m.artists) artists.set(a.name, (artists.get(a.name) ?? 0) + a.count);
  }
  return {
    month: label,
    plays: months.reduce((n, m) => n + m.plays, 0),
    seconds: months.reduce((n, m) => n + m.seconds, 0),
    days: months.reduce((n, m) => n + m.days, 0),
    hours,
    songs: [...songs.values()].sort((a, b) => b.count - a.count).slice(0, KEEP),
    artists: [...artists].sort((a, b) => b[1] - a[1]).slice(0, KEEP).map(([name, count]) => ({ name, count })),
    artistCount: Math.max(artists.size, ...months.map((m) => m.artistCount ?? m.artists.length)),
  };
}

/** This month's stats (a new month starts empty, and the old one goes to the archive; a new day clears "today"). */
export function readStats(now = new Date()): Stats {
  const s = storage.get<Stats>(KEY);
  if (s && s.month !== monthOf(now) && s.plays > 0) {
    const a = storage.get<Record<string, MonthSummary>>(ARCHIVE) ?? {};
    if (!a[s.month]) storage.set(ARCHIVE, { ...a, [s.month]: summarize(s) });
  }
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
  if (s.today.length === 0) s.days = (s.days ?? 0) + 1;
  const hours = s.hours?.length === 24 ? s.hours : Array(24).fill(0);
  hours[now.getHours()] += 1;
  s.hours = hours;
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
