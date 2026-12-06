import { describe, expect, it } from 'vitest';
import type { Track } from '../state/usePlayer';
import { buildPlaylistUrl, findSamePlaylist, readSharedPlaylist, shareableCount } from './sharePlaylist';

const yt: Track = { id: 'yt:abcdefghijk', title: 'นายหญิง', artist: 'PHUMIN', cover: 'x', url: '', videoId: 'abcdefghijk', duration: 212.4, source: 'YouTube' };
const au: Track = { id: 'audius:Q1w2', title: 'Rain', artist: 'Lo', cover: 'https://img/a.jpg', url: 'https://api.audius.co/v1/tracks/Q1w2/stream', duration: 90, source: 'Audius' };
const sp: Track = { id: 'sp:1:0:A:B', title: 'B', artist: 'A', cover: null, url: '', query: 'A B', source: 'Spotify' };
const file: Track = { id: 'file:1', title: 'Mine', artist: '', cover: null, url: 'blob:x', source: 'File' };

describe('playlist share links', () => {
  it('round-trips YouTube, Audius and unmatched Spotify songs, leaving out local files', async () => {
    const url = await buildPlaylistUrl('เพลงชิล', [yt, au, sp, file]);
    expect(url).toContain('#plz=');
    expect(shareableCount([yt, au, sp, file])).toBe(3);
    const got = (await readSharedPlaylist(new URL(url).hash))!;
    expect(got.name).toBe('เพลงชิล');
    expect(got.tracks.map((t) => t.id)).toEqual(['yt:abcdefghijk', 'audius:Q1w2', 'q:A B']);
    expect(got.tracks[0]).toMatchObject({ videoId: 'abcdefghijk', title: 'นายหญิง', duration: 212 });
    expect(got.tracks[1].url).toContain('/tracks/Q1w2/stream');
    expect(got.tracks[2].query).toBe('A B');
  });

  it('ignores missing, broken or empty links', async () => {
    expect(await readSharedPlaylist('')).toBeNull();
    expect(await readSharedPlaylist('#pl=!!!')).toBeNull();
    expect(await readSharedPlaylist('#plz=AAAA')).toBeNull();
    expect(await readSharedPlaylist(new URL(await buildPlaylistUrl('x', [file])).hash)).toBeNull();
  });

  it('still reads older uncompressed #pl= links', async () => {
    const json = JSON.stringify({ v: 1, n: 'old', t: [['y', 'abcdefghijk', 'T', 'A', 100]] });
    const b64 = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const got = (await readSharedPlaylist(`#pl=${b64}`))!;
    expect(got.name).toBe('old');
    expect(got.tracks[0].videoId).toBe('abcdefghijk');
  });

  it('packs a long playlist into a much shorter link', async () => {
    const many = Array.from({ length: 300 }, (_, i): Track => ({
      ...yt, id: `yt:v${String(i).padStart(10, '0')}`, videoId: `v${String(i).padStart(10, '0')}`, title: `Song number ${i}`, artist: 'Same Artist',
    }));
    const url = await buildPlaylistUrl('big', many);
    expect((await readSharedPlaylist(new URL(url).hash))!.tracks).toHaveLength(300);
    const plain = btoa(JSON.stringify({ v: 1, n: 'big', t: many.map((t) => ['y', t.videoId, t.title, t.artist, 212]) }));
    expect(url.length).toBeLessThan(plain.length / 2);
  });
});

describe('findSamePlaylist', () => {
  const lib = [
    { id: 'p1', name: 'Other', tracks: [yt] },
    { id: 'p2', name: 'Mine', tracks: [au, file, yt] },
  ];
  it('finds a playlist with the same songs in any order, ignoring your own files', () => {
    expect(findSamePlaylist(lib, [yt, au])?.id).toBe('p2');
  });
  it('finds nothing when the songs differ or the list is empty', () => {
    expect(findSamePlaylist(lib, [yt, au, sp])).toBeUndefined();
    expect(findSamePlaylist(lib, [au])).toBeUndefined();
    expect(findSamePlaylist(lib, [])).toBeUndefined();
  });
});
