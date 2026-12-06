import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { findReplacement, markBroken, resolveLookup, similarTracks, songKey, songRadio } from '../lib/music';
import { addListening, playedToday, playKey, readStats, recordPlay } from '../lib/stats';
import { avoidKeys, recordSkip, tasteArtists, type HiddenSong } from '../lib/taste';
import { getPlayer, getStandby, revealForPlay, setStandbyEvents, setVideoEvents, setVideoPlaying, settleLayers, showVideo, swapPlayers } from '../lib/videoHost';
import { indexAfterMove, moveItem, nextIndex } from './queue';
import { usePersistentState } from '../lib/storage';
// A video's last second is faded to silence and skipped (VIDEO_EARLY_END in timing.ts): the next
// song starts loading then instead of after YouTube reports the end.
import { crossfadeLevels, crossfadeStep, earlyEnd, shouldMoveOn } from '../lib/timing';

export interface Track {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
  /** Audio file / stream URL (Audius, local files). Empty for YouTube songs. */
  url: string;
  /** YouTube video to play instead of `url`. */
  videoId?: string;
  /** A Spotify song not matched to a YouTube video yet ("artist title"). */
  query?: string;
  duration?: number;
  source: string;
  /** Playing the song's audio version (for lyrics timing): the music video it stands in for. */
  mv?: { videoId: string; duration: number };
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
/** Seconds of fade at the start and the end of each song. */
const FADE_IN = 1.5;
const FADE_OUT = 4;
/** Seconds before the end that the next Audius song is warmed up. */
const WARM_UP = 20;
const keepable = (t: Track) => !t.url.startsWith('blob:');
const keepTracks = (list: Track[]) => list.filter(keepable);
const YT_ENDED = 0;
const YT_PLAYING = 1;
const YT_PAUSED = 2;
const YT_CUED = 5;
const YT_UNSTARTED = -1;

/**
 * The music player. Audius streams and local files play in one <audio> element; YouTube songs
 * play in the one visible YouTube player (lib/videoHost). Spotify songs are matched to a
 * YouTube video just before they play.
 */
export function usePlayer() {
  // Local files (blob: URLs) die with the session, so only the others are remembered.
  const [queue, setQueue] = useState<Track[]>(() => read<Track[]>('asm:player:queue', []));
  const [index, setIndex] = useState(() => read('asm:player:index', 0));
  const [playing, setPlaying] = useState(false);
  // The playback position changes twice a second. It lives outside React state (in a small store
  // that only the seek bar, the time and the lyrics listen to), so the whole player view, long
  // song lists included, doesn't re-render every half second.
  const clock = useMemo(() => {
    let t = 0;
    const subs = new Set<() => void>();
    return {
      get: () => t,
      set: (v: number) => {
        if (v === t) return;
        t = v;
        subs.forEach((f) => f());
      },
      subscribe: (f: () => void) => {
        subs.add(f);
        return () => void subs.delete(f);
      },
    };
  }, []);
  const setTime = clock.set;
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => read('asm:player:volume', 80));
  const [repeat, setRepeat] = useState<Repeat>(() => read<Repeat>('asm:player:repeat', 'all'));
  // Liked Songs keeps whole tracks (so it works as a playlist). Older versions kept only ids.
  // Both are synced between devices (lib/sync.ts); local files are left out.
  const [likedTracks, setLikedTracks] = usePersistentState<Track[]>('asm:player:likedTracks', [], keepTracks);
  const [history, setHistory] = usePersistentState<Track[]>('asm:player:history', [], keepTracks);
  // Songs you said you're not interested in: never suggested again (synced between devices).
  const [hidden, setHidden] = usePersistentState<HiddenSong[]>('asm:player:hidden', []);
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  // Autoplay: when the queue runs out, keep going with similar songs (on by default, as in Spotify).
  const [autoplay, setAutoplay] = useState(() => read('asm:player:autoplay', true));
  useEffect(() => write('asm:player:autoplay', autoplay), [autoplay]);
  // Fade: each song comes in quickly (FADE_IN) and goes out gently (FADE_OUT). Always on; a
  // longer fade-in made the first notes too quiet, a short fade-out ended songs abruptly.
  const fade = true;
  const fadeRef = useRef(fade);
  // Crossfade (seconds, 0 = off): the end of a YouTube song blends into the next YouTube song,
  // played in the standby player (lib/videoHost) while this one fades out.
  const [crossfade, setCrossfade] = useState(() => read('asm:player:crossfade', 0));
  useEffect(() => write('asm:player:crossfade', crossfade), [crossfade]);
  const crossfadeRef = useRef(crossfade);
  crossfadeRef.current = crossfade;
  // Sleep timer: stop at a time, or when the current song ends.
  const [sleep, setSleep] = useState<{ until: number } | 'end' | null>(null);
  const sleepRef = useRef(sleep);
  sleepRef.current = sleep;
  useEffect(() => {
    if (!sleep || sleep === 'end') return;
    const id = window.setTimeout(() => {
      setPlaying(false);
      setSleep(null);
    }, Math.max(0, sleep.until - Date.now()));
    return () => window.clearTimeout(id);
  }, [sleep]);
  const [resolving, setResolving] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  const current: Track | null = queue[index] ?? null;
  const liked = useMemo(() => likedTracks.map((t) => t.id), [likedTracks]);

  if (!audio.current && typeof Audio !== 'undefined') audio.current = new Audio();

  useEffect(() => write('asm:player:queue', queue.filter(keepable)), [queue]);
  useEffect(() => write('asm:player:index', index), [index]);
  useEffect(() => write('asm:player:volume', volume), [volume]);
  useEffect(() => write('asm:player:repeat', repeat), [repeat]);

  const next = useCallback(
    (auto = false) => {
      // Pressing Next before 30 s is a skip: songs (and artists) you keep skipping stop being suggested.
      const playingNow = stateRef.current.queue[stateRef.current.index];
      if (!auto && playingNow && !playingNow.query && clock.get() < 30) recordSkip(playingNow);
      setIndex((i) => nextIndex(i, queue.length, repeat, auto));
      if (!auto) setPlaying(true); // pressing Next plays, even from pause (as in Spotify)
    },
    [queue.length, repeat],
  );
  const nextRef = useRef(next);
  nextRef.current = next;
  // When a song ends: start it again (repeat one; the index doesn't change, so nothing would
  // reload it) or go on to the next one.
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const atEndRef = useRef(false);
  atEndRef.current = index >= queue.length - 1;
  const currentIdRef = useRef<string | undefined>(undefined);
  currentIdRef.current = queue[index]?.videoId;
  const fetchingMore = useRef(false);
  const autoplayRef = useRef(autoplay);
  autoplayRef.current = autoplay;
  const stateRef = useRef({ queue, index, history, likedTracks });
  stateRef.current = { queue, index, history, likedTracks };
  /** Keys of songs and artists suggestions leave out (lib/taste). */
  const avoidNow = () => avoidKeys(hiddenRef.current, readStats());
  /** Artists you like, so suggestions from the charts lean towards them. */
  const preferredArtists = () =>
    new Set(
      tasteArtists({ stats: readStats(), liked: stateRef.current.likedTracks, history: stateRef.current.history, playlists: [] })
        .slice(0, 20)
        .map((a) => a.key),
    );
  const songEnded = useCallback(() => {
    if (sleepRef.current === 'end') {
      setSleep(null);
      return setPlaying(false);
    }
    if (repeatRef.current === 'off' && atEndRef.current) {
      // The queue is over. Autoplay (like Spotify's): carry on with similar songs.
      const { queue: q, index: i, history: h } = stateRef.current;
      const last = q[i];
      if (!autoplayRef.current || !last) return setPlaying(false);
      // The "ended" event and the ended-video check can both report the same end.
      if (fetchingMore.current) return;
      fetchingMore.current = true;
      setResolving(true);
      const skip = new Set([
        ...[...q, ...h].flatMap((t) => [t.id, `title:${songKey(t.title)}`, ...(t.videoId ? [`yt:${t.videoId}`] : [])]),
        ...[...playedToday()].map((k) => `play:${k}`), // not a song you've already heard today
        ...avoidNow(), // nor one you're not interested in, or keep skipping
      ]);
      void similarTracks(last, skip, 10, preferredArtists())
        .then((more) => {
          if (!more.length) return setPlaying(false);
          setQueue((cur) => [...cur, ...more.filter((t) => !cur.some((x) => x.id === t.id))]);
          setIndex((cur) => cur + 1);
        })
        .catch(() => setPlaying(false))
        .finally(() => {
          setResolving(false);
          fetchingMore.current = false;
        });
      return;
    }
    if (repeatRef.current !== 'one') return nextRef.current(true);
    if (videoLoaded.current) {
      // Reload rather than seekTo(0): seeking a finished video reports "paused" and would stop.
      const id = currentIdRef.current;
      revealForPlay();
      if (id) void getPlayer().then((p) => (markLoad(), p.loadVideoById(id)));
    } else if (audio.current) {
      audio.current.currentTime = 0;
      void audio.current.play().catch(() => setPlaying(false));
    }
  }, []);

  const isVideo = Boolean(current?.videoId);
  const prev = useCallback(() => {
    if (clock.get() > 3) {
      if (isVideo) void getPlayer().then((p) => p.seekTo(0, true));
      else if (audio.current) audio.current.currentTime = 0;
      setTime(0);
    } else setIndex((i) => (i > 0 ? i - 1 : Math.max(queue.length - 1, 0)));
    setPlaying(true); // like Next: pressing it plays
  }, [queue.length, isVideo, clock]);

  // ---------- Windows volume (desktop app) or the page's own volume (web) ----------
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
  const level = sys ? 100 : volume; // in the app, Windows' volume does the work
  const levelRef = useRef(level);
  levelRef.current = level;
  /** 0–1: how loud at time `t` of a `d`-second song with fading on (rises at the start, falls at the end). */
  const fadeAt = (t: number, d: number) => {
    if (!fadeRef.current || !d || d < 30) return 1;
    return Math.max(0, Math.min(1, t / FADE_IN, (d - t) / FADE_OUT));
  };

  // ---------- loading the current track ----------
  useEffect(() => {
    setVideoEvents({
      onState: (s) => {
        // Events from a video we already left (stopVideo while switching to an audio song) don't count.
        if (!videoLoaded.current) return;
        if (s === YT_ENDED) songEnded();
        else if (s === YT_PLAYING) setPlaying(true);
        else if (s === YT_PAUSED) {
          // A pause nobody asked for: the app's window was hidden (in the tray, minimised, behind a
          // game) when the song changed, or the video was held back just after loading. Keep
          // playing: try again now and again when the window is visible.
          const justLoaded = performance.now() - loadedAt.current < 4000;
          if (playingRef.current && (document.hidden || justLoaded)) {
            void getPlayer().then((p) => p.playVideo());
            return;
          }
          setPlaying(false);
        }
      },
      onError: () => videoLoaded.current && void fixBroken(), // removed or not embeddable: find another video of it
    });
  }, []);

  /**
   * The playing song's video can't be played (removed, private, embedding off): find another video
   * of the same song and play that instead, fixing it in the queue, Liked Songs and history too (and,
   * through the "asm:track-fixed" event, in playlists). Nothing found: skip it.
   */
  const fixing = useRef('');
  const fixBroken = async () => {
    const { queue: q, index: i } = stateRef.current;
    const bad = q[i];
    if (!bad?.videoId || fixing.current === bad.id) return nextRef.current(true);
    fixing.current = bad.id;
    markBroken(bad.videoId);
    setResolving(true);
    const found = await findReplacement(bad).catch(() => null);
    setResolving(false);
    const now = stateRef.current.queue[stateRef.current.index];
    if (now?.id !== bad.id) return; // you moved on meanwhile
    if (!found) {
      fixing.current = '';
      return nextRef.current(true);
    }
    const swap = (l: Track[]) => (l.some((t) => t.id === bad.id) ? l.map((t) => (t.id === bad.id ? found : t)) : l);
    setQueue(swap);
    setLikedTracks(swap);
    setHistory(swap);
    window.dispatchEvent(new CustomEvent<Track>('asm:track-fixed', { detail: found }));
    setTimeout(() => {
      if (fixing.current === bad.id) fixing.current = '';
    }, 15_000);
  };

  const playingRef = useRef(playing);
  playingRef.current = playing;
  const videoLoaded = useRef(false);
  /** When the current video was last told to load (a pause right after it is the engine, not you). */
  const loadedAt = useRef(0);
  const markLoad = () => {
    loadedAt.current = performance.now();
  };
  const key = current ? `${current.id}|${current.videoId ?? ''}|${current.url}` : '';
  useEffect(() => {
    const a = audio.current;
    const t = current;
    setTime(0);
    setDuration(t?.duration ?? 0);
    if (!t) {
      a?.removeAttribute('src');
      showVideo(false);
      return;
    }
    // A Spotify song: find its YouTube video first, then this effect runs again.
    if (t.query && !t.videoId) {
      let cancelled = false;
      setResolving(true);
      resolveLookup(t)
        .then((found) => {
          if (cancelled) return;
          if (!found) return nextRef.current(true);
          setQueue((q) => q.map((x) => (x.id === t.id ? found : x)));
        })
        .catch(() => !cancelled && nextRef.current(true))
        .finally(() => !cancelled && setResolving(false));
      return () => {
        cancelled = true;
      };
    }
    setResolving(false);
    if (xf.current && xf.current.to !== t.videoId) endCrossfade(false); // moved on mid-crossfade
    if (t.videoId && crossfaded.current === t.videoId) {
      // The crossfade already started this video in the other player: nothing to load.
      crossfaded.current = '';
      videoLoaded.current = true;
      showVideo(true);
      return;
    }
    const hadVideo = videoLoaded.current;
    videoLoaded.current = Boolean(t.videoId);
    if (t.videoId) {
      a?.pause();
      a?.removeAttribute('src');
      showVideo(true);
      if (playingRef.current) revealForPlay();
      void getPlayer().then((p) => {
        p.setVolume(fadeRef.current ? 0 : level); // with fading on, it rises from silence
        // Switching versions mid-song (swapVideo) carries on from the same point in the song.
        const startSeconds = startAtRef.current;
        startAtRef.current = 0;
        if (startSeconds) setTime(startSeconds);
        if (playingRef.current) {
          markLoad();
          p.loadVideoById({ videoId: t.videoId!, startSeconds });
          makeSureItStarts(p, t.videoId!);
        } else p.cueVideoById({ videoId: t.videoId!, startSeconds });
      });
    } else {
      showVideo(false);
      if (hadVideo) void getPlayer().then((p) => p.stopVideo()); // keep the YouTube player quiet
      if (a) {
        a.src = t.url;
        if (playingRef.current) void a.play().catch(() => setPlaying(false));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Listening stats (lib/stats): a song counts as played after 30 s of playing, and listening
  // time adds up every 30 s after that. Counted per song (switching its video doesn't recount).
  const listened = useRef({ id: '', secs: 0 });
  useEffect(() => {
    if (!playing || !current || current.query) return;
    const track = current;
    const id = window.setInterval(() => {
      const l = listened.current;
      if (l.id !== track.id) listened.current = { id: track.id, secs: 0 };
      const n = ++listened.current.secs;
      if (n === 30) recordPlay(track, 30);
      else if (n > 30 && n % 30 === 0) addListening(30);
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, current?.id, current?.query]);

  // "Recently played": songs that actually started playing.
  useEffect(() => {
    if (playing && current && !current.query) setHistory((h) => (h[0]?.id === current.id ? h : [current, ...h.filter((x) => x.id !== current.id)].slice(0, 40)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, key]);
  useEffect(() => setVideoPlaying(playing && isVideo), [playing, isVideo]);

  // When the window comes back (from the tray, minimised, behind a game), a song that should be
  // playing but was held back starts.
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden || !playingRef.current || !videoLoaded.current) return;
      void getPlayer().then((p) => {
        if (p.getPlayerState() !== YT_PLAYING && p.getPlayerState() !== YT_ENDED) {
          revealForPlay();
          p.playVideo();
        }
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  /**
   * Belt and braces: if the player should be playing this video but YouTube is still sitting on
   * it (cued / not started) a moment later, start it.
   */
  const makeSureItStarts = (p: YT.Player, id: string) => {
    window.setTimeout(() => {
      const s = p.getPlayerState();
      const sameVideo = currentIdRef.current === id;
      if (playingRef.current && sameVideo && (s === YT_CUED || s === YT_UNSTARTED)) {
        revealForPlay();
        p.playVideo();
      }
    }, 1200);
  };

  useEffect(() => {
    if (!playing) endCrossfade(true);
    if (!current || current.query) return;
    if (current.videoId) {
      if (playing) revealForPlay();
      void getPlayer().then((p) => {
        if (!playing) return p.pauseVideo();
        // After the queue ran out the video sits at its end; Play starts it over. (Reloading, not
        // seekTo: seeking a finished video reports "paused", which would stop the player again.)
        const d = p.getDuration();
        if (p.getPlayerState() === YT_ENDED || (d > 0 && d - p.getCurrentTime() < 1)) {
          markLoad();
          p.loadVideoById(current.videoId!);
        }
        else p.playVideo();
        makeSureItStarts(p, current.videoId!);
      });
    } else if (audio.current && current.url) {
      if (playing) void audio.current.play().catch(() => setPlaying(false));
      else audio.current.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, key]);

  useEffect(() => {
    if (audio.current) audio.current.volume = level / 100;
    if (videoLoaded.current) void getPlayer().then((p) => p.setVolume(level));
  }, [level]);

  // ---------- crossfade ----------
  /** A crossfade under way: the video coming in, the player going out, the volume ramp. */
  const xf = useRef<{ to: string; old: YT.Player | null; next: YT.Player; timer: number } | null>(null);
  /** The video the crossfade started, so the load effect doesn't load it again. */
  const crossfaded = useRef('');
  /** The next video, loaded paused in the standby player; one that failed to load there. */
  const cued = useRef('');
  const standbyBad = useRef('');
  const resolvingAhead = useRef('');
  useEffect(() => {
    setStandbyEvents({
      onState: () => {},
      onError: () => {
        // The next video won't play: no crossfade into it (playing it normally finds another video).
        standbyBad.current = cued.current;
        cued.current = '';
      },
    });
  }, []);
  /** Stop crossfading now: the old song stops, the new one plays at full volume (or stays as it is). */
  const endCrossfade = (full: boolean) => {
    const c = xf.current;
    if (!c) return;
    xf.current = null;
    window.clearInterval(c.timer);
    c.old?.stopVideo();
    settleLayers();
    if (full) c.next.setVolume(levelRef.current);
  };
  /** Called by the poll in the last half minute of a song: gets the next song ready, then fades into it. */
  const crossfadeNext = (step: 'none' | 'cue' | 'start') => {
    const { queue: q, index: i } = stateRef.current;
    const n = nextIndex(i, q.length, repeatRef.current, true);
    const nt = q[n];
    if (n === i || !nt) return;
    if (nt.query && !nt.videoId) {
      // A Spotify song: find its video now, so it's ready in time.
      if (resolvingAhead.current === nt.id) return;
      resolvingAhead.current = nt.id;
      void resolveLookup(nt)
        .then((found) => found && setQueue((cur) => cur.map((x) => (x.id === nt.id ? found : x))))
        .catch(() => {});
      return;
    }
    const vid = nt.videoId;
    if (!vid || vid === standbyBad.current || step === 'none' || xf.current) return;
    if (step === 'cue') {
      if (cued.current === vid) return;
      cued.current = vid;
      void getStandby().then((s) => {
        s.setVolume(0);
        s.cueVideoById(vid);
      });
      return;
    }
    const seconds = crossfadeRef.current;
    const wasCued = cued.current === vid;
    cued.current = '';
    void getStandby().then((s) => {
      // Still on the same song, still playing, and not already fading?
      if (xf.current || !playingRef.current || stateRef.current.index !== i || stateRef.current.queue[n]?.videoId !== vid) return;
      s.setVolume(0);
      if (wasCued) s.playVideo();
      else s.loadVideoById(vid);
      revealForPlay();
      const old = swapPlayers(seconds);
      const from = performance.now();
      const timer = window.setInterval(() => {
        const k = (performance.now() - from) / (seconds * 1000);
        const [down, up] = crossfadeLevels(k);
        old?.setVolume(Math.round(levelRef.current * down));
        s.setVolume(Math.round(levelRef.current * up));
        if (k >= 1) endCrossfade(true);
      }, 100);
      xf.current = { to: vid, old, next: s, timer };
      crossfaded.current = vid;
      markLoad();
      setIndex(n);
    });
  };

  // Progress: <audio> reports it; the YouTube player is asked twice a second. The same check
  // moves on when a video has ended: while the window is hidden (in the tray, behind a game),
  // YouTube's "ended" event can go missing and the song would sit at its last second.
  const videoId = current?.videoId;
  useEffect(() => {
    if (!isVideo || !playing) return;
    let endedTicks = 0;
    let lastVol = -1;
    let movedOn = false;
    const id = window.setInterval(() => {
      void getPlayer().then((p) => {
        const t = p.getCurrentTime() || 0;
        setTime(t);
        const d = p.getDuration();
        if (d) setDuration(d);
        // Long songs fade out a second early and move on (see VIDEO_EARLY_END); short clips play out.
        const early = earlyEnd(fadeRef.current, d);
        if (xf.current) return; // the crossfade sets both players' volumes
        const v = Math.round(levelRef.current * fadeAt(t, d - early));
        if (v !== lastVol && (fadeRef.current || lastVol >= 0)) {
          p.setVolume(v);
          lastVol = v;
        }
        if (crossfadeRef.current && repeatRef.current !== 'one' && sleepRef.current !== 'end') {
          if (crossfadeStep(t + 30, d, crossfadeRef.current, early) !== 'none') crossfadeNext(crossfadeStep(t, d, crossfadeRef.current, early));
        }
        endedTicks = p.getPlayerState() === YT_ENDED ? endedTicks + 1 : 0;
        if (endedTicks === 3) songEnded();
        else if (!movedOn && shouldMoveOn(t, d, early, p.getPlayerState() === YT_PLAYING)) {
          movedOn = true;
          songEnded();
        }
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [isVideo, playing, videoId, songEnded]);

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    const onTime = () => {
      setTime(a.currentTime);
      const v = (levelRef.current / 100) * fadeAt(a.currentTime, Number.isFinite(a.duration) ? a.duration : 0);
      if (Math.abs(a.volume - v) > 0.005) a.volume = v;
    };
    const onMeta = () => setDuration(Number.isFinite(a.duration) ? a.duration : 0);
    const onEnd = () => songEnded();
    const onErr = () => a.getAttribute('src') && nextRef.current(true); // skip tracks that fail to load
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
  }, []);

  // Near the end of a song, warm up the next one when it's an Audius song: its stream (the
  // redirect to a content node, the connection and the first bytes) is fetched by a muted, unseen
  // audio element, so it starts sooner. Not gapless. YouTube songs can't do this: there is one
  // video player.
  const upcoming = playing ? queue[nextIndex(index, queue.length, repeat, true)] : undefined;
  const warmUrl = upcoming && upcoming !== current && !upcoming.videoId && upcoming.url.startsWith('https://') ? upcoming.url : null;
  const warm = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!warmUrl || typeof Audio === 'undefined') return;
    const id = window.setInterval(() => {
      const left = duration - clock.get();
      if (!(duration > 0 && left < WARM_UP)) return;
      window.clearInterval(id);
      if (warm.current?.src === warmUrl) return;
      warm.current?.removeAttribute('src');
      const w = new Audio();
      w.muted = true;
      w.preload = 'auto';
      w.src = warmUrl;
      w.load();
      warm.current = w;
    }, 1000);
    return () => window.clearInterval(id);
  }, [warmUrl, duration, clock]);
  // Once the next song is playing, let the warm-up go (a few seconds later, so it can't cut off
  // the connection the real player is reusing) so it doesn't keep downloading.
  const currentId = current?.id;
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (warm.current && warm.current.src !== warmUrl) {
        warm.current.removeAttribute('src');
        warm.current.load();
        warm.current = null;
      }
    }, 8000);
    return () => window.clearTimeout(id);
  }, [currentId, warmUrl]);

  const seek = useCallback(
    (s: number) => {
      if (isVideo) void getPlayer().then((p) => p.seekTo(s, true));
      else if (audio.current) audio.current.currentTime = s;
      setTime(s);
    },
    [isVideo],
  );

  // ---------- queue ----------
  /** Play `track`; with `tracks`, the queue becomes that list (an album/playlist/search result). */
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

  const playList = useCallback((tracks: Track[], shuffled = false) => {
    if (!tracks.length) return;
    const list = [...tracks];
    if (shuffled) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    setQueue(list);
    setIndex(0);
    setPlaying(true);
  }, []);

  const addToQueue = useCallback((tracks: Track[]) => {
    setQueue((q) => [...q, ...tracks.filter((t) => !q.some((x) => x.id === t.id))]);
  }, []);

  /** Spotify's "Play next": right after the current song. */
  const playNext = useCallback(
    (track: Track) => {
      setQueue((q) => {
        const without = q.filter((x) => x.id !== track.id);
        const cur = q[index];
        const at = cur ? without.findIndex((x) => x.id === cur.id) + 1 : 0;
        const nq = [...without.slice(0, at), track, ...without.slice(at)];
        if (cur) setIndex(nq.findIndex((x) => x.id === cur.id));
        return nq;
      });
    },
    [index],
  );

  const removeFromQueue = useCallback(
    (i: number) => {
      setQueue((q) => q.filter((_, k) => k !== i));
      setIndex((cur) => (i < cur ? cur - 1 : cur));
    },
    [],
  );

  /** Drag-and-drop in the queue. */
  const moveInQueue = useCallback(
    (from: number, to: number) => {
      if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
      // Two separate pure updates (an update inside another's updater runs twice in StrictMode).
      setQueue((q) => moveItem(q, from, to));
      setIndex((cur) => indexAfterMove(cur, from, to));
    },
    [queue.length],
  );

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

  /** Like / unlike. Accepts the track (preferred) or, for old callers, just its id. */
  const toggleLike = useCallback(
    (t: Track | string) => {
      const track = typeof t === 'string' ? queue.find((x) => x.id === t) : t;
      const id = typeof t === 'string' ? t : t.id;
      setLikedTracks((l) => (l.some((x) => x.id === id) ? l.filter((x) => x.id !== id) : track ? [track, ...l] : l));
    },
    [queue],
  );

  /** Add many songs to Liked Songs at once (an imported "Liked Songs" export), in their order, before the rest. */
  const addLiked = useCallback((tracks: Track[]) => {
    setLikedTracks((l) => {
      const have = new Set(l.map((t) => t.id));
      const names = new Set(l.map((t) => `${t.artist}|${t.title}`.toLowerCase()));
      const add = tracks.filter((t) => !have.has(t.id) && !names.has(`${t.artist}|${t.title}`.toLowerCase()));
      return [...add, ...l];
    });
  }, []);

  const clearLiked = useCallback(() => setLikedTracks([]), []);

  /** "Not interested": never suggest this song again, and take it out of what's coming up. */
  const hideSong = useCallback(
    (track: Track) => {
      const key = playKey(track);
      setHidden((h) => (h.some((x) => x.key === key) ? h : [{ key, title: track.title, artist: track.artist }, ...h].slice(0, 500)));
      const { queue: q, index: i } = stateRef.current;
      if (q[i] && playKey(q[i]) === key) nextRef.current(true);
      setQueue((cur) => cur.filter((t, k) => k <= i || playKey(t) !== key));
    },
    [],
  );
  const restoreHidden = useCallback((list: HiddenSong[]) => setHidden(list), []);
  /** Puts Liked Songs back as they were (Undo). */
  const restoreLiked = useCallback((tracks: Track[]) => setLikedTracks(tracks), []);

  /** Song radio: play `seed` now, then fill the queue with songs like it (lib/music songRadio). */
  const startRadio = useCallback(async (seed: Track) => {
    setQueue([seed]);
    setIndex(0);
    setPlaying(true);
    const skip = new Set([...stateRef.current.history.map((t) => t.id), ...[...playedToday()].map((k) => `play:${k}`), ...avoidNow()]);
    try {
      const list = await songRadio(seed, skip, preferredArtists());
      // Keep the playing copy (it may have been matched to its video meanwhile).
      setQueue((q) => (q[0]?.id === seed.id ? [q[0], ...list.slice(1).filter((t) => t.id !== seed.id)] : q));
    } catch {
      /* offline or out of quota: the song plays on its own, Autoplay may add more later */
    }
  }, []);

  /**
   * Play another video of the same song, from `startAt` seconds: the audio version while lyrics
   * show (it matches their timing), or back to the music video. `mv` is the music video to return to.
   */
  const startAtRef = useRef(0);
  const swapVideo = useCallback((trackId: string, videoId: string, duration: number, startAt: number, mv?: Track['mv']) => {
    startAtRef.current = Math.max(0, startAt);
    setQueue((q) => q.map((t) => (t.id === trackId ? { ...t, videoId, duration, mv } : t)));
  }, []);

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
    navigator.mediaSession.setActionHandler('nexttrack', () => nextRef.current());
    navigator.mediaSession.setActionHandler('previoustrack', prev);
  }, [current, prev]);

  return useMemo(
    () => ({
      queue, index, current, playing, setPlaying, clock, duration, volume, setVolume, repeat, cycleRepeat,
      liked, likedTracks, toggleLike, addLiked, clearLiked, restoreLiked, swapVideo, startRadio, history, resolving, next, prev, seek, playTrack, playList, addToQueue, playNext,
      crossfade, setCrossfade, removeFromQueue, moveInQueue, shuffle, clear, setIndex, autoplay, setAutoplay, sleep, setSleep, hidden, hideSong, restoreHidden,
    }),
    [queue, index, current, playing, clock, duration, volume, setVolume, repeat, liked, likedTracks, toggleLike, addLiked, clearLiked, restoreLiked, swapVideo, startRadio, history, resolving,
      hidden, hideSong, restoreHidden,
      next, prev, seek, playTrack, playList, addToQueue, playNext, removeFromQueue, moveInQueue, shuffle, clear, cycleRepeat, autoplay,
      sleep, crossfade],
  );
}

export type Player = ReturnType<typeof usePlayer>;

/** The playback position, for the few things that show it (re-renders only them). */
export function usePlayerTime(player: Pick<Player, 'clock'>) {
  return useSyncExternalStore(player.clock.subscribe, player.clock.get);
}
