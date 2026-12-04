// Songs from YouTube (via api/music.ts) and Spotify imports, as player Tracks.
import type { Track } from '../state/usePlayer';
import { storage } from './storage';

const PROD = 'https://ambient-sound-mixer-lake.vercel.app/api/music';
const API = (import.meta.env.VITE_MUSIC_API as string | undefined) ?? (location.hostname.endsWith('.vercel.app') ? '/api/music' : PROD);

interface Song {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration: number;
}
export interface SpotifyList {
  name: string;
  owner: string;
  cover: string | null;
  tracks: { title: string; artist: string; cover: string | null; duration: number }[];
}

export class MusicError extends Error {
  reason?: string;
  constructor(message: string, reason?: string) {
    super(message);
    this.reason = reason;
  }
}

async function call<T>(params: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}?${new URLSearchParams(params)}`);
  } catch {
    throw new MusicError('Can’t reach the music server — check your internet connection', 'network');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new MusicError(body?.error ?? `Music server error ${res.status}`, body?.reason);
  return body as T;
}

// ---------- making YouTube titles read like song titles ----------
const NOISE =
  /\s*[([【]?\s*(official\s*(music\s*)?(video|mv|audio|lyric(s)?\s*video|visualizer)|music\s*video|lyric(s)?\s*video|lyrics?|audio|visualizer|mv|m\/v|hd|4k|เนื้อเพลง|คอร์ด)\s*[)\]】]?/gi;

export function cleanChannel(c: string) {
  return c.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*Official$/i, '').trim();
}

/** "ARTIST - Song (Official MV)" -> { title: "Song", artist: "ARTIST" }; else the channel is the artist. */
export function splitTitle(raw: string, channel: string) {
  const t = raw.replace(NOISE, '').replace(/\s{2,}/g, ' ').trim();
  const m = /^(.{1,60}?)\s+[-–—|]\s+(.+)$/.exec(t);
  if (m) return { artist: m[1].trim(), title: m[2].replace(/^["“]|["”]$/g, '').trim() };
  return { artist: cleanChannel(channel), title: t };
}

function toTrack(s: Song): Track {
  const { title, artist } = splitTitle(s.title, s.channel);
  return {
    id: `yt:${s.id}`,
    title,
    artist,
    cover: s.thumbnail,
    url: '',
    videoId: s.id,
    duration: s.duration || undefined,
    source: 'YouTube',
  };
}

// ---------- search (cached in this browser too: each new search costs YouTube quota) ----------
const DAY = 86_400_000;
export async function youtubeSearch(q: string): Promise<Track[]> {
  const key = `asm:music:search:${q.toLowerCase()}`;
  const hit = storage.get<{ at: number; items: Song[] }>(key);
  if (hit && Date.now() - hit.at < 14 * DAY) return hit.items.map(toTrack);
  const { items } = await call<{ items: Song[] }>({ q });
  storage.set(key, { at: Date.now(), items });
  return items.map(toTrack);
}

export async function youtubeChart(region = 'TH'): Promise<Track[]> {
  const key = `asm:music:chart:${region}`;
  const hit = storage.get<{ at: number; items: Song[] }>(key);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.items.map(toTrack);
  const { items } = await call<{ items: Song[] }>({ chart: region });
  storage.set(key, { at: Date.now(), items });
  return items.map(toTrack);
}

// ---------- Spotify import ----------
export function spotifyImport(link: string): Promise<SpotifyList> {
  return call<SpotifyList>({ spotify: link.trim() });
}

/** Spotify songs carry only a name; the YouTube video is looked up when the song is about to play. */
export function lookupTrack(t: SpotifyList['tracks'][number], i: number, listId: string): Track {
  return {
    id: `sp:${listId}:${i}:${t.artist}:${t.title}`.slice(0, 200),
    title: t.title,
    artist: t.artist,
    cover: t.cover,
    url: '',
    query: `${t.artist} ${t.title}`,
    duration: t.duration || undefined,
    source: 'Spotify',
  };
}

/**
 * Find the YouTube video for a Spotify song. Prefers a result whose length is close to the
 * Spotify length (skips hour-long mixes and live versions). Remembered per song in this browser.
 */
export async function resolveLookup(track: Track): Promise<Track | null> {
  if (!track.query) return track;
  const key = `asm:music:match:${track.query.toLowerCase()}`;
  const known = storage.get<string>(key);
  const pick = (videoId: string, cover?: string): Track => ({
    ...track,
    videoId,
    cover: track.cover ?? cover ?? null,
    query: undefined,
  });
  if (known) return pick(known);
  const results = await youtubeSearch(track.query);
  if (!results.length) return null;
  const want = track.duration ?? 0;
  const best =
    (want && results.find((r) => r.duration && Math.abs(r.duration - want) <= Math.max(15, want * 0.1))) ||
    results.find((r) => !r.duration || r.duration < 900) ||
    results[0];
  storage.set(key, best.videoId!);
  return pick(best.videoId!, best.cover ?? undefined);
}
