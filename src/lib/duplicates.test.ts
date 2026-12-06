import { describe, expect, it } from 'vitest';
import type { Track } from '../state/usePlayer';
import { duplicateCount, withoutDuplicates } from './duplicates';

const t = (id: string, title: string, artist: string, duration?: number): Track => ({ id, title, artist, cover: null, url: '', duration, source: 'YouTube' });

describe('duplicate songs', () => {
  it('keeps the first of each song and drops later repeats, by id or by title and artist', () => {
    const list = [t('yt:a', 'นายหญิง', 'PHUMIN', 212), t('yt:b', 'Rain', 'Lo'), t('yt:a', 'นายหญิง', 'PHUMIN', 212), t('q:x', 'นายหญิง ', 'phumin', 213)];
    expect(withoutDuplicates(list).map((s) => s.id)).toEqual(['yt:a', 'yt:b']);
    expect(duplicateCount(list)).toBe(2);
  });

  it('keeps songs with the same name but a different artist or length', () => {
    const list = [t('yt:a', 'Intro', 'A', 60), t('yt:b', 'Intro', 'B', 60), t('yt:c', 'Intro', 'A', 300)];
    expect(duplicateCount(list)).toBe(0);
  });

  it('ignores case and punctuation', () => {
    expect(duplicateCount([t('1', 'Don’t Stop!', 'Band', 200), t('2', 'don t stop', 'BAND', 201)])).toBe(1);
  });
});
