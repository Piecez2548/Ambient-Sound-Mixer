// Lyrics from LRCLIB (lrclib.net): a free, open lyrics database with time-synced lines. No key.
import { storage } from './storage';

export interface Lyrics {
  /** Time-synced lines (seconds), when the database has them. */
  synced: { at: number; text: string }[] | null;
  plain: string | null;
  /** Length of the recording the timings belong to (seconds). */
  duration?: number;
}

interface LrcItem {
  trackName: string;
  artistName: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

function parseLrc(lrc: string) {
  const lines: { at: number; text: string }[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) lines.push({ at: Number(s[1]) * 60 + Number(s[2]), text });
  }
  return lines.sort((a, b) => a.at - b.at);
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export async function findLyrics(title: string, artist: string, duration?: number): Promise<Lyrics | null> {
  const key = `asm:lyrics:v2:${norm(artist)}|${norm(title)}`;
  const known = storage.get<Lyrics | 0>(key);
  if (known !== undefined) return known || null;
  let items: LrcItem[] = [];
  try {
    const res = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`);
    if (res.ok) items = await res.json();
    if (!items.length) {
      const res2 = await fetch(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${title}` })}`);
      if (res2.ok) items = await res2.json();
    }
  } catch {
    return null; // offline: try again next time
  }
  // Prefer synced lyrics of about the same length as the song we're playing.
  const close = (i: LrcItem) => !duration || Math.abs(i.duration - duration) < 8;
  const best =
    items.find((i) => i.syncedLyrics && close(i)) ?? items.find((i) => i.syncedLyrics) ?? items.find((i) => i.plainLyrics) ?? null;
  const result: Lyrics | null = best
    ? { synced: best.syncedLyrics ? parseLrc(best.syncedLyrics) : null, plain: best.plainLyrics, duration: best.duration }
    : null;
  storage.set(key, result ?? 0);
  return result;
}
