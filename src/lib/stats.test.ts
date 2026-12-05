import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playedToday, readStats, recordPlay, topArtists, topSongs, addListening } from './stats';
import type { Track } from '../state/usePlayer';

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
const song = (id: string, title: string, artist: string): Track => ({ id, title, artist, cover: null, url: '', videoId: id, source: 'YouTube' });

beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('listening stats', () => {
  const dec5 = new Date(2026, 11, 5, 10);
  it('counts plays, time, top songs and artists for the month', () => {
    recordPlay(song('a', 'HPNY', 'PUN'), 30, dec5);
    recordPlay(song('b', 'HPNY (Official MV)'.replace(' (Official MV)', ''), 'PUN'), 30, dec5); // same song, other video
    recordPlay(song('c', 'Yellow', 'Coldplay'), 30, dec5);
    addListening(60, dec5);
    const s = readStats(dec5);
    expect(s.plays).toBe(3);
    expect(s.seconds).toBe(150);
    expect(topSongs(s)[0]).toMatchObject({ title: 'HPNY', count: 2 });
    expect(topArtists(s)).toEqual([
      { name: 'PUN', count: 2 },
      { name: 'Coldplay', count: 1 },
    ]);
  });
  it('remembers what was played today, and starts afresh the next day and month', () => {
    recordPlay(song('a', 'HPNY', 'PUN feat. X'), 30, dec5);
    expect([...playedToday(dec5)]).toEqual(['hpny|pun']);
    expect([...playedToday(new Date(2026, 11, 6, 9))]).toEqual([]);
    expect(readStats(new Date(2026, 11, 6)).plays).toBe(1); // same month
    expect(readStats(new Date(2027, 0, 2)).plays).toBe(0); // new month
  });
});
