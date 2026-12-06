// "Made for you": playlists built from what you listen to. Daily Mixes (one artist you love, their
// songs you know, new ones of theirs, and artists you keep in the same playlists), new songs from
// your artists, songs on repeat this month, and liked songs you haven't played in a while.
// Built once a day (new songs come from cached YouTube searches) and kept on this device.
import { artistTracks } from './music';
import { storage } from './storage';
import { playKey } from './stats';
import { artistKey, neighbours, tasteArtists, type TasteInput } from './taste';
import type { Track } from '../state/usePlayer';

export type MixKind = 'daily' | 'discover' | 'repeat' | 'rediscover';
export interface Mix {
  id: string;
  kind: MixKind;
  /** Daily Mix number (1–4). */
  n?: number;
  /** The artists it's made of, main one first (for "PUN, Bodyslam and more"). */
  artists: string[];
  tracks: Track[];
}

const KEY = 'asm:player:mixes';
const MIX_SIZE = 30;
const DAILY = 4;
const DISCOVER_FROM = 6;

const pad = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The same order all day, a new one tomorrow. */
export function seededShuffle<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rand = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Leaves out songs to avoid (lib/taste avoidKeys), files on this device, and repeats of a song. */
function clean(list: Track[], avoid: Set<string>) {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = playKey(t);
    if (t.url.startsWith('blob:') || seen.has(k) || avoid.has(`play:${k}`) || avoid.has(`artist:${artistKey(t.artist)}`)) return false;
    seen.add(k);
    return true;
  });
}

/** Takes from each list in turn: a, b, c, a, b, c… */
function interleave(...lists: Track[][]) {
  const out: Track[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/** Mixes that need no searching: on repeat this month, and liked songs you haven't played lately. */
export function quickMixes(input: TasteInput, avoid: Set<string>, now = new Date()): Mix[] {
  const out: Mix[] = [];
  const repeat = clean(
    Object.values(input.stats.songs)
      .filter((s) => s.count >= 2)
      .sort((a, b) => b.count - a.count)
      .map((s) => s.track),
    avoid,
  ).slice(0, MIX_SIZE);
  if (repeat.length >= 5) out.push({ id: 'mix:repeat', kind: 'repeat', artists: uniqueArtists(repeat), tracks: repeat });
  const recent = new Set([...Object.keys(input.stats.songs), ...input.history.map(playKey)]);
  const rediscover = seededShuffle(
    clean(input.liked.filter((t) => !recent.has(playKey(t))), avoid),
    `${dayOf(now)}:rediscover`,
  ).slice(0, MIX_SIZE);
  if (rediscover.length >= 5) out.push({ id: 'mix:rediscover', kind: 'rediscover', artists: uniqueArtists(rediscover), tracks: rediscover });
  return out;
}

function uniqueArtists(tracks: Track[], n = 3) {
  const out: string[] = [];
  for (const t of tracks) {
    const a = t.artist.trim();
    if (a && a !== '—' && !out.some((o) => artistKey(o) === artistKey(a))) out.push(a);
    if (out.length >= n) break;
  }
  return out;
}

/**
 * The Daily Mixes and new songs from your artists. Needs a few artists you like (from plays,
 * likes and playlists); returns [] until then. `fetchArtist` is lib/music's artistTracks (one
 * cached YouTube search per artist).
 */
export async function buildMixes(
  input: TasteInput,
  avoid: Set<string>,
  { now = new Date(), fetchArtist = artistTracks }: { now?: Date; fetchArtist?: (name: string) => Promise<Track[]> } = {},
): Promise<Mix[]> {
  const day = dayOf(now);
  const artists = tasteArtists(input).filter((a) => a.score >= 2);
  if (artists.length === 0) return [];
  const top = artists.slice(0, DISCOVER_FROM);
  const fetched = await Promise.all(top.map((a) => fetchArtist(a.name).catch(() => [] as Track[])));
  const heard = new Set([
    ...Object.keys(input.stats.songs),
    ...input.history.map(playKey),
    ...input.liked.map(playKey),
    ...input.playlists.flatMap((p) => p.tracks.map(playKey)),
  ]);
  // New: their songs you haven't heard, liked or saved.
  const fresh = fetched.map((list) => list.filter((t) => !heard.has(playKey(t))));
  const byKey = new Map(artists.map((a) => [a.key, a]));
  const mains: string[] = [];
  const mixes: Mix[] = [];
  for (let i = 0; i < top.length && mixes.length < DAILY; i++) {
    const a = top[i];
    // A Daily Mix per artist, but not one for an artist that is already the heart of another mix's neighbours.
    if (mains.some((m) => neighbours(m, input.playlists, input.liked).slice(0, 2).includes(a.key)) && top.length - i > DAILY - mixes.length) continue;
    mains.push(a.key);
    const seed = `${day}:${a.key}`;
    const known = seededShuffle(a.known, seed).slice(0, 10);
    const others = neighbours(a.key, input.playlists, input.liked)
      .map((k) => byKey.get(k))
      .filter((n): n is NonNullable<typeof n> => Boolean(n))
      .slice(0, 5);
    let near = others.flatMap((n) => seededShuffle(n.known, seed).slice(0, 3));
    // Few playlists to go by: your other favourites fill in.
    if (near.length < 8) near = [...near, ...artists.filter((o) => o.key !== a.key).flatMap((o) => seededShuffle(o.known, seed).slice(0, 2))];
    const tracks = clean(interleave(known, seededShuffle(fresh[i], seed).slice(0, 10), seededShuffle(near, seed)), avoid).slice(0, MIX_SIZE);
    if (tracks.length < 5) continue;
    mixes.push({ id: `mix:daily:${a.key}`, kind: 'daily', n: mixes.length + 1, artists: [a.name, ...others.slice(0, 2).map((o) => o.name)], tracks });
  }
  const discover = clean(seededShuffle(interleave(...fresh.map((l) => l.slice(0, 6))), `${day}:discover`), avoid).slice(0, MIX_SIZE);
  if (discover.length >= 5) mixes.push({ id: 'mix:discover', kind: 'discover', artists: uniqueArtists(discover), tracks: discover });
  return mixes;
}

/** Today's mixes, if they were built today for the same favourite artists. */
export function cachedMixes(input: TasteInput, now = new Date()): Mix[] | null {
  const c = storage.get<{ day: string; sig: string; mixes: Mix[] }>(KEY);
  return c && c.day === dayOf(now) && c.sig === signature(input) ? c.mixes : null;
}
export function saveMixes(input: TasteInput, mixes: Mix[], now = new Date()) {
  storage.set(KEY, { day: dayOf(now), sig: signature(input), mixes });
}
/** The mixes are built again when your top artists change. */
const signature = (input: TasteInput) =>
  tasteArtists(input)
    .filter((a) => a.score >= 2)
    .slice(0, DISCOVER_FROM)
    .map((a) => a.key)
    .sort()
    .join(',');
