import { describe, expect, it } from 'vitest';
import { rankVersions, type LrcItem } from './lyrics';

const item = (duration: number, synced: string | null = `[00:10.00] line ${duration}`): LrcItem => ({
  trackName: 'Song',
  artistName: 'Artist',
  duration,
  instrumental: false,
  plainLyrics: 'line',
  syncedLyrics: synced,
});

describe('rankVersions', () => {
  it('puts versions about as long as the song first, closest first', () => {
    const got = rankVersions([item(200), item(272), item(231), item(268)], 271);
    expect(got.map((i) => i.duration)).toEqual([272, 268, 200, 231]);
  });

  it('drops versions without timing and the same upload twice', () => {
    const got = rankVersions([item(200), item(200), item(210, null), item(220)]);
    expect(got.map((i) => i.duration)).toEqual([200, 220]);
  });
});
