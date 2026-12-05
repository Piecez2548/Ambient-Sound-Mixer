// Small timing sums kept apart from React so they can be tested.

/** A tap lands a little after the moment you hear: about this many seconds. */
export const TAP_LAG = 0.25;
/** Music videos move on this many seconds before the end (the outro is usually silence). */
export const VIDEO_EARLY_END = 1;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The subtitle offset from a tap: the video was at `time` when the line that starts at `lineAt` began. */
export function tapOffset(time: number, lineAt: number, lag = TAP_LAG): number {
  return round1(time - lag - lineAt);
}

/** Move the subtitles: a positive step shows them later, a negative one sooner. */
export function nudgeOffset(offset: number, step: number): number {
  return round1(offset + step);
}

/** How early a video should move on: only when fading is on and the video is long enough. */
export function earlyEnd(fade: boolean, duration: number): number {
  return fade && duration >= 30 ? VIDEO_EARLY_END : 0;
}

/** Whether a playing video at `time` of `duration` should move on now. */
export function shouldMoveOn(time: number, duration: number, early: number, playing: boolean): boolean {
  return early > 0 && playing && time > 0 && duration - time <= early;
}
