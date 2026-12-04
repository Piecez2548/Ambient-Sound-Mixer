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

export function LiveLyrics({ player, className = '' }: { player: Player; className?: string }) {
  const lyrics = useLyrics(player.current);
  const time = useSmoothTime(player);
  const lines = lyrics?.synced?.filter((l, i, all) => l.text || all[i - 1]?.text) ?? null;
  if (!lines || !lines.length) return null;

  // The line being sung: the last one that has started. Shown LEAD seconds early: the eye needs a
  // moment to read it, and YouTube's reported time trails what you hear by a little.
  const t = time + LEAD;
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
  const p = i < 0 ? 0 : Math.min(1, Math.max(0, (time - start) / Math.max(0.5, end - start - 0.3)));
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
