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

/** Seconds before a crossfade that the next video is loaded (paused) on the standby player. */
export const CROSSFADE_CUE = 8;

/**
 * Where a playing song of `duration` stands at `time` with a `seconds`-long crossfade: 'cue' (get the
 * next video ready), 'start' (begin fading into it) or 'none'. Short songs don't crossfade.
 */
export function crossfadeStep(time: number, duration: number, seconds: number, early = 0): 'none' | 'cue' | 'start' {
  if (seconds <= 0 || !duration || duration < seconds * 2 + 30 || time <= 0) return 'none';
  const at = duration - early - seconds;
  if (time >= at) return 'start';
  if (time >= at - CROSSFADE_CUE) return 'cue';
  return 'none';
}

/** Volumes (0–1) of the song going out and the one coming in, `p` (0–1) of the way through: equal power, so it doesn't dip. */
export function crossfadeLevels(p: number): [number, number] {
  const x = Math.max(0, Math.min(1, p));
  return [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)];
}

/** A timed sleep fades the music out over its last 30 seconds. */
export const SLEEP_FADE_MS = 30_000;
/** Volume factor (0-1) of a timed sleep ending at `until`: 1 until the last 30 s, then down to 0. */
export const sleepFade = (until: number, now: number) => Math.min(1, Math.max(0, (until - now) / SLEEP_FADE_MS));
