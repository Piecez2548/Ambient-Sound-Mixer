import { describe, expect, it } from 'vitest';
import { earlyEnd, nudgeOffset, shouldMoveOn, sleepFade, tapOffset, VIDEO_EARLY_END } from './timing';

describe('tapOffset', () => {
  it('takes away the line start and the tap lag', () => {
    expect(tapOffset(30, 12)).toBe(17.8);
    expect(tapOffset(10, 12, 0)).toBe(-2);
  });
  it('rounds to a tenth of a second', () => {
    expect(tapOffset(20.333, 5.111, 0)).toBe(15.2);
  });
});

describe('nudgeOffset', () => {
  it('moves by the step without float drift', () => {
    expect(nudgeOffset(0.1, 0.5)).toBe(0.6);
    expect(nudgeOffset(0.2, -0.5)).toBe(-0.3);
  });
});

describe('early move-on', () => {
  it('only applies with fading on and a long enough video', () => {
    expect(earlyEnd(true, 200)).toBe(VIDEO_EARLY_END);
    expect(earlyEnd(false, 200)).toBe(0);
    expect(earlyEnd(true, 20)).toBe(0);
  });
  it('moves on in the last second while playing', () => {
    expect(shouldMoveOn(199.2, 200, 1, true)).toBe(true);
    expect(shouldMoveOn(198, 200, 1, true)).toBe(false);
    expect(shouldMoveOn(199.5, 200, 1, false)).toBe(false);
    expect(shouldMoveOn(199.5, 200, 0, true)).toBe(false);
    expect(shouldMoveOn(0, 0.5, 1, true)).toBe(false);
  });
});

describe('sleep timer fade', () => {
  it('stays at full volume until the last 30 seconds, then falls to silence', () => {
    const until = 1_000_000;
    expect(sleepFade(until, until - 10 * 60_000)).toBe(1);
    expect(sleepFade(until, until - 30_000)).toBe(1);
    expect(sleepFade(until, until - 15_000)).toBeCloseTo(0.5);
    expect(sleepFade(until, until)).toBe(0);
    expect(sleepFade(until, until + 5_000)).toBe(0);
  });
});
