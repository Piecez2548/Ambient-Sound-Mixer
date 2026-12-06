// Blend: two people's taste in one playlist, without accounts or a server. You send a link that
// carries your top artists and songs; whoever opens it gets a playlist of both of yours (songs you
// both love first), and how well your taste matches. They can send theirs back the same way.
//   #blz=<base64url deflate-raw JSON>   { v: 1, n: name, a: [[artist, weight]…], t: rows }
//   #bl=<base64url JSON>                the same, uncompressed (browsers without CompressionStream)
// Rows are the same as a shared playlist's (lib/sharePlaylist).
import type { Track } from '../state/usePlayer';
import { base64UrlToBytes, bytesToBase64Url, canCompress, fromRow, pipe, siteBase, toRow, type Row } from './sharePlaylist';
import { playKey } from './stats';
import { artistKey, tasteArtists, type TasteInput } from './taste';

export interface Taste {
  name: string;
  /** Top artists, weight 1–100. */
  artists: { name: string; weight: number }[];
  tracks: Track[];
}

const MAX_ARTISTS = 20;
const MAX_TRACKS = 40;
const TEXT = 60;
const BLEND_SIZE = 50;

/** Your taste, to send: your top artists, and the songs you play and like most. */
export function myTaste(name: string, input: TasteInput, avoid: Set<string> = new Set()): Taste {
  const artists = tasteArtists(input).slice(0, MAX_ARTISTS);
  const max = artists[0]?.score ?? 1;
  const ok = (t: Track) => toRow(t) !== null && !avoid.has(`play:${playKey(t)}`);
  const songs = [
    ...Object.values(input.stats.songs)
      .sort((a, b) => b.count - a.count)
      .map((s) => s.track),
    ...input.liked,
    ...artists.flatMap((a) => a.known.slice(0, 3)),
    ...input.history,
  ];
  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const t of songs) {
    const k = playKey(t);
    if (!ok(t) || seen.has(k)) continue;
    seen.add(k);
    tracks.push(t);
    if (tracks.length >= MAX_TRACKS) break;
  }
  return {
    name: name.trim().slice(0, TEXT),
    artists: artists.map((a) => ({ name: a.name.slice(0, TEXT), weight: Math.max(1, Math.round((a.score / max) * 100)) })),
    tracks,
  };
}

/** Enough to blend with: a few songs. */
export const tasteIsEmpty = (t: Taste) => t.tracks.length < 3;

export async function buildBlendUrl(t: Taste) {
  const json = new TextEncoder().encode(
    JSON.stringify({ v: 1, n: t.name, a: t.artists.map((a) => [a.name, a.weight]), t: t.tracks.map(toRow).filter((r): r is Row => r !== null) }),
  );
  if (!canCompress()) return `${siteBase()}#bl=${bytesToBase64Url(json)}`;
  return `${siteBase()}#blz=${bytesToBase64Url(await pipe(json, new CompressionStream('deflate-raw')))}`;
}

export const hasBlend = (hash = typeof location === 'undefined' ? '' : location.hash) => /[#&]blz?=/.test(hash);

/** Reads #blz=… or #bl=… from the URL; null when absent, malformed or empty. */
export async function readBlend(hash = typeof location === 'undefined' ? '' : location.hash): Promise<Taste | null> {
  const match = /[#&](blz?)=([\w-]+)/.exec(hash);
  if (!match) return null;
  try {
    let bytes = base64UrlToBytes(match[2]);
    if (match[1] === 'blz') {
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
    const artists = (Array.isArray(data.a) ? data.a : [])
      .filter((a: unknown): a is [string, number] => Array.isArray(a) && typeof a[0] === 'string' && typeof a[1] === 'number')
      .slice(0, MAX_ARTISTS)
      .map(([name, weight]: [string, number]) => ({ name: name.slice(0, TEXT), weight: Math.min(100, Math.max(1, Math.round(weight))) }));
    const name = typeof data.n === 'string' ? data.n.trim().slice(0, TEXT) : '';
    return tracks.length ? { name, artists, tracks } : null;
  } catch {
    return null;
  }
}

const weights = (t: Taste) => {
  const m = new Map<string, number>();
  for (const a of t.artists) m.set(artistKey(a.name), (m.get(artistKey(a.name)) ?? 0) + a.weight);
  // Artists of the songs count a little too (for someone with few plays).
  for (const s of t.tracks) {
    const k = artistKey(s.artist);
    if (k) m.set(k, (m.get(k) ?? 0) + 5);
  }
  return m;
};

/** How well two tastes match, 0–100: how much your artists overlap (weighted by how much you each play them). */
export function blendMatch(a: Taste, b: Taste) {
  const wa = weights(a);
  const wb = weights(b);
  let dot = 0;
  for (const [k, v] of wa) dot += v * (wb.get(k) ?? 0);
  const norm = (m: Map<string, number>) => Math.sqrt([...m.values()].reduce((s, v) => s + v * v, 0));
  const cos = norm(wa) && norm(wb) ? dot / (norm(wa) * norm(wb)) : 0;
  return Math.round(Math.sqrt(cos) * 100);
}

/** Artists you both listen to, the ones you both play most first. */
export function sharedArtists(a: Taste, b: Taste, n = 6) {
  const wa = weights(a);
  const wb = weights(b);
  const names = new Map<string, string>();
  for (const x of [...b.artists, ...a.artists, ...b.tracks.map((t) => ({ name: t.artist })), ...a.tracks.map((t) => ({ name: t.artist }))]) {
    const k = artistKey(x.name);
    if (k && !names.has(k)) names.set(k, x.name);
  }
  return [...wa.keys()]
    .filter((k) => wb.has(k))
    .sort((x, y) => Math.min(wb.get(y)!, wa.get(y)!) - Math.min(wb.get(x)!, wa.get(x)!))
    .slice(0, n)
    .map((k) => names.get(k)!);
}

/**
 * The Blend playlist: songs you both have first, then one of theirs and one of yours in turn, each
 * side's songs by artists you share coming first.
 */
export function blendTracks(mine: Taste, theirs: Taste, size = BLEND_SIZE): Track[] {
  const shared = new Set(sharedArtists(mine, theirs, 50).map(artistKey));
  const mineKeys = new Set(mine.tracks.map(playKey));
  const both = theirs.tracks.filter((t) => mineKeys.has(playKey(t)));
  const order = (list: Track[]) => [...list.filter((t) => shared.has(artistKey(t.artist))), ...list.filter((t) => !shared.has(artistKey(t.artist)))];
  const a = order(theirs.tracks);
  const b = order(mine.tracks);
  const out: Track[] = [];
  const seen = new Set<string>();
  const push = (t: Track | undefined) => {
    if (!t) return;
    const k = playKey(t);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };
  both.forEach(push);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    push(a[i]);
    push(b[i]);
  }
  return out.slice(0, size);
}
