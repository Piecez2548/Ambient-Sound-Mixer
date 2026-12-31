// Vercel Function for the music player:
//   ?q=<text>                 YouTube song search (Music category) with durations   (101 quota units, cached 30 days)
//   ?chart=<region>           YouTube's most popular music videos in a country      (1 quota unit, cached 6 hours)
//   ?check=<id,id,...>        which of up to 50 videos can no longer be played        (1 quota unit, cached 1 day)
//   ?ytlist=<link or id>      a public YouTube / YouTube Music playlist                (~1 unit per 50 songs, cached 1 hour)
//   ?spotify=<link or uri>    a Spotify playlist or album's track list (names only; Spotify gives no audio;
//                             Spotify only lets Premium accounts create the needed app keys)
//
// Keys stay on the server: YOUTUBE_API_KEY, and SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET for imports.
// Every answer is kept in Upstash Redis (the store cloud sync uses), so a query anyone asked
// before costs nothing, survives deploys, and still works after the day's YouTube quota is gone.

import { overLimit, tooMany } from './_limit.js';

const PROD_ORIGIN = 'https://ambient-sound-mixer-lake.vercel.app';
const ALLOWED_ORIGINS = new Set([PROD_ORIGIN, 'http://localhost:5173', 'http://127.0.0.1:47821', 'http://localhost:47821']);
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

function json(body: unknown, status: number, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra },
  });
}

// ---------- Redis cache (best effort: any problem just means no cache) ----------
function redisConfig() {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}
async function redis(command: (string | number)[]) {
  const cfg = redisConfig();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(2500),
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok || body?.error) throw new Error('redis');
  return body.result;
}
async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const raw = (await redis(['GET', key])) as string | null;
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
async function cachePut(key: string, value: unknown, ttlSeconds: number) {
  try {
    await redis(['SET', key, JSON.stringify(value), 'EX', ttlSeconds]);
  } catch {
    /* best effort */
  }
}

// ---------- YouTube ----------
export interface Song {
  id: string; // video id
  title: string;
  channel: string;
  thumbnail: string;
  duration: number; // seconds, 0 if unknown
}

function decode(s: string) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
/** ISO 8601 "PT3M20S" -> 200 */
function seconds(iso: string | undefined) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? '');
  if (!m) return 0;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}
const thumb = (it: any, id: string) =>
  it.snippet?.thumbnails?.high?.url ?? it.snippet?.thumbnails?.medium?.url ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

async function youtube(path: string, params: Record<string, string>) {
  const key = (process.env.YOUTUBE_API_KEY ?? process.env.VITE_YOUTUBE_API_KEY ?? '').trim();
  if (!key) throw Object.assign(new Error('Server is missing YOUTUBE_API_KEY'), { status: 500 });
  // The key keeps its website restriction; identify as the production site.
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key })}`, {
    headers: { Referer: `${PROD_ORIGIN}/` },
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok) {
    const reason: string | undefined = body?.error?.errors?.[0]?.reason;
    const daily = reason === 'quotaExceeded' || /per day/i.test(body?.error?.message ?? '');
    throw Object.assign(
      new Error(daily ? 'YouTube search limit reached for today — try again tomorrow' : body?.error?.message ?? `YouTube error ${res.status}`),
      { status: res.status, reason },
    );
  }
  return body;
}

async function searchSongs(q: string): Promise<Song[]> {
  const found = await youtube('search', {
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10', // Music
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    safeSearch: 'moderate',
    maxResults: '20',
    q,
  });
  const ids: string[] = (found.items ?? []).map((it: any) => it?.id?.videoId).filter(Boolean);
  if (!ids.length) return [];
  // Durations (1 unit for all of them) so long mixes can be told apart from songs.
  const details = await youtube('videos', { part: 'snippet,contentDetails', id: ids.join(','), maxResults: '50' });
  const byId = new Map<string, any>((details.items ?? []).map((it: any) => [it.id, it]));
  return ids
    .map((id) => byId.get(id))
    .filter((it) => it && it.snippet?.liveBroadcastContent === 'none')
    .map((it) => ({
      id: it.id,
      title: decode(it.snippet.title ?? ''),
      channel: decode(it.snippet.channelTitle ?? ''),
      thumbnail: thumb(it, it.id),
      duration: seconds(it.contentDetails?.duration),
    }));
}

async function chart(region: string): Promise<Song[]> {
  const get = (category?: string) =>
    youtube('videos', {
      part: 'snippet,contentDetails',
      chart: 'mostPopular',
      regionCode: region,
      maxResults: '30',
      ...(category ? { videoCategoryId: category } : {}),
    });
  // Some countries have no Music chart; then take the general one.
  const body = await get('10').catch(() => get());
  return (body.items ?? []).map((it: any) => ({
    id: it.id,
    title: decode(it.snippet.title ?? ''),
    channel: decode(it.snippet.channelTitle ?? ''),
    thumbnail: thumb(it, it.id),
    duration: seconds(it.contentDetails?.duration),
  }));
}

// ---------- a public YouTube / YouTube Music playlist (about 1 quota unit per 50 songs) ----------
export interface YouTubeList {
  name: string;
  owner: string;
  cover: string | null;
  items: Song[];
}

function parseYouTubeList(input: string): string | null {
  const m = /[?&]list=([\w-]{10,64})/.exec(input);
  if (m) return m[1];
  return /^(PL|OL|FL|RD|UU|LL)[\w-]{8,62}$/.test(input) ? input : null;
}

async function youtubeList(input: string): Promise<YouTubeList> {
  const id = parseYouTubeList(input);
  if (!id) throw Object.assign(new Error('That doesn’t look like a YouTube playlist link (it should contain “list=”)'), { status: 400 });
  const meta = await youtube('playlists', { part: 'snippet', id, maxResults: '1' });
  const info = meta.items?.[0];
  if (!info) throw Object.assign(new Error('YouTube didn’t return this playlist. It may be private, or a personal mix that only works when you’re signed in.'), { status: 404 });
  const ids: string[] = [];
  let pageToken = '';
  while (ids.length < 500) {
    const page = await youtube('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: '50', ...(pageToken ? { pageToken } : {}) });
    for (const it of page.items ?? []) if (it.contentDetails?.videoId) ids.push(it.contentDetails.videoId);
    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }
  // Titles, durations, and whether each video still exists and can be embedded (1 unit per 50).
  const items: Song[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const details = await youtube('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: '50' });
    const byId = new Map<string, any>((details.items ?? []).map((it: any) => [it.id, it]));
    for (const vid of ids.slice(i, i + 50)) {
      const it = byId.get(vid);
      if (!it || it.status?.embeddable === false || it.snippet?.liveBroadcastContent !== 'none') continue; // deleted, private or live
      items.push({ id: vid, title: decode(it.snippet.title ?? ''), channel: decode(it.snippet.channelTitle ?? ''), thumbnail: thumb(it, vid), duration: seconds(it.contentDetails?.duration) });
    }
  }
  return {
    name: decode(info.snippet?.title ?? 'YouTube playlist'),
    owner: decode(info.snippet?.channelTitle ?? ''),
    cover: info.snippet?.thumbnails?.high?.url ?? info.snippet?.thumbnails?.medium?.url ?? null,
    items,
  };
}

// ---------- Spotify (track names only) ----------
export interface SpotifyList {
  name: string;
  owner: string;
  cover: string | null;
  tracks: { title: string; artist: string; cover: string | null; duration: number }[];
}

let spotifyToken: { value: string; until: number } | null = null;
async function spotifyAuth() {
  const id = process.env.SPOTIFY_CLIENT_ID?.trim();
  const secret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!id || !secret) {
    // Names only (never values), so a missing or misnamed variable is easy to spot.
    const missing = [!id && 'SPOTIFY_CLIENT_ID', !secret && 'SPOTIFY_CLIENT_SECRET'].filter(Boolean).join(', ');
    const similar = Object.keys(process.env).filter((k) => /spotify/i.test(k));
    throw Object.assign(
      new Error(`Spotify import isn’t set up on the server yet (missing ${missing}${similar.length ? `; found ${similar.join(', ')}` : ''})`),
      { status: 503, reason: 'spotifyNotConfigured' },
    );
  }
  if (spotifyToken && Date.now() < spotifyToken.until) return spotifyToken.value;
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) throw Object.assign(new Error('Spotify sign-in failed'), { status: 502 });
  spotifyToken = { value: body.access_token, until: Date.now() + (Number(body.expires_in) - 60) * 1000 };
  return spotifyToken.value;
}
async function spotify(url: string) {
  const res = await fetch(url.startsWith('http') ? url : `https://api.spotify.com/v1/${url}`, {
    headers: { Authorization: `Bearer ${await spotifyAuth()}` },
  });
  const body: any = await res.json().catch(() => null);
  if (res.status === 404)
    throw Object.assign(new Error('Spotify didn’t return this list. Playlists made by Spotify itself (editorial and personal mixes) can’t be imported; your own and other people’s public playlists can.'), { status: 404, reason: 'spotifyNotFound' });
  if (!res.ok) throw Object.assign(new Error(body?.error?.message ?? `Spotify error ${res.status}`), { status: res.status });
  return body;
}

/** open.spotify.com/playlist/<id>?si=…, spotify:album:<id>, or a bare playlist id */
function parseSpotify(input: string): { kind: 'playlist' | 'album'; id: string } | null {
  const m = /(playlist|album)[/:]([A-Za-z0-9]{10,40})/.exec(input);
  if (m) return { kind: m[1] as 'playlist' | 'album', id: m[2] };
  return /^[A-Za-z0-9]{22}$/.test(input) ? { kind: 'playlist', id: input } : null;
}

const MAX_TRACKS = 500;
async function spotifyList(input: string): Promise<SpotifyList> {
  const ref = parseSpotify(input);
  if (!ref) throw Object.assign(new Error('That doesn’t look like a Spotify playlist or album link'), { status: 400 });
  const imageOf = (images: any[] | undefined) => images?.[0]?.url ?? null;
  if (ref.kind === 'album') {
    const a = await spotify(`albums/${ref.id}?market=TH`);
    const cover = imageOf(a.images);
    const tracks: SpotifyList['tracks'] = [];
    let page = a.tracks;
    while (page && tracks.length < MAX_TRACKS) {
      for (const t of page.items ?? []) {
        tracks.push({ title: t.name, artist: (t.artists ?? []).map((x: any) => x.name).join(', '), cover, duration: Math.round((t.duration_ms ?? 0) / 1000) });
      }
      page = page.next ? await spotify(page.next) : null;
    }
    return { name: a.name, owner: (a.artists ?? []).map((x: any) => x.name).join(', '), cover, tracks };
  }
  const p = await spotify(`playlists/${ref.id}?market=TH`);
  const tracks: SpotifyList['tracks'] = [];
  let page = p.tracks;
  while (page && tracks.length < MAX_TRACKS) {
    for (const item of page.items ?? []) {
      const t = item?.track;
      if (!t || t.type !== 'track' || !t.name) continue; // skips podcasts and removed songs
      tracks.push({
        title: t.name,
        artist: (t.artists ?? []).map((x: any) => x.name).join(', '),
        cover: imageOf(t.album?.images),
        duration: Math.round((t.duration_ms ?? 0) / 1000),
      });
    }
    page = page.next ? await spotify(page.next) : null;
  }
  return { name: p.name, owner: p.owner?.display_name ?? '', cover: imageOf(p.images), tracks };
}

// ---------- which videos still play here (1 quota unit for up to 50) ----------
/**
 * Of `ids`, the ones that can't be played in the app any more: removed, made private, embedding
 * switched off, or a live stream. A video missing from YouTube's answer is gone.
 */
async function brokenVideos(ids: string[]): Promise<string[]> {
  const body = await youtube('videos', { part: 'status,snippet', id: ids.join(','), maxResults: '50' });
  const ok = new Set<string>();
  for (const it of body.items ?? []) {
    const s = it.status ?? {};
    if (s.embeddable !== false && s.privacyStatus !== 'private' && s.uploadStatus !== 'rejected' && s.uploadStatus !== 'deleted' && it.snippet?.liveBroadcastContent === 'none')
      ok.add(it.id);
  }
  return ids.filter((id) => !ok.has(id));
}

// ---------- handler ----------
export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && !ALLOWED_ORIGINS.has(origin) && !/^https:\/\/ambient-sound-mixer-[\w-]+\.vercel\.app$/.test(origin)) {
    return json({ error: 'Origin not allowed' }, 403);
  }
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
  const region = (url.searchParams.get('chart') ?? '').trim().toUpperCase();
  const sp = (url.searchParams.get('spotify') ?? '').trim().slice(0, 300);
  const ytl = (url.searchParams.get('ytlist') ?? '').trim().slice(0, 300);
  const check = [...new Set((url.searchParams.get('check') ?? '').split(',').filter((id) => /^[\w-]{11}$/.test(id)))].slice(0, 50);

  try {
    if (check.length) {
      const key = `asm:music:v1:check:${[...check].sort().join(',')}`;
      const hit = await cacheGet<string[]>(key);
      if (hit) return json({ broken: hit }, 200, { 'Cache-Control': 'public, s-maxage=86400' });
      const wait = await overLimit(request, 'lookup');
      if (wait) return tooMany(wait, CORS);
      const broken = await brokenVideos(check);
      await cachePut(key, broken, 86400);
      return json({ broken }, 200, { 'Cache-Control': 'public, s-maxage=86400' });
    }
    if (q) {
      const key = `asm:music:v1:search:${q.toLowerCase()}`;
      const hit = await cacheGet<Song[]>(key);
      if (hit) return json({ items: hit }, 200, { 'Cache-Control': 'public, s-maxage=604800', 'X-Search-Cache': 'redis' });
      const wait = await overLimit(request, 'search');
      if (wait) return tooMany(wait, CORS);
      const items = await searchSongs(q);
      if (items.length) await cachePut(key, items, 30 * 86400);
      // An empty answer may be a passing hiccup: the CDN keeps it for minutes, not a week.
      const cdn = items.length ? 'public, s-maxage=604800' : 'public, s-maxage=600';
      return json({ items }, 200, { 'Cache-Control': cdn, 'X-Search-Cache': 'miss' });
    }
    if (region) {
      if (!/^[A-Z]{2}$/.test(region)) return json({ error: 'Bad region' }, 400);
      const key = `asm:music:v1:chart:${region}`;
      const hit = await cacheGet<Song[]>(key);
      if (hit) return json({ items: hit }, 200, { 'Cache-Control': 'public, s-maxage=3600' });
      const wait = await overLimit(request, 'lookup');
      if (wait) return tooMany(wait, CORS);
      const items = await chart(region);
      if (items.length) await cachePut(key, items, 6 * 3600);
      return json({ items }, 200, { 'Cache-Control': 'public, s-maxage=3600' });
    }
    if (sp) {
      const ref = parseSpotify(sp);
      const key = ref ? `asm:music:v1:spotify:${ref.kind}:${ref.id}` : '';
      const hit = key ? await cacheGet<SpotifyList>(key) : null;
      if (hit) return json(hit, 200);
      const wait = await overLimit(request, 'lookup');
      if (wait) return tooMany(wait, CORS);
      const list = await spotifyList(sp);
      await cachePut(key, list, 3600);
      return json(list, 200);
    }
    if (ytl) {
      const id = parseYouTubeList(ytl);
      const key = id ? `asm:music:v1:ytlist:${id}` : '';
      const hit = key ? await cacheGet<YouTubeList>(key) : null;
      if (hit) return json(hit, 200);
      const wait = await overLimit(request, 'lookup');
      if (wait) return tooMany(wait, CORS);
      const list = await youtubeList(ytl);
      await cachePut(key, list, 3600);
      return json(list, 200);
    }
    return json({ error: 'Missing q, chart, check, ytlist or spotify' }, 400);
  } catch (e: any) {
    return json({ error: e?.message ?? 'Error', reason: e?.reason }, e?.status ?? 500, { 'Cache-Control': 'public, s-maxage=120' });
  }
}
