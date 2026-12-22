// Lyrics that follow the song, line by line (like subtitles), for the Now Playing view.
import { useEffect, useMemo, useRef, useState } from 'react';
import { findLyrics, nextLyricsVersion, type Lyrics } from '../../lib/lyrics';
import { plainTitle } from '../../lib/music';
import { usePersistentState } from '../../lib/storage';
import { nudgeOffset, tapOffset } from '../../lib/timing';
import { usePlayerTime, type Player, type Track } from '../../state/usePlayer';
import { useI18n } from '../../i18n';
import { hashLines, translateLines } from '../../lib/translate';
import { useText } from './common';

// Spotify-style notes and featured artists make the lyrics search miss.
const searchArtist = (track: Track) => track.artist.split(/,\s*|\s+(?:feat\.?|ft\.?|x)\s+/i)[0];

// Bumped when a song's lyrics are swapped for another version, so every view reads them again.
let lyricsRev = 0;
const lyricsListeners = new Set<() => void>();

/** Swaps this song's lyrics for LRCLIB's next version of them. False when there's no other one. */
export async function switchLyricsVersion(track: Track, current: Lyrics) {
  const next = await nextLyricsVersion(plainTitle(track.title), searchArtist(track), current);
  if (!next) return false;
  lyricsRev++;
  lyricsListeners.forEach((f) => f());
  return true;
}

/** The current song's lyrics from LRCLIB (null: none found; undefined: still looking). */
export function useLyrics(track: Track | null) {
  const [lyrics, setLyrics] = useState<Lyrics | null | undefined>(undefined);
  const [rev, setRev] = useState(lyricsRev);
  useEffect(() => {
    const f = () => setRev(lyricsRev);
    lyricsListeners.add(f);
    return () => void lyricsListeners.delete(f);
  }, []);
  const key = track ? `${track.artist}|${track.title}` : '';
  const shownKey = useRef('');
  useEffect(() => {
    if (!track || track.query) {
      setLyrics(track ? undefined : null); // an imported song is still being matched: wait
      return;
    }
    let live = true;
    // Another version of the same song's lyrics: keep showing the old ones until the new arrive.
    if (shownKey.current !== key) setLyrics(undefined);
    shownKey.current = key;
    findLyrics(plainTitle(track.title), searchArtist(track), track.duration).then((l) => live && setLyrics(l));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, track?.query, rev]);
  return lyrics;
}

/** Lines are translated a block at a time, from the one being sung on: nothing is spent on a part nobody hears. */
const BLOCK = 12;

/** Index of the line being sung at song time `t` (-1 before the first line). */
function lineAt(lines: { at: number }[], t: number) {
  let i = -1;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].at <= t) i = k;
    else break;
  }
  return i;
}

/**
 * Each line translated into `target` while `on`: a function from a line number to its translation
 * (undefined until it arrives, or when it can't be done). `at` is the line being sung.
 */
function useTranslation(lines: { text: string }[] | null, on: boolean, target: string, at: number) {
  const [done, setDone] = useState<{ key: string; blocks: Record<number, string[]> }>({ key: '', blocks: {} });
  const asked = useRef(new Set<string>());
  const texts = useMemo(() => (lines ? lines.map((l) => l.text) : null), [lines]);
  const key = useMemo(() => (texts ? hashLines(texts, target) : ''), [texts, target]);
  const keyRef = useRef(key);
  keyRef.current = key;
  // This block, and the next one once this one is half sung.
  const block = Math.max(0, Math.floor(at / BLOCK));
  const wanted = at % BLOCK >= BLOCK / 2 || at < 0 ? [block, block + 1] : [block];
  const wantedKey = wanted.join(',');
  useEffect(() => {
    if (!on || !texts || !texts.length) return;
    for (const n of wantedKey.split(',').map(Number)) {
      const part = texts.slice(n * BLOCK, (n + 1) * BLOCK);
      const id = `${key}#${n}`;
      if (!part.length || asked.current.has(id)) continue;
      asked.current.add(id);
      translateLines(part, target).then((out) => {
        if (!out) asked.current.delete(id); // try again the next time this part is wanted
        else if (keyRef.current !== key) asked.current.delete(id); // the song changed meanwhile
        else setDone((d) => ({ key, blocks: { ...(d.key === key ? d.blocks : {}), [n]: out } }));
      });
    }
    // No cleanup: a block that is still on its way when the song moves on is wanted all the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, target, wantedKey]);
  if (!on || done.key !== key) return () => undefined as string | undefined;
  return (i: number) => done.blocks[Math.floor(i / BLOCK)]?.[i % BLOCK];
}

/**
 * The player reports its time twice a second; between reports the clock runs on here, so lines
 * change on the beat rather than up to half a second late.
 */
function useSmoothTime(player: Player) {
  const now = usePlayerTime(player);
  const base = useRef({ t: now, at: performance.now() });
  if (base.current.t !== now) base.current = { t: now, at: performance.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    if (!player.playing) return;
    const id = window.setInterval(() => tick((n) => n + 1), 60);
    return () => window.clearInterval(id);
  }, [player.playing]);
  // At most a second ahead of the last report (if the video stalls, the lyrics wait too).
  return player.playing ? base.current.t + Math.min(1, (performance.now() - base.current.at) / 1000) : now;
}

/** Seconds a line shows before its time. */
const LEAD = 0.6;

// ---------- timing: lyrics are timed to the audio release; a music video can differ ----------
// Many music videos open with a scene before the song (here: a 4:52 video of a 4:06 song). When
// the video is clearly longer than the recording the lyrics were timed to, the extra time is
// taken to be an intro and the lyrics wait for it. In any style the user can shift the timing by
// hand ([ and ], { and } for 5 seconds, or the buttons under the subtitles); that's remembered per
// video and replaces the guess.
const listeners = new Set<() => void>();
const autoOffsets = new Map<string, number>();

/** The automatic shift for this song's lyrics (seconds; positive = later). */
function lyricOffset(track: Track | null) {
  if (!track) return 0;
  return autoOffsets.get(track.videoId ?? track.id) ?? 0;
}

/** Re-renders when any song's automatic lyrics timing changes. */
function useLyricOffset(track: Track | null) {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);
  return lyricOffset(track);
}

const NUDGE_KEYS: Record<string, number> = { '[': -0.5, ']': 0.5, '{': -5, '}': 5 };

/** Subtitle timing set by hand (video id → seconds), synced across devices. */
const MV_SYNC = 'asm:player:mvSync';

/** The shift applied to this song's lyrics: the one set by hand for this video, else the guess. */
export function useLyricShift(track: Track | null) {
  const auto = useLyricOffset(track);
  const [mvSync] = usePersistentState<Record<string, number>>(MV_SYNC, {});
  return (track && mvSync[track.videoId ?? track.id]) ?? auto;
}

/**
 * `strict` (the Music video style): if this video's length doesn't match the recording the
 * lyrics were timed to, show a note instead of lyrics. Where its extra length lies (an opening
 * scene, an ending, a cut in the middle) can't be known, and lyrics at the wrong time are worse
 * than none. The other styles play the audio version instead, so they always line up.
 * Instead, you can tap the moment the first line is sung; that timing is remembered per video.
 */
export function LiveLyrics({ player, className = '', strict = false }: { player: Player; className?: string; strict?: boolean }) {
  const x = useText();
  const track = player.current;
  const lyrics = useLyrics(track);
  const time = useSmoothTime(player);
  // The automatic guess for this video (see above), once the lyrics and the video's length are known.
  const videoLength = player.duration || track?.duration || 0;
  const extra = lyrics?.duration && videoLength ? videoLength - lyrics.duration : 0;
  if (track) {
    const id = track.videoId ?? track.id;
    const guess = extra > 8 ? extra : 0;
    if (autoOffsets.get(id) !== guess) {
      autoOffsets.set(id, guess);
      queueMicrotask(() => listeners.forEach((f) => f()));
    }
  }
  const auto = useLyricOffset(track);
  const [mvSync, setMvSync] = usePersistentState<Record<string, number>>(MV_SYNC, {});
  const id = track ? track.videoId ?? track.id : '';
  const manual: number | undefined = mvSync[id];
  const [noOther, setNoOther] = useState('');
  const [busy, setBusy] = useState(false);
  // [ and ] shift the subtitles by half a second, { and } by five. Two views can be on screen at
  // once (corner video and full screen): the first one to see the key takes it.
  // Null while this song shows no timed subtitles, so the keys never shift another song's timing.
  const nudgeRef = useRef<((step: number) => void) | null>(null);
  nudgeRef.current = null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const step = NUDGE_KEYS[e.key];
      if (!step || !nudgeRef.current) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      nudgeRef.current(step);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lines = useMemo(() => lyrics?.synced?.filter((l, i, all) => l.text || all[i - 1]?.text) ?? null, [lyrics]);
  const { lang } = useI18n();
  const [trOn, setTrOn] = usePersistentState('asm:player:subsTr', false);
  const translate = useTranslation(lines, trOn, lang, lines ? lineAt(lines, time - (manual ?? auto) + LEAD) : -1);
  if (!lines || !lines.length) return null;
  const mismatch = strict && Math.abs(extra) > 8;
  if (mismatch && manual === undefined) {
    const first = lines.find((l) => l.text) ?? lines[0];
    const tap = () => setMvSync((m) => ({ ...m, [id]: tapOffset(time, first.at) }));
    return (
      <div className={`live-lyrics ${className}`}>
        <p className="ll-note">{x.subsMvMismatch}</p>
        <p className="ll-note ll-tap-line">
          {x.subsTapHint} <b>“{first.text}”</b>
        </p>
        <button type="button" className="ll-tap" onClick={tap}>
          {x.subsTap}
        </button>
      </div>
    );
  }
  const offset = manual ?? auto;
  // From the latest stored value, so quick presses (and changes synced in meanwhile) all count.
  const nudge = (step: number) => setMvSync((m) => ({ ...m, [id]: nudgeOffset(m[id] ?? auto, step) }));
  const dropShift = () =>
    setMvSync((m) => {
      if (!(id in m)) return m;
      const rest = { ...m };
      delete rest[id];
      return rest;
    });
  nudgeRef.current = nudge;
  const otherVersion = async () => {
    if (!track || !lyrics || busy) return;
    setBusy(true);
    const swapped = await switchLyricsVersion(track, lyrics).catch(() => false);
    setBusy(false);
    if (!swapped) {
      setNoOther(id);
      return;
    }
    // The new version has its own timing: drop the shift set for the old one.
    dropShift();
  };
  const shown = `${offset > 0 ? '+' : offset < 0 ? '−' : ''}${Math.abs(offset).toFixed(1)}s`;
  const resync = (
    <div className="ll-sync-tools">
      <button type="button" className="ll-resync" onClick={() => nudge(-0.5)} title={`${x.subsEarlier} ( [ )`}>
        −0.5s
      </button>
      <span className="ll-sync-value" title={x.subsShift}>
        {shown}
      </span>
      <button type="button" className="ll-resync" onClick={() => nudge(0.5)} title={`${x.subsLater} ( ] )`}>
        +0.5s
      </button>
      {manual !== undefined && (
        <button
          type="button"
          className="ll-resync"
          title={strict && mismatch ? undefined : x.subsAutoNote}
          onClick={dropShift}
        >
          {strict && mismatch ? x.subsResync : x.subsAuto}
        </button>
      )}
      <button
        type="button"
        className={`ll-resync ${trOn ? 'on' : ''}`}
        aria-pressed={trOn}
        onClick={() => setTrOn((v) => !v)}
        title={x.subsTranslateNote}
      >
        {trOn && !translate(Math.max(0, lineAt(lines, time - offset + LEAD))) ? x.subsTranslating : x.subsTranslate}
      </button>
      <button type="button" className="ll-resync" onClick={otherVersion} disabled={busy || noOther === id} title={x.subsOtherNote}>
        {noOther === id ? x.subsNoOther : x.subsOther}
      </button>
    </div>
  );

  // The line being sung: the last one that has started. Shown LEAD seconds early: the eye needs a
  // moment to read it, and YouTube's reported time trails what you hear by a little.
  const songTime = time - offset;
  const t = songTime + LEAD;
  const i = lineAt(lines, t);
  const prev = lines[i - 1]?.text;
  const cur = lines[i]?.text;
  const next = lines[i + 1]?.text;
  const trCur = i >= 0 ? translate(i) : undefined;
  // How far into the line the song is (0–1): the karaoke-style fill sweeps across it. The fill
  // runs on real time (no lead), so it follows the voice.
  const start = lines[i]?.at ?? 0;
  const end = lines[i + 1]?.at ?? start + 5;
  const p = i < 0 ? 0 : Math.min(1, Math.max(0, (songTime - start) / Math.max(0.5, end - start - 0.3)));
  return (
    <div className={`live-lyrics ${className}`} aria-live="polite">
      <p className="ll-prev" key={`p${i}`}>
        {prev || ' '}
      </p>
      <p className="ll-cur" key={i} style={{ ['--p' as string]: p }} data-text={cur || ''}>
        {cur || (i < 0 ? '♪' : ' ')}
      </p>
      {trCur && trCur.toLowerCase() !== cur?.toLowerCase() && (
        <p className="ll-tr" key={`t${i}`}>
          {trCur}
        </p>
      )}
      <p className="ll-next" key={`n${i}`}>
        {next || ' '}
      </p>
      {resync}
    </div>
  );
}
