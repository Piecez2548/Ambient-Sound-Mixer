import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../state/usePlayer';
import { blendMatch, blendTracks, buildBlendUrl, hasBlend, myTaste, readBlend, sharedArtists, type Taste } from './blend';
import { buildMixes, quickMixes, seededShuffle } from './mixes';
import { combine, readArchive, readStats, recordPlay, type Stats } from './stats';
import { avoidKeys, recordSkip, tasteArtists, type TasteInput } from './taste';
import { persona, peakPart } from '../components/music/recap';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}
let n = 0;
/** A YouTube song with an 11-character video id. */
const song = (title: string, artist: string): Track => {
  const id = `v${String(n++).padStart(10, '0')}`;
  return { id: `yt:${id}`, title, artist, cover: null, url: '', videoId: id, source: 'YouTube' };
};
const emptyStats = (): Stats => ({ month: '2026-12', plays: 0, seconds: 0, songs: {}, artists: {}, day: '2026-12-06', today: [] });
const input = (over: Partial<TasteInput> = {}): TasteInput => ({ stats: emptyStats(), liked: [], history: [], playlists: [], ...over });

beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('stats archive', () => {
  it('keeps last month for the recap when a new month starts', () => {
    const nov = new Date(2026, 10, 20, 21);
    recordPlay(song('A', 'PUN'), 200, nov);
    recordPlay(song('A', 'PUN'), 200, nov);
    recordPlay(song('B', 'Coldplay'), 100, new Date(2026, 10, 21, 8));
    const dec = new Date(2026, 11, 1, 9);
    expect(readStats(dec).plays).toBe(0);
    const [m] = readArchive();
    expect(m).toMatchObject({ month: '2026-11', plays: 3, days: 2, artistCount: 2 });
    expect(m.songs[0]).toMatchObject({ title: 'A', count: 2 });
    expect(m.hours[21]).toBe(2);
    readStats(dec); // reading again doesn't archive twice
    expect(readArchive()).toHaveLength(1);
  });

  it('adds months up into a year', () => {
    const a = { month: '2026-10', plays: 2, seconds: 60, days: 1, hours: Array(24).fill(0), songs: [], artists: [{ name: 'PUN', count: 2 }], artistCount: 1 };
    const b = { ...a, month: '2026-11', plays: 3, artists: [{ name: 'PUN', count: 1 }, { name: 'Lo', count: 2 }], artistCount: 2 };
    const y = combine([a, b], '2026');
    expect(y).toMatchObject({ month: '2026', plays: 5, seconds: 120, days: 2, artistCount: 2 });
    expect(y.artists[0]).toEqual({ name: 'PUN', count: 3 });
  });
});

describe('taste', () => {
  it('avoids hidden songs, songs skipped more than played, and artists always skipped', () => {
    const s = song('Skip me', 'X');
    recordSkip(s);
    recordSkip(s);
    for (const t of ['a', 'b', 'c', 'd']) recordSkip(song(t, 'Nope'));
    const keys = avoidKeys([{ key: 'hid|y', title: 'Hid', artist: 'Y' }], emptyStats());
    expect(keys).toContain('play:hid|y');
    expect(keys).toContain('play:skipme|x');
    expect(keys).toContain('artist:nope');
  });

  it('ranks artists by likes, plays and playlists', () => {
    const liked = [song('1', 'PUN'), song('2', 'PUN')];
    const list = tasteArtists(input({ liked, playlists: [{ tracks: [song('3', 'Lo')] }] }));
    expect(list.map((a) => a.name)).toEqual(['PUN', 'Lo']);
    expect(list[0].known).toHaveLength(2);
  });
});

describe('mixes', () => {
  it('shuffles the same way all day', () => {
    const l = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(l, 'a')).toEqual(seededShuffle(l, 'a'));
    expect([...seededShuffle(l, 'a')].sort()).toEqual(l);
  });

  it('makes "liked, not heard lately" without searching, leaving out hidden songs', () => {
    const liked = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((t) => song(t, 'PUN'));
    const [mix] = quickMixes(input({ liked, history: [liked[0]] }), new Set(['play:b|pun']));
    expect(mix.kind).toBe('rediscover');
    expect(mix.tracks.map((t) => t.title).sort()).toEqual(['c', 'd', 'e', 'f', 'g']);
  });

  it('builds Daily Mixes and new songs from your artists', async () => {
    const liked = [...['1', '2', '3'].map((t) => song(t, 'PUN')), ...['4', '5', '6'].map((t) => song(t, 'Lo'))];
    const fetchArtist = async (name: string) => ['n1', 'n2', 'n3', 'n4'].map((t) => song(`${name} ${t}`, name));
    const mixes = await buildMixes(input({ liked }), new Set(), { now: new Date(2026, 11, 6), fetchArtist });
    const daily = mixes.filter((m) => m.kind === 'daily');
    expect(daily.length).toBeGreaterThanOrEqual(1);
    expect(daily[0].tracks.length).toBeGreaterThanOrEqual(5);
    const discover = mixes.find((m) => m.kind === 'discover')!;
    expect(discover.tracks.every((t) => / n\d$/.test(t.title))).toBe(true);
  });
});

describe('blend', () => {
  const mine: Taste = { name: 'Me', artists: [{ name: 'PUN', weight: 100 }, { name: 'Lo', weight: 40 }], tracks: [song('a', 'PUN'), song('b', 'Lo')] };
  const theirs: Taste = { name: 'Fon', artists: [{ name: 'PUN', weight: 80 }, { name: 'Zom', weight: 100 }], tracks: [song('a', 'PUN'), song('z', 'Zom')] };

  it('round-trips a taste through a link', async () => {
    const t = myTaste('Fon', input({ liked: [song('x', 'PUN'), song('y', 'Lo'), song('z', 'Zom')] }));
    const url = await buildBlendUrl(t);
    const hash = new URL(url).hash;
    expect(hasBlend(hash)).toBe(true);
    const got = (await readBlend(hash))!;
    expect(got.name).toBe('Fon');
    expect(got.tracks.map((s) => s.title)).toEqual(['x', 'y', 'z']);
    expect(got.artists[0].name).toBe('PUN');
    expect(await readBlend('#plz=abc')).toBeNull();
  });

  it('scores the match and finds shared artists', () => {
    expect(blendMatch(mine, mine)).toBe(100);
    const m = blendMatch(mine, theirs);
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThan(100);
    expect(sharedArtists(mine, theirs)).toEqual(['PUN']);
  });

  it('puts songs you both have first, then takes turns', () => {
    expect(blendTracks(mine, theirs).map((t) => t.title)).toEqual(['a', 'z', 'b']);
  });
});

describe('recap', () => {
  it('finds when you listen most and what kind of listener you are', () => {
    const hours = Array(24).fill(0);
    hours[22] = 5;
    hours[8] = 2;
    expect(peakPart(hours)).toBe(3);
    expect(peakPart(Array(24).fill(0))).toBe(-1);
    const base = { month: '2026-12', seconds: 0, days: 1, hours, songs: [], artistCount: 3 };
    expect(persona({ ...base, plays: 20, artists: [{ name: 'PUN', count: 12 }] })).toMatchObject({ kind: 'loyal', a: 'PUN', p: 60 });
    expect(persona({ ...base, plays: 20, artists: [], artistCount: 18 }).kind).toBe('explorer');
  });
});
