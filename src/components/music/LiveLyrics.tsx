// Lyrics that follow the song, line by line (like subtitles), for the Now Playing view.
import { useEffect, useRef, useState } from 'react';
import { findLyrics, type Lyrics } from '../../lib/lyrics';
import { plainTitle } from '../../lib/music';
import type { Player, Track } from '../../state/usePlayer';

/** The current song's lyrics from LRCLIB (null: none found; undefined: still looking). */
export function useLyrics(track: Track | null) {
  const [lyrics, setLyrics] = useState<Lyrics | null | undefined>(undefined);
  const key = track ? `${track.artist}|${track.title}` : '';
  useEffect(() => {
    if (!track || track.query) {
      setLyrics(track ? undefined : null); // an imported song is still being matched: wait
      return;
    }
    let live = true;
    setLyrics(undefined);
    // Spotify-style notes and featured artists make the lyrics search miss.
    const artist = track.artist.split(/,\s*|\s+(?:feat\.?|ft\.?|x)\s+/i)[0];
    findLyrics(plainTitle(track.title), artist, track.duration).then((l) => live && setLyrics(l));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, track?.query]);
  return lyrics;
}

/**
 * The player reports its time twice a second; between reports the clock runs on here, so lines
 * change on the beat rather than up to half a second late.
 */
function useSmoothTime(player: Player) {
  const base = useRef({ t: player.time, at: performance.now() });
  if (base.current.t !== player.time) base.current = { t: player.time, at: performance.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    if (!player.playing) return;
    const id = window.setInterval(() => tick((n) => n + 1), 60);
    return () => window.clearInterval(id);
  }, [player.playing]);
  // At most a second ahead of the last report (if the video stalls, the lyrics wait too).
  return player.playing ? base.current.t + Math.min(1, (performance.now() - base.current.at) / 1000) : player.time;
}

/** Seconds a line shows before its time. */
const LEAD = 0.6;

// ---------- timing: lyrics are timed to the audio release; a music video can differ ----------
// Many music videos open with a scene before the song (here: a 4:52 video of a 4:06 song). When
// the video is clearly longer than the recording the lyrics were timed to, the extra time is
// taken to be an intro and the lyrics wait for it. The user can adjust it either way ([ and ], or
// the Customize panel); that's remembered per video.
const listeners = new Set<() => void>();
const autoOffsets = new Map<string, number>();
const offsetKey = (track: Track) => `asm:lyrics:offset:${track.videoId ?? track.id}`;

function storedOffset(track: Track): number | null {
  try {
    const v = localStorage.getItem(offsetKey(track));
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}

/** The shift applied to this song's lyrics (seconds; positive = later). */
export function lyricOffset(track: Track | null) {
  if (!track) return 0;
  return storedOffset(track) ?? autoOffsets.get(track.videoId ?? track.id) ?? 0;
}

/** Nudge (or reset, with `to: 0`… or the automatic guess with `to: null`) this song's lyrics timing. */
export function setLyricOffset(track: Track, to: number | null) {
  try {
    if (to === null) localStorage.removeItem(offsetKey(track));
    else localStorage.setItem(offsetKey(track), String(Math.round(to * 100) / 100));
  } catch {
    /* storage blocked: lasts this session only */
  }
  listeners.forEach((f) => f());
}

/** Re-renders when any song's lyrics timing changes. */
export function useLyricOffset(track: Track | null) {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    return () => void listeners.delete(f);
  }, []);
  return lyricOffset(track);
}

export function LiveLyrics({ player, className = '' }: { player: Player; className?: string }) {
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
  const offset = useLyricOffset(track);
  const lines = lyrics?.synced?.filter((l, i, all) => l.text || all[i - 1]?.text) ?? null;
  if (!lines || !lines.length) return null;

  // The line being sung: the last one that has started. Shown LEAD seconds early: the eye needs a
  // moment to read it, and YouTube's reported time trails what you hear by a little.
  const songTime = time - offset;
  const t = songTime + LEAD;
  let i = -1;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].at <= t) i = k;
    else break;
  }
  const prev = lines[i - 1]?.text;
  const cur = lines[i]?.text;
  const next = lines[i + 1]?.text;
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
      <p className="ll-next" key={`n${i}`}>
        {next || ' '}
      </p>
    </div>
  );
}
