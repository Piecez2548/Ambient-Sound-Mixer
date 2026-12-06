// Songs from YouTube (via api/music.ts) and Spotify imports, as player Tracks.
import type { Track } from '../state/usePlayer';
import { storage } from './storage';

const PROD = 'https://ambient-sound-mixer-lake.vercel.app/api/music';
const API =
  (import.meta.env.VITE_MUSIC_API as string | undefined) ??
  (typeof location !== 'undefined' && location.hostname.endsWith('.vercel.app') ? '/api/music' : PROD);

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

// Words that mark a bracket or a "| …" tail as a note about the video, not part of the song name.
const NOTE =
  /official|\bm\/?v\b|music\s*video|visuali[sz]er|lyric|audio|version|ver\.|session|\bprod\b|cover|\blive\b|remaster|medley|mashup|studio|original by|teaser|performance|#|\bmv\b|\b\d{3,4}p\b|\bfull\b|\bhd\b|\b4k\b/i;

/** Takes the notes off a video title: 【…】「…」[…] groups, "(Official MV)", "| LIVE SESSION", "@handles", "PROD. …". */
function stripNotes(raw: string) {
  let t = raw
    .replace(/【[^】]*】|「[^」]*」|『[^』]*』|\[[^\]]*\]/g, ' ')
    .replace(/\(([^()]*)\)/g, (m, inner: string) => (NOTE.test(inner) ? ' ' : m))
    .replace(/(^|\s)@\S+/g, ' ')
    .replace(/\s+prod(?:\.\s*|\s+)\S.*$/i, '');
  // "Song - Artist | OFFICIAL MV": the part after the bar is a note. "Artist | Song" (no dash): a separator.
  const parts = t.split(/\s+[|｜]\s+/);
  if (parts.length > 1) {
    const rest = parts.slice(1).join(' ');
    t = / [-–—] /.test(parts[0]) || NOTE.test(rest) ? parts[0] : `${parts[0]} - ${parts[1]}`;
  }
  return t.replace(NOISE, ' ').replace(/\s{2,}/g, ' ').replace(/[\s\-–—|]+$/, '').trim();
}

/** For comparing a name with a channel name: lower case, letters only, no "official", "band"… */
function squash(s: string) {
  return s
    .toLowerCase()
    .replace(/\s*-\s*topic$/, '')
    .replace(/official|vevo|music|records?|band|label|channel|entertainment|\btv\b/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Does this side of "A - B" name the channel's artist? Compares the whole side and its first name ("A feat. B", "A x B"). */
function isChannel(side: string, channel: string) {
  const c = squash(channel);
  if (c.length < 2) return false;
  const names = [side, side.split(/\s+(?:feat\.?|ft\.?|x|&|×)\s+/i)[0]].map(squash).filter((n) => n.length >= 2);
  return names.some((n) => c.includes(n) || n.includes(c));
}

const THAI = /[฀-๿຀-໿]/; // Thai and Lao script

/**
 * A YouTube music video title as { title, artist }. International videos say "Artist - Song", Thai
 * ones usually "Song - Artist": the side matching the channel is the artist; failing that, a title
 * starting in Thai script reads "Song - Artist". Without a dash, the channel is the artist.
 */
export function splitTitle(raw: string, channel: string) {
  const t = stripNotes(raw) || raw.trim();
  const m = /^(.{1,80}?)\s+[-–—]\s+(.+)$/.exec(t);
  const unquote = (s: string) => s.replace(/^["“'‘]|["”'’]$/g, '').trim();
  if (m) {
    const [a, b] = [m[1].trim(), m[2].trim()];
    const leftIsArtist = isChannel(a, channel) ? true : isChannel(b, channel) ? false : !THAI.test(a.charAt(0));
    return leftIsArtist ? { artist: a, title: unquote(b) } : { artist: b, title: unquote(a) };
  }
  // ARTIST 'Song'
  const q = /^(.+?)\s+['‘"“](.+)['’"”]$/.exec(t);
  if (q) return { artist: q[1].trim(), title: q[2].trim() };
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
  if (items.length) storage.set(key, { at: Date.now(), items }); // an empty answer is worth asking again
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

// ---------- artists and Autoplay ----------
/**
 * The main artist of "A feat. B" or "A x B". Not split at "&" or commas: those are often part of
 * one name ("Earth, Wind & Fire").
 */
export function primaryArtist(artist: string) {
  return artist.split(/\s+(?:feat\.?|ft\.?|featuring|x|×)\s+/i)[0].trim();
}

/** Compilations ("รวมเพลงฮิต… ฟังยาวๆ", "1 hour mix", "Longplay") aren't songs. */
const COMPILATION = /รวมเพลง|ฟังยาว|ฟังต่อเนื่อง|long\s*play|playlist|non-?stop|\bmix\b|compilation|\b\d+\s*(songs|เพลง|hours?|minutes)\b|ชั่วโมง/i;
/** Hour-long mixes, compilations and live streams aren't songs. */
const songLength = (t: Track) => (!t.duration || t.duration <= 15 * 60) && !COMPILATION.test(`${t.title} ${t.artist}`);

/** A song title reduced for comparing ("September (Official Video)" ~ "september"). */
export function songKey(title: string) {
  return squash(title);
}

/** One of each song: the same song often comes as an official video, a lyric video… */
function uniqueSongs(list: Track[]) {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = squash(t.title);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Songs by an artist: a YouTube search for the name, keeping those credited to them (if enough are). */
export async function artistTracks(name: string): Promise<Track[]> {
  const all = uniqueSongs((await youtubeSearch(name)).filter(songLength));
  const want = squash(name);
  // Credited to them: one of the song's artist names is theirs ("PUN" is not "Big Punisher").
  const theirs = all.filter((t) =>
    t.artist
      .split(/\s+(?:feat\.?|ft\.?|featuring|x|×|&)\s+|,\s*|\s+-\s+/i)
      .map(squash)
      .some((a) => a === want || (want.length >= 4 && a.length >= 4 && (a.startsWith(want) || want.startsWith(a)))),
  );
  return theirs.length >= 3 ? theirs : all;
}

/**
 * Autoplay: when the queue runs out, more songs like the last one. Songs by the same artist
 * (one cached search) mixed with what's popular in Thailand, minus songs already heard.
 */
export async function similarTracks(last: Track, skip: Set<string>, max = 10, prefer: Set<string> = new Set()): Promise<Track[]> {
  // Skipped: songs in the queue or recently heard (by id, video or title), songs already played
  // today or that you're not interested in (`play:<title>|<artist>` keys, from lib/stats and
  // lib/taste), and artists you always skip (`artist:<artist>`).
  const fresh = (list: Track[]) =>
    list.filter(
      (t) =>
        songLength(t) &&
        !skip.has(t.id) &&
        !(t.videoId && skip.has(`yt:${t.videoId}`)) &&
        !skip.has(`play:${songKey(t.title)}|${songKey(primaryArtist(t.artist))}`) &&
        !skip.has(`artist:${songKey(primaryArtist(t.artist))}`),
    );
  const name = primaryArtist(last.artist);
  const [byArtist, chart] = await Promise.all([
    name && name !== '—' ? artistTracks(name).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
    youtubeChart('TH').catch(() => [] as Track[]),
  ]);
  const a = fresh(byArtist).slice(0, Math.ceil(max / 2));
  const c = fresh(chart).filter((t) => !a.some((x) => x.id === t.id));
  // Chart songs in a random order, so Autoplay doesn't always start with the same ones.
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  // Chart songs by artists you like come first (`prefer`: lib/taste artist keys).
  c.sort((x, y) => Number(prefer.has(songKey(primaryArtist(y.artist)))) - Number(prefer.has(songKey(primaryArtist(x.artist)))));
  const mixed: Track[] = [];
  for (let i = 0; i < a.length || i < c.length; i++) {
    if (a[i]) mixed.push(a[i]);
    if (c[i]) mixed.push(c[i]);
  }
  // Not a song that was just played under another video either.
  const heard = new Set([...skip].filter((k) => k.startsWith('title:')));
  return uniqueSongs(mixed.filter((t) => !heard.has(`title:${squash(t.title)}`))).slice(0, max);
}

/**
 * Song radio: a queue built from one song — that song first, then up to 25 more like it (the same
 * artist mixed with what's popular), skipping what's in `skip`. Autoplay keeps it going after.
 */
export async function songRadio(seed: Track, skip: Set<string>, prefer?: Set<string>): Promise<Track[]> {
  const more = await similarTracks(seed, new Set([...skip, seed.id, ...(seed.videoId ? [`yt:${seed.videoId}`] : [])]), 25, prefer);
  return [seed, ...more];
}

// ---------- the audio version of a music video ----------
/**
 * Lyrics are timed to the audio release; a music video often runs longer (an opening scene, an
 * ending). This finds an upload of the same song whose length matches the recording the lyrics
 * were timed to (within 3 s): "Official Audio", a Topic channel's track, a lyric video. Remembered
 * per video (one YouTube search the first time, none after).
 */
export async function findAudioVersion(track: Track, length: number): Promise<{ videoId: string; duration: number } | null> {
  if (!track.videoId) return null;
  const key = `asm:music:audio:${track.videoId}`;
  const known = storage.get<{ videoId: string; duration: number } | 0>(key);
  if (known !== undefined) return known || null;
  const title = plainTitle(track.title);
  const artist = primaryArtist(track.artist);
  const want = songKey(title);
  const who = songKey(artist);
  // The same song (title) by the same artist (not a cover), within 4 s of the lyrics' recording.
  const pick = (results: Track[]) =>
    results
      .filter((t) => {
        if (!t.videoId || t.videoId === track.videoId || !t.duration || Math.abs(t.duration - length) > 4) return false;
        const k = songKey(t.title);
        const a = songKey(t.artist);
        return k.length > 0 && (k.includes(want) || want.includes(k)) && (!who || a.includes(who) || who.includes(a));
      })
      .sort((a, b) => Math.abs(a.duration! - length) - Math.abs(b.duration! - length))[0];
  let best: Track | undefined;
  try {
    // The plain search first (often already in this browser's cache: no YouTube quota), then "audio".
    best = pick(await youtubeSearch(`${artist} ${title}`)) ?? pick(await youtubeSearch(`${artist} ${title} audio`));
  } catch {
    return null; // offline or out of quota: try another time
  }
  const found = best ? { videoId: best.videoId!, duration: best.duration! } : null;
  storage.set(key, found ?? 0);
  return found;
}

// ---------- YouTube playlist import ----------
export async function youtubePlaylist(link: string) {
  const list = await call<{ name: string; owner: string; cover: string | null; items: Song[] }>({ ytlist: link.trim() });
  return { name: list.name, owner: list.owner, cover: list.cover, tracks: list.items.map(toTrack) };
}

// ---------- CSV and pasted lists (no Spotify account or key needed) ----------
type NamedSong = SpotifyList['tracks'][number];

/** RFC 4180-ish CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  // Exportify and TuneMyMusic use commas; some spreadsheet exports use ; or tabs. Go by the header line.
  const first = s.split(/\r?\n/, 1)[0] ?? '';
  const count = (d: string) => first.split(d).length;
  const delim = [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

/**
 * Several artists in one field. Exportify writes them comma-separated with commas inside a name
 * escaped ("A\, B,C" = "A, B" and "C"); others use ";" or ", ". Result: "A, B, C".
 */
function artists(field: string) {
  return field
    .split(/(?<!\\)[,;]/)
    .map((a) => a.replace(/\\,/g, ',').trim())
    .filter(Boolean)
    .join(', ');
}

/**
 * A playlist exported as CSV (Exportify, TuneMyMusic, Soundiiz, a spreadsheet…). Finds the title,
 * artist, length and cover columns by their header names.
 */
export function parsePlaylistCsv(text: string): NamedSong[] {
  const rows = csvRows(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  // Patterns in order of preference: "Artist Name(s)" must win over "Artist URI(s)".
  const col = (...names: RegExp[]) => {
    for (const n of names) {
      const i = head.findIndex((h) => n.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const title = col(/^track name$/, /^track$/, /^title$/, /^song( name)?$/, /^name$/, /track.?name/, /title/);
  const artist = col(/^artist name\(s\)$/, /^artist name$/, /^artists?$/, /^artist.?names?/, /artist(?!.*(uri|id|url))/);
  const ms = col(/duration \(ms\)/, /duration_ms/);
  const secs = col(/^duration$/, /^length$/, /^time$/);
  const cover = col(/^album image url$/, /image url/, /artwork/, /cover/);
  if (title < 0) return [];
  return rows
    .slice(1)
    .map((r) => {
      let duration = 0;
      if (ms >= 0) duration = Math.round(Number(r[ms]) / 1000) || 0;
      else if (secs >= 0) {
        const v = (r[secs] ?? '').trim();
        duration = v.includes(':') ? v.split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(v) || 0;
      }
      const image = cover >= 0 ? (r[cover] ?? '').trim() : '';
      return {
        title: (r[title] ?? '').replace(/\s+/g, ' ').trim(),
        artist: artist >= 0 ? artists(r[artist] ?? '') : '',
        cover: /^https:\/\//.test(image) ? image : null,
        duration,
      };
    })
    .filter((t) => t.title);
}

/** One song per line: "Artist - Title" (also "Title by Artist", or just a title). Numbering is ignored. */
export function parseSongList(text: string): NamedSong[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(line);
      if (dash) return { artist: dash[1].trim(), title: dash[2].trim(), cover: null, duration: 0 };
      const by = /^(.+?)\s+by\s+(.+)$/i.exec(line);
      if (by) return { title: by[1].trim(), artist: by[2].trim(), cover: null, duration: 0 };
      return { title: line, artist: '', cover: null, duration: 0 };
    });
}

// ---------- Spotify import ----------
export function spotifyImport(link: string): Promise<SpotifyList> {
  return call<SpotifyList>({ spotify: link.trim() });
}

/**
 * What to search YouTube for an imported song. Spotify names carry notes that YouTube titles
 * don't: ` - From "Some Movie"`, `[From "..."]`, `(feat. X)`, ` - Remastered 2011`, ` - Live`.
 * Only the first two artists are used.
 */
/** A song title without Spotify's notes: ` - From "..."`, `(feat. X)`, ` - Remastered 2011`… */
export function plainTitle(title: string) {
  const t = title
    .replace(/\s*[([]\s*(?:from|feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(?:from\s.*|.*\bremaster(?:ed)?\b.*|.*\bversion\b.*|live\b.*|radio edit.*|single edit.*|mono|stereo)$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return t || title;
}

export function searchText(title: string, artist: string, titleFirst = false) {
  const t = plainTitle(title);
  const a = artist
    .split(/,\s*/)
    .slice(0, 2)
    .join(' ')
    .trim();
  return (titleFirst ? `${t} ${a}` : `${a} ${t}`).trim();
}

/** Imported songs carry only a name; the YouTube video is looked up when the song is about to play. */
export function lookupTrack(t: SpotifyList['tracks'][number], i: number, listId: string, source = 'Spotify'): Track {
  return {
    id: `sp:${listId}:${i}:${t.artist}:${t.title}`.slice(0, 200),
    title: t.title,
    artist: t.artist || '—',
    cover: t.cover,
    url: '',
    query: searchText(t.title, t.artist),
    duration: t.duration || undefined,
    source,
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
  let results = await youtubeSearch(track.query);
  // Nothing found: YouTube's search can depend on word order ("PHUMIN นายหญิง" found nothing,
  // "นายหญิง PHUMIN" found the MV). One more try with the title first.
  if (!results.length && track.artist && track.artist !== '—') {
    const again = searchText(track.title, track.artist, true);
    if (again.toLowerCase() !== track.query.toLowerCase()) results = await youtubeSearch(again);
  }
  if (!results.length) return null;
  const want = track.duration ?? 0;
  const best =
    (want && results.find((r) => r.duration && Math.abs(r.duration - want) <= Math.max(15, want * 0.1))) ||
    results.find((r) => !r.duration || r.duration < 900) ||
    results[0];
  storage.set(key, best.videoId!);
  return pick(best.videoId!, best.cover ?? undefined);
}

// ---------- videos that can no longer play (removed, made private, embedding turned off) ----------
const OK_KEY = (id: string) => `asm:music:ok:${id}`;
const WEEK = 7 * DAY;

/** Remembers that a video failed to play here (the player said so), so scans and searches skip it. */
export function markBroken(videoId: string) {
  storage.set(OK_KEY(videoId), { at: Date.now(), broken: true });
}

/** Which of these videos can't be played any more. Asks the server 50 at a time; answers kept a week. */
export async function checkVideos(ids: string[], onProgress?: (done: number, all: number) => void): Promise<Set<string>> {
  const broken = new Set<string>();
  const ask: string[] = [];
  for (const id of new Set(ids)) {
    const hit = storage.get<{ at: number; broken: boolean }>(OK_KEY(id));
    if (hit && Date.now() - hit.at < WEEK) {
      if (hit.broken) broken.add(id);
    } else ask.push(id);
  }
  const all = ask.length;
  onProgress?.(0, all);
  for (let i = 0; i < ask.length; i += 50) {
    const part = ask.slice(i, i + 50);
    const { broken: bad } = await call<{ broken: string[] }>({ check: part.join(',') });
    const badSet = new Set(bad);
    for (const id of part) {
      storage.set(OK_KEY(id), { at: Date.now(), broken: badSet.has(id) });
      if (badSet.has(id)) broken.add(id);
    }
    onProgress?.(Math.min(i + 50, all), all);
  }
  return broken;
}

/** The best of `results` for `track`: not a known-bad video, close in length, not an hour-long mix. */
export function pickReplacement(track: Track, results: Track[], bad: Set<string>): Track | null {
  const ok = results.filter((r) => r.videoId && !bad.has(r.videoId) && r.videoId !== track.videoId);
  if (!ok.length) return null;
  const want = track.duration ?? 0;
  const best =
    (want && ok.find((r) => r.duration && Math.abs(r.duration - want) <= Math.max(15, want * 0.1))) ||
    ok.find((r) => !r.duration || r.duration < 900) ||
    null;
  if (!best) return null;
  // Same song, same id (so it stays put in playlists and Liked): just another video of it.
  return { ...track, videoId: best.videoId, duration: best.duration ?? track.duration, cover: best.cover ?? track.cover, query: undefined, mv: undefined };
}

/** Another video of the same song, for one whose video can't be played. */
export async function findReplacement(track: Track): Promise<Track | null> {
  const bad = new Set<string>();
  if (track.videoId) bad.add(track.videoId);
  for (const t of [searchText(track.title, track.artist), searchText(track.title, track.artist, true)]) {
    let results: Track[];
    try {
      results = await youtubeSearch(t);
    } catch {
      return null;
    }
    // Leave out results already known to be broken.
    for (const r of results) {
      const hit = r.videoId ? storage.get<{ broken: boolean }>(OK_KEY(r.videoId)) : null;
      if (hit?.broken) bad.add(r.videoId!);
    }
    const found = pickReplacement(track, results, bad);
    if (found) {
      if (track.query === undefined) {
        // A Spotify song matched earlier keeps its match under its search words: point it at the new video.
        const key = `asm:music:match:${searchText(track.title, track.artist).toLowerCase()}`;
        if (storage.get<string>(key) === track.videoId) storage.set(key, found.videoId!);
      }
      return found;
    }
  }
  return null;
}
