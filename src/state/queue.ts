// Queue arithmetic, kept free of React so it can be tested on its own.
import type { Repeat } from './usePlayer';

/**
 * The song after `i` in a queue of `length`. `auto`: the song ended by itself (repeat one keeps it,
 * the end of the queue stops there unless repeat all). Pressing Next always moves on, wrapping round.
 */
export function nextIndex(i: number, length: number, repeat: Repeat, auto: boolean) {
  if (length === 0) return 0;
  if (auto && repeat === 'one') return i;
  if (i + 1 < length) return i + 1;
  return repeat === 'all' || !auto ? 0 : i;
}

/** Where the playing song (at `cur`) ends up after dragging the song at `from` to `to`. */
export function indexAfterMove(cur: number, from: number, to: number) {
  if (cur === from) return to;
  if (from < cur && to >= cur) return cur - 1;
  if (from > cur && to <= cur) return cur + 1;
  return cur;
}

/** Move one item in a list (drag and drop). Out-of-range moves leave the list as it was. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}
