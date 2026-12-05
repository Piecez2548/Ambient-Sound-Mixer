import { describe, expect, it } from 'vitest';
import type { Track } from '../state/usePlayer';
import { buildPlaylistUrl, readSharedPlaylist, shareableCount } from './sharePlaylist';

const yt: Track = { id: 'yt:abcdefghijk', title: 'นายหญิง', artist: 'PHUMIN', cover: 'x', url: '', videoId: 'abcdefghijk', duration: 212.4, source: 'YouTube' };
const au: Track = { id: 'audius:Q1w2', title: 'Rain', artist: 'Lo', cover: 'https://img/a.jpg', url: 'https://api.audius.co/v1/tracks/Q1w2/stream', duration: 90, source: 'Audius' };
const sp: Track = { id: 'sp:1:0:A:B', title: 'B', artist: 'A', cover: null, url: '', query: 'A B', source: 'Spotify' };
const file: Track = { id: 'file:1', title: 'Mine', artist: '', cover: null, url: 'blob:x', source: 'File' };

describe('playlist share links', () => {
  it('round-trips YouTube, Audius and unmatched Spotify songs, leaving out local files', () => {
    const url = buildPlaylistUrl('เพลงชิล', [yt, au, sp, file]);
    expect(shareableCount([yt, au, sp, file])).toBe(3);
    const got = readSharedPlaylist(new URL(url).hash)!;
    expect(got.name).toBe('เพลงชิล');
    expect(got.tracks.map((t) => t.id)).toEqual(['yt:abcdefghijk', 'audius:Q1w2', 'q:A B']);
    expect(got.tracks[0]).toMatchObject({ videoId: 'abcdefghijk', title: 'นายหญิง', duration: 212 });
    expect(got.tracks[1].url).toContain('/tracks/Q1w2/stream');
    expect(got.tracks[2].query).toBe('A B');
  });

  it('ignores missing, broken or empty links', () => {
    expect(readSharedPlaylist('')).toBeNull();
    expect(readSharedPlaylist('#pl=!!!')).toBeNull();
    expect(readSharedPlaylist(new URL(buildPlaylistUrl('x', [file])).hash)).toBeNull();
  });
});
