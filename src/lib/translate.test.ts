import { describe, expect, it } from 'vitest';
import { chunkLines, hashLines, readMyMemory, readReply } from './translate';

describe('translate helpers', () => {
  it('reads the pieces of a reply back into one text', () => {
    const reply = [[['สวัสดี\n', 'Hello\n'], ['โลก', 'World']], null, 'en'];
    expect(readReply(reply)).toBe('สวัสดี\nโลก');
    expect(readReply({})).toBeNull();
  });

  it('splits lines into groups that fit a request, keeping order', () => {
    const lines = ['aaaa', 'bbbb', 'cccc', 'dddd'];
    expect(chunkLines(lines, 10)).toEqual([[0, 1], [2, 3]]);
    expect(chunkLines([], 10)).toEqual([]);
    expect(chunkLines(['x'.repeat(50)], 10)).toEqual([[0]]);
  });

  it('gives the same hash for the same lines and another for another language', () => {
    expect(hashLines(['a', 'b'], 'th')).toBe(hashLines(['a', 'b'], 'th'));
    expect(hashLines(['a', 'b'], 'th')).not.toBe(hashLines(['a', 'b'], 'en'));
    expect(hashLines(['a', 'b'], 'th')).not.toBe(hashLines(['a', 'c'], 'th'));
  });

  it('reads the MyMemory reply only when it says it worked', () => {
    expect(readMyMemory({ responseStatus: 200, responseData: { translatedText: 'สวัสดี' } })).toBe('สวัสดี');
    expect(readMyMemory({ responseStatus: 403, responseData: { translatedText: 'QUERY LENGTH LIMIT' } })).toBeNull();
    expect(readMyMemory(null)).toBeNull();
  });
});
