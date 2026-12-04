import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface Track {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
  url: string;
  duration?: number;
  source: string;
}

export type Repeat = 'off' | 'all' | 'one';

interface SystemVolumeApi {
  getSystemVolume(): Promise<{ volume: number; muted: boolean } | null>;
  setSystemVolume(volume: number): void;
  onSystemVolume(cb: (v: { volume: number; muted: boolean }) => void): () => void;
}

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable */
  }
};

/** One <audio> element drives everything: the lightest way to play music in a webview. */
export function usePlayer() {
  // Local files (blob: URLs) die with the session, so only remote tracks are remembered.
  const [queue, setQueue] = useState<Track[]>(() => read<Track[]>('asm:player:queue', []));
  const [index, setIndex] = useState(() => read('asm:player:index', 0));
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => read('asm:player:volume', 80));
  const [repeat, setRepeat] = useState<Repeat>(() => read<Repeat>('asm:player:repeat', 'all'));
  const [liked, setLiked] = useState<string[]>(() => read<string[]>('asm:player:liked', []));
  const audio = useRef<HTMLAudioElement | null>(null);

  const current: Track | null = queue[index] ?? null;

  if (!audio.current && typeof Audio !== 'undefined') audio.current = new Audio();

  useEffect(() => write('asm:player:queue', queue.filter((t) => !t.url.startsWith('blob:'))), [queue]);
  useEffect(() => write('asm:player:index', index), [index]);
  useEffect(() => write('asm:player:volume', volume), [volume]);
  useEffect(() => write('asm:player:repeat', repeat), [repeat]);
  useEffect(() => write('asm:player:liked', liked), [liked]);

  const next = useCallback(
    (auto = false) => {
      setIndex((i) => {
        if (queue.length === 0) return 0;
        if (auto && repeat === 'one') return i;
        if (i + 1 < queue.length) return i + 1;
        return repeat === 'all' || !auto ? 0 : i;
      });
    },
    [queue.length, repeat],
  );
  const prev = useCallback(() => {
    const a = audio.current;
    if (a && a.currentTime > 3) a.currentTime = 0;
    else setIndex((i) => (i > 0 ? i - 1 : Math.max(queue.length - 1, 0)));
  }, [queue.length]);

  // Load the new track whenever the current one changes.
  const url = current?.url;
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!url) {
      a.removeAttribute('src');
      return;
    }
    a.src = url;
    setTime(0);
    if (playing) void a.play().catch(() => setPlaying(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    const a = audio.current;
    if (!a || !url) return;
    if (playing) void a.play().catch(() => setPlaying(false));
    else a.pause();
  }, [playing, url]);

  // In the Windows app the slider *is* the Windows volume (keys, taskbar and slider all agree),
  // so the music itself plays at full level. On the web it's the page's own volume.
  const sys = (window as any).ambient?.getSystemVolume ? ((window as any).ambient as SystemVolumeApi) : null;
  const draggedAt = useRef(0);
  useEffect(() => {
    if (!sys) return;
    const apply = (l: { volume: number; muted: boolean } | null) => {
      // While the slider is being dragged, a slightly older reading must not pull it back.
      if (l && Date.now() - draggedAt.current > 600) setVolumeState(l.muted ? 0 : Math.round(l.volume * 100));
    };
    void sys.getSystemVolume().then(apply);
    return sys.onSystemVolume(apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      if (sys) {
        draggedAt.current = Date.now();
        sys.setSystemVolume(v / 100);
      }
    },
    [sys],
  );

  useEffect(() => {
    if (audio.current) audio.current.volume = sys ? 1 : volume / 100;
  }, [volume, sys]);

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0);
    const onEnd = () => next(true);
    const onErr = () => next(true); // skip tracks that fail to load
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('ended', onEnd);
    a.addEventListener('error', onErr);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('ended', onEnd);
      a.removeEventListener('error', onErr);
    };
  }, [next]);

  const seek = useCallback((s: number) => {
    if (audio.current) audio.current.currentTime = s;
    setTime(s);
  }, []);

  const playTrack = useCallback((track: Track, tracks?: Track[]) => {
    setQueue((q) => {
      const base = tracks ?? q;
      const i = base.findIndex((t) => t.id === track.id);
      if (i >= 0) {
        setIndex(i);
        return base;
      }
      setIndex(base.length);
      return [...base, track];
    });
    setPlaying(true);
  }, []);

  const addToQueue = useCallback((tracks: Track[]) => {
    setQueue((q) => [...q, ...tracks.filter((t) => !q.some((x) => x.id === t.id))]);
  }, []);

  const shuffle = useCallback(() => {
    setQueue((q) => {
      const cur = q[index];
      const rest = q.filter((_, i) => i !== index);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      setIndex(0);
      return cur ? [cur, ...rest] : rest;
    });
  }, [index]);

  const clear = useCallback(() => {
    setQueue([]);
    setIndex(0);
    setPlaying(false);
  }, []);

  const cycleRepeat = useCallback(() => setRepeat((r) => (r === 'all' ? 'one' : r === 'one' ? 'off' : 'all')), []);
  const toggleLike = useCallback(
    (id: string) => setLiked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])),
    [],
  );

  // OS media keys / overlay.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !current) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
      artwork: current.cover ? [{ src: current.cover }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
    navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
    navigator.mediaSession.setActionHandler('nexttrack', () => next());
    navigator.mediaSession.setActionHandler('previoustrack', prev);
  }, [current, next, prev]);

  return useMemo(
    () => ({
      queue, index, current, playing, setPlaying, time, duration, volume, setVolume, repeat, cycleRepeat,
      liked, toggleLike, next, prev, seek, playTrack, addToQueue, shuffle, clear, setIndex,
    }),
    [queue, index, current, playing, time, duration, volume, setVolume, repeat, liked, next, prev, seek, playTrack, addToQueue, shuffle, clear, cycleRepeat, toggleLike],
  );
}

export type Player = ReturnType<typeof usePlayer>;
