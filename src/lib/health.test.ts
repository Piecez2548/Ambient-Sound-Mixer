import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../state/usePlayer';
import { checkVideos, findReplacement, markBroken, pickReplacement } from './music';
import { applyFixes } from '../components/music/healthDialog';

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
const vid = (n: number) => `v${String(n).padStart(10, '0')}`;
const song = (n: number, duration = 200): Track => ({ id: `yt:${vid(n)}`, title: `Song ${n}`, artist: 'PUN', cover: null, url: '', videoId: vid(n), duration, source: 'YouTube' });
const reply = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
afterEach(() => vi.unstubAllGlobals());

describe('broken videos', () => {
  it('asks the server 50 at a time and remembers the answers', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => vid(i));
    const fetch = vi.fn((url: string) => {
      const asked = new URL(url).searchParams.get('check')!.split(',');
      return reply({ broken: asked.filter((id) => id === vid(3) || id === vid(55)) });
    });
    vi.stubGlobal('fetch', fetch);
    const bad = await checkVideos(ids);
    expect([...bad].sort()).toEqual([vid(3), vid(55)]);
    expect(fetch).toHaveBeenCalledTimes(2);
    // Asked again: answered from what was remembered.
    expect([...(await checkVideos(ids))].sort()).toEqual([vid(3), vid(55)]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('picks another video of the same song, close in length, keeping the song id', () => {
    const t = song(1, 200);
    const results = [song(1, 200), { ...song(2, 3600) }, { ...song(3, 205), cover: 'c.jpg' }];
    const got = pickReplacement(t, results, new Set())!;
    expect(got.id).toBe(t.id);
    expect(got.videoId).toBe(vid(3));
    expect(got.cover).toBe('c.jpg');
    expect(pickReplacement(t, results, new Set([vid(3)]))).toBeNull(); // only an hour-long mix left
  });

  it('skips results already known to be broken', async () => {
    markBroken(vid(7));
    vi.stubGlobal('fetch', vi.fn(() => reply({ items: [{ id: vid(7), title: 'PUN - Song 1', channel: 'PUN', thumbnail: '', duration: 200 }, { id: vid(8), title: 'PUN - Song 1', channel: 'PUN', thumbnail: '', duration: 198 }] })));
    expect((await findReplacement(song(1)))?.videoId).toBe(vid(8));
  });

  it('fixes a list, optionally leaving out songs with no other video', () => {
    const [a, b, c] = [song(1), song(2), song(3)];
    const fixes = new Map<string, Track | null>([
      [a.id, { ...a, videoId: vid(9) }],
      [b.id, null],
    ]);
    expect(applyFixes([a, b, c], fixes, false).map((t) => t.videoId)).toEqual([vid(9), vid(2), vid(3)]);
    expect(applyFixes([a, b, c], fixes, true).map((t) => t.videoId)).toEqual([vid(9), vid(3)]);
  });
});

describe('crossfade timing', () => {
  it('gets the next video ready, then starts fading, and leaves short songs alone', async () => {
    const { crossfadeStep, crossfadeLevels, CROSSFADE_CUE } = await import('./timing');
    expect(crossfadeStep(100, 200, 6, 1)).toBe('none');
    expect(crossfadeStep(200 - 1 - 6 - CROSSFADE_CUE + 0.5, 200, 6, 1)).toBe('cue');
    expect(crossfadeStep(193.5, 200, 6, 1)).toBe('start');
    expect(crossfadeStep(30, 40, 6)).toBe('none'); // too short
    expect(crossfadeStep(190, 200, 0)).toBe('none'); // off
    const [down, up] = crossfadeLevels(0.5);
    expect(down).toBeCloseTo(up);
    expect(down * down + up * up).toBeCloseTo(1);
    expect(crossfadeLevels(1)[0]).toBeCloseTo(0);
  });
});
