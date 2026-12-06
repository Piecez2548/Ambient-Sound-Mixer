// Lyrics from LRCLIB (lrclib.net): a free, open lyrics database with time-synced lines. No key.
import { storage } from './storage';

export interface Lyrics {
  /** Time-synced lines (seconds), when the database has them. */
  synced: { at: number; text: string }[] | null;
  plain: string | null;
  /** Length of the recording the timings belong to (seconds). */
  duration?: number;
  /** Which of the song's synced versions this is (see rankVersions), for "another version". */
  alt?: number;
  /** The song length the versions were ranked against. */
  for?: number;
}

export interface LrcItem {
  trackName: string;
  artistName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export function parseLrc(lrc: string) {
  const lines: { at: number; text: string }[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) lines.push({ at: Number(s[1]) * 60 + Number(s[2]), text });
  }
  return lines.sort((a, b) => a.at - b.at);
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const cacheKey = (title: string, artist: string) => `asm:lyrics:v3:${norm(artist)}|${norm(title)}`;

/** Within this many seconds, a version's length counts as the same recording as the song playing. */
const CLOSE = 8;

/**
 * The song's synced versions, best first: those about as long as the song playing (closest
 * first, so a music video gets lyrics timed to the music video when there are some), then the
 * rest in LRCLIB's own order. The same lyrics uploaded twice count once.
 */
export function rankVersions(items: LrcItem[], duration?: number): LrcItem[] {
  const seen = new Set<string>();
  const synced = items.filter((i) => {
    if (!i.syncedLyrics) return false;
    const id = `${Math.round(i.duration)}|${i.syncedLyrics.slice(0, 200)}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (!duration) return synced;
  const gap = (i: LrcItem) => Math.abs(i.duration - duration);
  const close = synced.filter((i) => gap(i) < CLOSE).sort((a, b) => gap(a) - gap(b));
  return [...close, ...synced.filter((i) => gap(i) >= CLOSE)];
}

async function search(title: string, artist: string): Promise<LrcItem[]> {
  const res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`);
  let items: LrcItem[] = res.ok ? await res.json() : [];
  if (!items.length) {
    const res2 = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${title}` })}`);
    if (res2.ok) items = await res2.json();
  }
  return items;
}

function pick(items: LrcItem[], duration: number | undefined, alt: number): Lyrics | null {
  const versions = rankVersions(items, duration);
  if (versions.length) {
    const i = ((alt % versions.length) + versions.length) % versions.length;
    const v = versions[i];
    return { synced: parseLrc(v.syncedLyrics!), plain: v.plainLyrics, duration: v.duration, alt: i, for: duration };
  }
  const plain = items.find((i) => i.plainLyrics);
  return plain ? { synced: null, plain: plain.plainLyrics, duration: plain.duration } : null;
}

// Lyrics cached before versions were ranked (v2) are looked up again once.
try {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith('asm:lyrics:v2:')) localStorage.removeItem(k);
  }
} catch {
  /* storage blocked */
}

export async function findLyrics(title: string, artist: string, duration?: number): Promise<Lyrics | null> {
  const key = cacheKey(title, artist);
  const known = storage.get<Lyrics | 0>(key);
  if (known !== undefined) return known || null;
  let items: LrcItem[];
  try {
    items = await search(title, artist);
  } catch {
    return null; // offline: try again next time
  }
  const result = pick(items, duration, 0);
  storage.set(key, result ?? 0);
  return result;
}

/**
 * Swap this song's lyrics for its next synced version (back to the first after the last), and
 * remember the choice. Null when there's no other version (or offline).
 */
export async function nextLyricsVersion(title: string, artist: string, current: Lyrics): Promise<Lyrics | null> {
  let items: LrcItem[];
  try {
    items = await search(title, artist);
  } catch {
    return null;
  }
  if (rankVersions(items, current.for).length < 2) return null;
  const result = pick(items, current.for, (current.alt ?? 0) + 1);
  if (result) storage.set(cacheKey(title, artist), result);
  return result;
}
