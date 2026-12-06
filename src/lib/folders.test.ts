import { describe, expect, it } from 'vitest';
import { fileTrack, parseSongName } from './folders';

describe('music folders', () => {
  it('reads artist and title from file names', () => {
    expect(parseSongName('PUN - Lullaby')).toEqual({ artist: 'PUN', title: 'Lullaby' });
    expect(parseSongName('01. Coldplay - Yellow')).toEqual({ artist: 'Coldplay', title: 'Yellow' });
    expect(parseSongName('07 Bodyslam – ความรัก')).toEqual({ artist: 'Bodyslam', title: 'ความรัก' });
    expect(parseSongName('Night_Drive')).toEqual({ artist: '', title: 'Night Drive' });
    expect(parseSongName('1979')).toEqual({ artist: '', title: '1979' });
  });

  it('makes a track per file, the folder name standing in for a missing artist', () => {
    const t = fileTrack({ path: 'D:\Music\Jazz\Blue.mp3', name: 'Blue', folder: 'Jazz', size: 1 }, 'http://asset.localhost/x', 'Local file');
    expect(t).toMatchObject({ id: 'file:D:\Music\Jazz\Blue.mp3', title: 'Blue', artist: 'Jazz', source: 'File', url: 'http://asset.localhost/x' });
    expect(fileTrack({ path: 'a.mp3', name: 'a', folder: '', size: 1 }, 'u', 'Local file').artist).toBe('Local file');
  });
});
