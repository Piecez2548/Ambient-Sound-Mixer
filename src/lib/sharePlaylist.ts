// Share a music playlist as a link: the songs are packed into the URL hash, like a shared mix
// (share.ts), so it needs no server and keeps working.
//   #plz=<base64url deflate-raw JSON>   { v: 1, n: name, t: rows }   (newer links: about 3× shorter)
//   #pl=<base64url JSON>                 the same, uncompressed (older links, and browsers without
//                                        CompressionStream)
// Each row is one song, by where it plays from:
//   ['y', videoId, title, artist, duration?]           a YouTube song (the cover comes from YouTube)
//   ['a', audiusId, title, artist, duration?, cover?]  an Audius song
//   ['q', query, title, artist, duration?, cover?]     a Spotify song not matched to a video yet
// Your own files can't be shared: they only exist on your device.
import type { Track } from '../state/usePlayer';

export interface SharedPlaylist {
  name: string;
  tracks: Track[];
}

const SITE = 'https://ambient-sound-mixer-lake.vercel.app/';
const VIDEO_ID = /^[\w-]{11}$/;
const AUDIUS_ID = /^[\w-]{1,40}$/;
const AUDIUS_API = 'https://api.audius.co/v1';
/** Songs a link carries: compressed links hold more before they get unwieldy. */
const MAX_TRACKS = 500;
const MAX_PLAIN = 200;
const TEXT = 120;

export type Row = (string | number | null)[];

export function bytesToBase64Url(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(data: string) {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export const canCompress = () => typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';

export async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const cut = (s: string) => s.slice(0, TEXT);
const secs = (n: unknown) => (typeof n === 'number' && n > 0 && n < 86_400 ? Math.round(n) : undefined);

export function toRow(t: Track): Row | null {
  const d = t.duration ? Math.round(t.duration) : 0;
  if (t.videoId && VIDEO_ID.test(t.videoId)) return ['y', t.videoId, cut(t.title), cut(t.artist), d];
  const audius = /^audius:(.+)$/.exec(t.id);
  if (audius && AUDIUS_ID.test(audius[1])) return ['a', audius[1], cut(t.title), cut(t.artist), d, t.cover ?? null];
  if (t.query) return ['q', cut(t.query), cut(t.title), cut(t.artist), d, t.cover ?? null];
  return null; // a file on this device
}

export function fromRow(row: unknown): Track | null {
  if (!Array.isArray(row) || typeof row[1] !== 'string' || typeof row[2] !== 'string') return null;
  const [kind, ref] = row as [string, string];
  const title = cut(row[2]);
  const artist = typeof row[3] === 'string' ? cut(row[3]) : '';
  const duration = secs(row[4]);
  const cover = typeof row[5] === 'string' && /^https:\/\//.test(row[5]) ? row[5] : null;
  if (kind === 'y' && VIDEO_ID.test(ref)) {
    return { id: `yt:${ref}`, title, artist, cover: `https://i.ytimg.com/vi/${ref}/hqdefault.jpg`, url: '', videoId: ref, duration, source: 'YouTube' };
  }
  if (kind === 'a' && AUDIUS_ID.test(ref)) {
    return { id: `audius:${ref}`, title, artist, cover, url: `${AUDIUS_API}/tracks/${ref}/stream?app_name=ambient_sound_mixer`, duration, source: 'Audius' };
  }
  if (kind === 'q' && ref.trim()) {
    return { id: `q:${cut(ref)}`, title, artist, cover, url: '', query: cut(ref), duration, source: 'Spotify' };
  }
  return null;
}

/**
 * A playlist in Your Library with the same songs as a shared one (in any order), so opening the
 * same link twice doesn't make a second copy. Songs a link can't carry (your own files) are ignored.
 */
export function findSamePlaylist<P extends { tracks: Track[] }>(playlists: P[], tracks: Track[]): P | undefined {
  if (!tracks.length) return undefined;
  const want = new Set(tracks.map((t) => t.id));
  return playlists.find((p) => {
    const ids = new Set(p.tracks.filter((t) => toRow(t) !== null).map((t) => t.id));
    return ids.size === want.size && [...want].every((id) => ids.has(id));
  });
}

/** How many of these songs a link can carry (files on this device can't be shared). */
export function shareableCount(tracks: Track[]) {
  return Math.min(canCompress() ? MAX_TRACKS : MAX_PLAIN, tracks.filter((t) => toRow(t)).length);
}

/** The public site (or this preview of it), where shared links open. */
export function siteBase() {
  const here = typeof location === 'undefined' ? null : location;
  return here?.hostname.endsWith('.vercel.app') ? `${here.origin}/` : SITE;
}

/** A link to the public site that adds this playlist to whoever opens it. */
export async function buildPlaylistUrl(name: string, tracks: Track[]) {
  const base = siteBase();
  const zip = canCompress();
  const t = tracks.map(toRow).filter((r): r is Row => r !== null).slice(0, zip ? MAX_TRACKS : MAX_PLAIN);
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, n: cut(name), t }));
  if (!zip) return `${base}#pl=${bytesToBase64Url(json)}`;
  return `${base}#plz=${bytesToBase64Url(await pipe(json, new CompressionStream('deflate-raw')))}`;
}

/** Reads #plz=… or #pl=… from the URL; null when absent, malformed or empty. */
export async function readSharedPlaylist(
  hash = typeof location === 'undefined' ? '' : location.hash,
): Promise<SharedPlaylist | null> {
  const match = /[#&](plz?)=([\w-]+)/.exec(hash);
  if (!match) return null;
  try {
    let bytes = base64UrlToBytes(match[2]);
    if (match[1] === 'plz') {
      if (!canCompress()) return null;
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    }
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (data?.v !== 1 || !Array.isArray(data.t)) return null;
    const tracks: Track[] = [];
    for (const row of data.t.slice(0, MAX_TRACKS)) {
      const t = fromRow(row);
      if (t && !tracks.some((x) => x.id === t.id)) tracks.push(t);
    }
    const name = typeof data.n === 'string' && data.n.trim() ? cut(data.n.trim()) : 'Playlist';
    return tracks.length ? { name, tracks } : null;
  } catch {
    return null;
  }
}

export const hasSharedPlaylist = (hash = location.hash) => /[#&]plz?=/.test(hash);
