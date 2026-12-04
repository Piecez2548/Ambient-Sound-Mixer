import { describe, expect, it } from 'vitest';
import { indexAfterMove, moveItem, nextIndex } from './queue';

describe('nextIndex', () => {
  it('moves to the next song', () => {
    expect(nextIndex(0, 3, 'off', true)).toBe(1);
    expect(nextIndex(1, 3, 'all', false)).toBe(2);
  });
  it('repeat one keeps the song when it ends by itself, but Next still moves on', () => {
    expect(nextIndex(1, 3, 'one', true)).toBe(1);
    expect(nextIndex(1, 3, 'one', false)).toBe(2);
  });
  it('at the end: repeat all wraps, repeat off stays, pressing Next wraps', () => {
    expect(nextIndex(2, 3, 'all', true)).toBe(0);
    expect(nextIndex(2, 3, 'off', true)).toBe(2);
    expect(nextIndex(2, 3, 'off', false)).toBe(0);
  });
  it('an empty queue stays at 0', () => {
    expect(nextIndex(0, 0, 'all', true)).toBe(0);
  });
});

describe('moving songs in the queue', () => {
  const q = ['a', 'b', 'c', 'd', 'e'];
  const playingAfter = (cur: number, from: number, to: number) => {
    const moved = moveItem(q, from, to);
    return moved[indexAfterMove(cur, from, to)];
  };

  it('moves an item', () => {
    expect(moveItem(q, 0, 2)).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(moveItem(q, 4, 1)).toEqual(['a', 'e', 'b', 'c', 'd']);
  });
  it('leaves the list alone for out-of-range or no-op moves', () => {
    expect(moveItem(q, 1, 1)).toBe(q);
    expect(moveItem(q, -1, 2)).toBe(q);
    expect(moveItem(q, 0, 9)).toBe(q);
  });
  it('the playing song stays the playing song wherever things move', () => {
    for (let cur = 0; cur < q.length; cur++) {
      for (let from = 0; from < q.length; from++) {
        for (let to = 0; to < q.length; to++) {
          expect(playingAfter(cur, from, to)).toBe(q[cur]);
        }
      }
    }
  });
});
