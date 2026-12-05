import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import {
  Captions, Clapperboard, GalleryHorizontal, Minimize, PanelRightClose, PanelRightOpen, Trash2, Heart, House, Image as ImageIcon, ImagePlus, Infinity as InfinityIcon, Keyboard, Library, ListMusic, Maximize2, Moon, PictureInPicture2, Maximize, MicVocal, Pin, Pause, Play, Repeat, Repeat1, Search, Shuffle,
  SkipBack, SkipForward, SlidersHorizontal, Volume2, VolumeX, Disc3,
} from 'lucide-react';
import { audiusTrending } from '../lib/audius';
import { findAudioVersion, youtubeChart } from '../lib/music';
import { usePlayerTime, type Player, type Track } from '../state/usePlayer';
import { useLibrary } from '../state/useLibrary';
import { ArtistName, Cover, fmt, gradient, OpenArtist, useText } from './music/common';
import { ArtistPage, HomePage, PlaylistPage, SearchPage, type View } from './music/pages';
import { Modal } from './Modal';
import { LibraryPanel, NowPlayingOverlay, ImportDialog, VideoSlot } from './music/panels';
import { LiveLyrics, useLyrics } from './music/LiveLyrics';
import { followSlots, setYouTubeCaptions } from '../lib/videoHost';
import { CropImage } from './music/CropImage';

const readLS = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writeLS = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* too large or blocked: keep for this session */
  }
};

type NowStyle = 'cards' | 'video' | 'image';
const NOW_STYLES: { s: NowStyle; icon: typeof Disc3 }[] = [
  { s: 'cards', icon: GalleryHorizontal },
  { s: 'video', icon: Clapperboard },
  { s: 'image', icon: ImageIcon },
];

/** An on/off row in the Customize panel. */
function Toggle({ on, onChange, icon: Icon, label, note }: { on: boolean; onChange: () => void; icon: typeof Disc3; label: string; note?: string }) {
  return (
    <button className="rp-toggle" role="switch" aria-checked={on} onClick={onChange} title={note}>
      <Icon size={17} />
      <span className="rp-toggle-text">
        <b>{label}</b>
        {note && <small>{note}</small>}
      </span>
      <span className={`switch ${on ? 'on' : ''}`} aria-hidden="true">
        <i />
      </span>
    </button>
  );
}

/**
 * A side panel that opens while the mouse is at the screen's edge (or over the panel) and closes
 * shortly after it leaves; `leaving` is the brief slide-out before it's gone.
 */
function usePeek() {
  const [peek, setPeek] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const clear = () => window.clearTimeout(timer.current);
  /** The mouse reached the edge: open after a moment (just passing by doesn't count). */
  const open = () => {
    clear();
    timer.current = window.setTimeout(() => {
      setLeaving(false);
      setPeek(true);
    }, 90);
  };
  /** The mouse is (back) over the panel: stay. */
  const stay = () => {
    clear();
    setLeaving(false);
  };
  /** The mouse left: close after a short grace period, with the slide-out. */
  const close = () => {
    clear();
    timer.current = window.setTimeout(() => {
      setLeaving(true);
      timer.current = window.setTimeout(() => {
        setPeek(false);
        setLeaving(false);
      }, 200);
    }, 380);
  };
  /** Gone at once (the panel was pinned or closed by hand). */
  const reset = () => {
    clear();
    setPeek(false);
    setLeaving(false);
  };
  useEffect(() => clear, []);
  return { peek, leaving, open, stay, close, reset };
}

// ---------- the parts that follow the playback position (the rest doesn't redraw with it) ----------
/**
 * The bar along the top of the player bar: a coloured fill that runs with the song, and drag to
 * seek. Pointing at it shows the time at that spot; on a phone the times sit at both ends.
 */
function SeekBar({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  const pct = total ? Math.min(100, (time / total) * 100) : 0;
  const [tip, setTip] = useState<number | null>(null); // 0–1 along the bar, while pointing at it
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <>
      <span className="seek-time">{fmt(Math.min(time, total))}</span>
      <div className="seek-line" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setTip(null)} onPointerUp={(e) => e.pointerType !== 'mouse' && setTip(null)}>
        <div className={`seek-track${player.playing ? ' on' : ''}`} aria-hidden>
          <i style={{ width: `${pct}%` }} />
        </div>
        <input
          className="seek"
          type="range"
          min={0}
          max={Math.max(total, 1)}
          step={0.5}
          value={Math.min(time, total)}
          onChange={(e) => player.seek(Number(e.target.value))}
          aria-label="Seek"
        />
        {tip !== null && total > 0 && (
          <span className="seek-tip" style={{ left: `${tip * 100}%` }} aria-hidden>
            {fmt(tip * total)}
          </span>
        )}
      </div>
      <span className="seek-time">{fmt(total)}</span>
    </>
  );
}
function ProgressFill({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  return <i style={{ width: `${total ? Math.min(100, (time / total) * 100) : 0}%` }} />;
}
function TimeText({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  return (
    <>
      {fmt(time)} / {fmt(total)}
    </>
  );
}

const PHONE = '(max-width: 700px)';
function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const onChange = () => setOn(m.matches);
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [query]);
  return on;
}

export function PlayerView({ player }: { player: Player }) {
  const x = useText();
  const library = useLibrary();
  const { queue, index, current, playing } = player;
  const [view, setView] = useState<View>(() => (queue.length ? { kind: 'now' } : { kind: 'home' }));
  // Phones: Your Library is a screen of its own (a tab in the bottom bar), closed to start with.
  const isPhone = useMedia(PHONE);
  const [panel, setPanelState] = useState(() => !matchMedia(PHONE).matches && readLS('asm:player:panel') !== 'closed');
  const setPanel = (open: boolean) => {
    leftPeek.reset();
    setPanelState(open);
    if (!isPhone) writeLS('asm:player:panel', open ? 'open' : 'closed');
  };
  const [bg, setBg] = useState<string | null>(() => readLS('asm:player:bg'));
  // Now Playing style: the cards (coverflow), the music video large, or your own picture with lyrics.
  const [nowStyle, setNowStyle] = useState<NowStyle>(() => {
    const s = readLS('asm:player:nowStyle');
    return s === 'video' || s === 'image' ? s : 'cards';
  });
  // Lyrics as subtitles on Now Playing (on unless turned off).
  const [subs, setSubs] = useState(() => readLS('asm:player:subs') !== 'off');
  const toggleSubs = () => {
    setSubs(!subs);
    writeLS('asm:player:subs', subs ? 'off' : 'on');
  };
  // Music video full screen: the video fills the screen, lyrics on it. Esc (or leaving the
  // screen's full-screen mode) comes back.
  const [mvFullState, setMvFullState] = useState(false);
  const setMvFull = (on: boolean) => {
    setMvFullState(on);
    if (on) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  useEffect(() => {
    const onChange = () => !document.fullscreenElement && setMvFullState(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMvFullState(false);
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const mvFull = mvFullState && view.kind === 'now' && nowStyle === 'video';
  // While our lyrics are on screen, YouTube's own captions would be a second, different set.
  useEffect(() => setYouTubeCaptions(!(subs && view.kind === 'now')), [subs, view.kind]);
  // Mute remembers the volume to go back to.
  const unmuteTo = useRef(50);
  const toggleMute = () => {
    if (player.volume === 0) player.setVolume(unmuteTo.current || 50);
    else {
      unmuteTo.current = player.volume;
      player.setVolume(0);
    }
  };
  const chooseStyle = (s: NowStyle) => {
    setNowStyle(s);
    writeLS('asm:player:nowStyle', s);
    if (s === 'image' && !bg) bgRef.current?.click(); // pick the picture straight away
  };
  // The Customize panel on the right; remembered like Your Library (not on phones, where it's a screen).
  const [menu, setMenuState] = useState(() => !matchMedia(PHONE).matches && readLS('asm:player:rpanel') === 'open');
  const setMenu = (open: boolean | ((o: boolean) => boolean)) => {
    rightPeek.reset();
    setMenuState((o) => {
      const next = typeof open === 'function' ? open(o) : open;
      if (!matchMedia(PHONE).matches) writeLS('asm:player:rpanel', next ? 'open' : 'closed');
      else if (next) setPanelState(false); // one panel at a time on a phone
      return next;
    });
  };
  const [np, setNp] = useState(false);
  const [spotify, setSpotify] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);

  const [keysHelp, setKeysHelp] = useState(false);

  const gearRef = useRef<HTMLButtonElement>(null);
  const leftPeek = usePeek();
  const rightPeek = usePeek();

  // Sleep timer: minutes left, refreshed while it runs.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!player.sleep || player.sleep === 'end') return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [player.sleep]);
  const sleepText = !player.sleep
    ? ''
    : player.sleep === 'end'
      ? x.sleepAtEnd
      : x.sleepLeft.replace('{m}', String(Math.max(1, Math.ceil((player.sleep.until - now) / 60_000))));

  // Mini player (desktop app only): the window shrinks to a small always-on-top bar.
  const bridge = (window as any).ambient as { setMini?: (on: boolean) => Promise<unknown> } | undefined;
  const canMini = Boolean(bridge?.setMini);
  const [mini, setMiniState] = useState(false);
  const setMini = (on: boolean) => {
    setMiniState(on);
    if (on) setNp(false);
    document.documentElement.classList.toggle('mini', on);
    void bridge?.setMini?.(on);
  };

  const open = (v: View) => {
    setView(v);
    if (isPhone) setPanelState(false); // the page takes the screen
    mainRef.current?.scrollTo({ top: 0 });
  };
  const openArtist = (name: string) => {
    setNp(false);
    open({ kind: 'artist', name });
  };

  // Keyboard shortcuts (Space is handled app-wide). Not while typing in a field.
  const keyState = useRef({ player, current, view });
  keyState.current = { player, current, view };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.altKey || el.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('.modal')) return;
      const { player: p, current: cur } = keyState.current;
      const ctrl = e.ctrlKey || e.metaKey;
      let done = true;
      if (ctrl && e.key === 'ArrowRight') p.next();
      else if (ctrl && e.key === 'ArrowLeft') p.prev();
      else if (ctrl) done = false;
      else if (e.key === 'ArrowRight') p.seek(Math.min(p.clock.get() + 5, (p.duration || cur?.duration || 0) - 1));
      else if (e.key === 'ArrowLeft') p.seek(Math.max(p.clock.get() - 5, 0));
      else if (e.key === 'ArrowUp') p.setVolume(Math.min(100, p.volume + 5));
      else if (e.key === 'ArrowDown') p.setVolume(Math.max(0, p.volume - 5));
      // Letters by physical key (e.code), so they work with the Thai keyboard layout too.
      else if (e.code === 'KeyL' && cur) p.toggleLike(cur);
      else if (e.code === 'KeyR') p.cycleRepeat();
      // [ and ]: lyrics half a second earlier / later (for music videos timed differently).
      else if (e.code === 'Slash' && e.shiftKey) setKeysHelp(true);
      else if (e.code === 'Slash') open({ kind: 'search' });
      else done = false;
      if (done) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // First run: start with what's popular in Thailand (YouTube), or Audius' trending songs.
  useEffect(() => {
    if (queue.length) return;
    let live = true;
    youtubeChart('TH')
      .catch(() => audiusTrending())
      .then((t) => live && t.length && player.addToQueue(t.slice(0, 20)))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const tracks: Track[] = Array.from(e.target.files ?? []).map((f) => ({
      id: `file:${f.name}:${f.size}`,
      title: f.name.replace(/\.[^.]+$/, ''),
      artist: x.localFile,
      cover: null,
      url: URL.createObjectURL(f),
      source: 'File',
    }));
    if (tracks.length) {
      player.addToQueue(tracks);
      if (!current) player.playTrack(tracks[0]);
    }
    e.target.value = '';
  };

  // A chosen picture is cropped to the window's shape first (CropImage), then saved.
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const pickBg = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // choosing the same file again still works
    if (f) setCropSrc(URL.createObjectURL(f));
  };
  const closeCrop = () => {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  };
  const setPicture = (url: string | null) => {
    setBg(url);
    writeLS('asm:player:bg', url);
  };

  // The coverflow: the current song large, up to four either side fading out.
  const slots = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((o) => ({ o, track: queue[index + o] }));
  // Your picture is the background only in the Background picture style; the others use the song.
  const ownBg = nowStyle === 'image' ? bg : null;
  const bgImage = ownBg ?? current?.cover ?? null;
  const total = player.duration || current?.duration || 0;
  const liked = !!current && player.liked.includes(current.id);
  const nav: { v: View; label: string; icon: typeof House }[] = [
    { v: { kind: 'now' }, label: x.now, icon: Disc3 },
    { v: { kind: 'home' }, label: x.home, icon: House },
    { v: { kind: 'search' }, label: x.search, icon: Search },
  ];

  // Lyrics in time with the song: they're timed to the audio release, and a music video often runs
  // longer (an opening scene…). Outside the MV style, with subtitles on, play the song's audio
  // version instead (found by its length); the MV style brings the music video back. Either way
  // the song carries on from the same point.
  const lyrics = useLyrics(current);
  const videoLength = player.duration;
  useEffect(() => {
    const songLength = lyrics?.duration;
    if (!current?.videoId || !lyrics?.synced || !songLength) return;
    const wantMv = nowStyle === 'video' || !subs;
    if (wantMv && current.mv) {
      // Back to the music video, at the same point of the song (its extra length taken as an intro).
      const intro = Math.max(0, current.mv.duration - songLength);
      player.swapVideo(current.id, current.mv.videoId, current.mv.duration, player.clock.get() + intro, undefined);
      return;
    }
    if (wantMv || current.mv || !videoLength || videoLength - songLength <= 8) return;
    let live = true;
    const track = current;
    void findAudioVersion(track, songLength).then((audio) => {
      if (!live || !audio) return;
      const intro = Math.max(0, videoLength - songLength);
      player.swapVideo(track.id, audio.videoId, audio.duration, player.clock.get() - intro, { videoId: track.videoId!, duration: videoLength });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.videoId, lyrics, nowStyle, subs, videoLength]);

  // Layout changes that move the video's place without an animation: tell the video layer.
  useLayoutEffect(() => followSlots(500), [panel, menu, view.kind, nowStyle, mvFull, np, mini, index]);

  return (
    <OpenArtist.Provider value={openArtist}>
    <div className={`player-view ${menu ? 'rpanel-open' : ''} ${mvFull ? 'mv-full' : ''} ${ownBg ? 'custom-bg' : ''} ${panel ? 'panel-open' : ''} view-${view.kind} style-${nowStyle}`}>
      {/* The colour layer underneath shows through if the picture fails to load. */}
      <div
        className="player-bg"
        style={{ backgroundImage: [bgImage && `url("${bgImage}")`, current ? gradient(current) : null].filter(Boolean).join(', ') || undefined }}
      />
      <div className="player-shade" />

      <nav className="music-nav" aria-label="Music">
        {nav.map(({ v, label, icon: Icon }) => {
          const on = view.kind === v.kind && !(isPhone && panel);
          return (
            <button key={v.kind} className={on ? 'active' : ''} onClick={() => open(v)} aria-pressed={on}>
              <Icon size={15} /> <span>{label}</span>
            </button>
          );
        })}
        <button className={`nav-library ${panel ? 'active' : ''}`} onClick={() => setPanel(!panel)} aria-pressed={panel}>
          <Library size={15} /> <span>{x.library}</span>
        </button>
      </nav>

      {/* Your Library: pinned open (pushes the page aside), or peeking while the mouse is at the
          left edge (floats over the page). The thin bar on the edge shows it's there. */}
      {panel || leftPeek.peek ? (
        <div className="peek-zone" onMouseEnter={leftPeek.stay} onMouseLeave={() => !panel && leftPeek.close()}>
          {!panel && <div className="edge-bridge left" />}
          <LibraryPanel
            player={player}
            library={library}
            view={view}
            open={open}
            pinned={panel}
            peeking={!panel}
            leaving={!panel && leftPeek.leaving}
            onPin={() => (leftPeek.reset(), setPanel(true))}
            onClose={() => (leftPeek.reset(), setPanel(false))}
            onImport={() => setSpotify(true)}
          />
        </div>
      ) : (
        <div
          className="edge-handle left"
          onMouseEnter={leftPeek.open}
          onMouseLeave={leftPeek.close}
          onClick={() => setPanel(true)}
          title={x.showPanel}
          role="button"
          aria-label={x.showPanel}
        />
      )}


      {view.kind === 'now' && nowStyle === 'video' ? (
        <section className={`now-video ${mvFull ? 'full' : ''}`} aria-label={x.now}>
          {current ? (
            <>
              <div className="nv-frame">
                {current.videoId ? <VideoSlot className="nv-video" /> : <Cover track={current} className="nv-video" />}
                {/* An imported song is matched to its YouTube video when it first plays. */}
                {player.resolving && (
                  <span className="nv-finding">
                    <span className="spinner" aria-hidden="true" /> {x.finding}
                  </span>
                )}
                {/* Full screen: the lyrics sit on the video, like a film's subtitles. */}
                {mvFull && subs && <LiveLyrics player={player} className="ll-full" strict />}
              </div>
              {mvFull ? (
                <div className="nv-full-tools">
                  <button className={subs ? '' : 'off'} onClick={toggleSubs} title={subs ? x.subsOff : x.subsOn} aria-label={x.subs} aria-pressed={subs}>
                    <Captions size={16} />
                  </button>
                  <button onClick={() => setMvFull(false)} title={x.mvExit} aria-label={x.mvExit}>
                    <Minimize size={15} />
                  </button>
                </div>
              ) : (
                <>
                  <div className="nv-info">
                    <b>{current.title}</b>
                    <em>{current.source === 'File' ? current.artist : <ArtistName artist={current.artist} />}</em>
                    <button className="pill-btn nv-full-btn" onClick={() => setMvFull(true)}>
                      <Maximize size={14} /> {x.mvFull}
                    </button>
                  </div>
                  {subs && <LiveLyrics player={player} className="ll-video" strict />}
                </>
              )}
            </>
          ) : (
            <p className="hint">{x.loadingStart}</p>
          )}
        </section>
      ) : view.kind === 'now' && nowStyle === 'image' ? (
        <section className="now-image" aria-label={x.now}>
          {subs && <LiveLyrics player={player} className="ll-image" />}
          {current && (
            <div className="ni-card">
              {current.videoId ? <VideoSlot className="ni-video" /> : <Cover track={current} className="ni-video" />}
              <span className="ni-text">
                <b>{player.resolving ? x.finding : current.title}</b>
                <em>{current.source === 'File' ? current.artist : <ArtistName artist={current.artist} />}</em>
              </span>
            </div>
          )}
        </section>
      ) : view.kind === 'now' ? (
        <>
        {subs && <LiveLyrics player={player} className="ll-cards" />}
        <section className="stage" aria-label={x.now}>
          {current ? (
            <div className="carousel">
              {slots.map(({ o, track }) =>
                track ? (
                  <div
                    key={track.id}
                    className={`slide ${o === 0 ? 'now' : 'side'}`}
                    style={{ ['--o' as string]: o, ['--a' as string]: Math.abs(o), ['--s' as string]: Math.sign(o) }}
                    onClick={() => (o === 0 ? undefined : (player.setIndex(index + o), player.setPlaying(true)))}
                    role={o === 0 ? undefined : 'button'}
                    aria-label={track.title}
                  >
                    {o === 0 && track.videoId ? <VideoSlot className="slide-art" /> : <Cover track={track} className="slide-art" />}
                    {o === 0 ? (
                      <span className="slide-info" onClick={() => setNp(true)} role="button" title={x.nowPlayingView}>
                        <small>{player.resolving ? x.finding : x.now}</small>
                        <b>{track.title}</b>
                        <em>{track.artist}</em>
                        <span className="slide-progress">
                          <ProgressFill player={player} total={total} />
                        </span>
                      </span>
                    ) : (
                      <span className="slide-caption">{track.title}</span>
                    )}
                  </div>
                ) : null,
              )}
            </div>
          ) : (
            <p className="hint">{x.loadingStart}</p>
          )}
        </section>
        </>
      ) : (
        <main className="music-main" ref={mainRef}>
          {view.kind === 'home' && <HomePage player={player} library={library} open={open} />}
          {view.kind === 'search' && (
            <SearchPage player={player} library={library} open={open} onImport={() => setSpotify(true)} onFiles={() => fileRef.current?.click()} />
          )}
          {(view.kind === 'playlist' || view.kind === 'list') && <PlaylistPage player={player} library={library} open={open} view={view} />}
          {view.kind === 'artist' && <ArtistPage key={view.name} player={player} library={library} open={open} name={view.name} />}
        </main>
      )}
      <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={addFiles} />

      {/* Customize: a panel that slides in from the right, like Your Library on the left. */}
      {menu || rightPeek.peek ? (
        <div className="peek-zone" onMouseEnter={rightPeek.stay} onMouseLeave={() => !menu && rightPeek.close()}>
        {!menu && <div className="edge-bridge right" />}
        <aside
          className={`side-panel right-panel ${menu ? '' : 'peek'} ${!menu && rightPeek.leaving ? 'leaving' : ''}`}
          aria-label={x.customize}
        >
          <header>
            <h2>{x.customize}</h2>
            {menu ? (
              <button className="icon-btn" onClick={() => setMenu(false)} title={x.hideCustomize} aria-label={x.hideCustomize}>
                <PanelRightClose size={17} />
              </button>
            ) : (
              <button className="icon-btn" onClick={() => (rightPeek.reset(), setMenu(true))} title={x.pinPanel} aria-label={x.pinPanel}>
                <Pin size={16} />
              </button>
            )}
          </header>
          <div className="rp-body">
            <section>
              <h3>{x.nowStyle}</h3>
              <div className="style-tiles">
                {NOW_STYLES.map(({ s, icon: Icon }) => (
                  <button key={s} className={nowStyle === s ? 'active' : ''} aria-pressed={nowStyle === s} onClick={() => chooseStyle(s)}>
                    <Icon size={20} />
                    <span>{x.nowStyles[s]}</span>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <Toggle on={subs} onChange={toggleSubs} icon={Captions} label={x.subs} note={x.subsNote} />
              <Toggle
                on={player.autoplay}
                onChange={() => player.setAutoplay(!player.autoplay)}
                icon={InfinityIcon}
                label={x.autoplay}
                note={x.autoplayNote}
              />
            </section>

            {nowStyle === 'image' && (
            <section>
              <h3>{x.bg}</h3>
              <div className="rp-row">
                <button className="pill-btn" onClick={() => bgRef.current?.click()}>
                  <ImagePlus size={14} /> {bg ? x.bgChange : x.bgPick}
                </button>
                {bg && (
                  <button className="pill-btn" onClick={() => setPicture(null)}>
                    <Trash2 size={14} /> {x.bgRemove}
                  </button>
                )}
              </div>
              <p className="rp-note">{bg ? x.bgNoteOwn : x.bgNoteAuto}</p>
            </section>
            )}

            <section>
              <h3>
                {x.sleep}
                {sleepText && <span className="rp-status"> · {sleepText}</span>}
              </h3>
              <div className="rp-chips">
                <button className={!player.sleep ? 'on' : ''} onClick={() => player.setSleep(null)}>
                  {x.off}
                </button>
                {[15, 30, 60].map((m) => (
                  <button key={m} onClick={() => player.setSleep({ until: Date.now() + m * 60_000 })}>
                    {x.min.replace('{n}', String(m))}
                  </button>
                ))}
                <button className={player.sleep === 'end' ? 'on' : ''} onClick={() => player.setSleep('end')}>
                  {x.sleepEnd}
                </button>
              </div>
            </section>

            <section className="rp-links">
              {canMini && (
                <button onClick={() => setMini(true)} title={x.miniNote}>
                  <PictureInPicture2 size={16} /> {x.mini}
                </button>
              )}
              <button onClick={() => setKeysHelp(true)}>
                <Keyboard size={16} /> {x.shortcuts}
              </button>
            </section>
          </div>
        </aside>
        </div>
      ) : (
        <>
          <div
            className="edge-handle right"
            onMouseEnter={rightPeek.open}
            onMouseLeave={rightPeek.close}
            onClick={() => setMenu(true)}
            title={x.customize}
            role="button"
            aria-label={x.customize}
          />
          {/* Phones have no mouse: a button instead. */}
          <button className="panel-open-btn right phone-only" onClick={() => setMenu(true)} title={x.customize} aria-label={x.customize}>
            <PanelRightOpen size={18} />
          </button>
        </>
      )}

      <div className="bg-pick">
        {sleepText && !menu && (
          <button className="sleep-badge" title={x.sleep} onClick={() => setMenu(true)}>
            <Moon size={12} /> {sleepText}
          </button>
        )}
        <input ref={bgRef} type="file" accept="image/*" hidden onChange={pickBg} />
      </div>

      <footer className="player-bar">
        <div className="seek-wrap">
          <SeekBar player={player} total={total} />
        </div>
        <div className="bar-now" role="button" tabIndex={0} onClick={() => current && setNp(true)} title={x.nowPlayingView}>
          <Cover track={current ?? undefined} className="thumb" />
          <span className="track-text">
            <b>{current?.title ?? x.nothing}</b>
            <small>
              {current ? (
                player.resolving ? (
                  x.finding
                ) : (
                  <>
                    {current.source === 'File' ? current.artist : <ArtistName artist={current.artist} />} · {current.source === 'File' ? x.localFile : current.source}
                  </>
                )
              ) : (
                ''
              )}
            </small>
          </span>
        </div>
        <div className="bar-controls">
          <button className={`icon-btn ${liked ? 'on' : ''}`} onClick={() => current && player.toggleLike(current)} aria-label={liked ? x.unlike : x.like}>
            <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
          </button>
          <button className={`icon-btn ${player.repeat !== 'off' ? 'on' : ''}`} onClick={player.cycleRepeat} aria-label="Repeat" title={player.repeat === 'one' ? x.repeatOne : player.repeat === 'all' ? x.repeatAll : x.repeatOff}>
            {player.repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </button>
          <button className="icon-btn" onClick={player.prev} aria-label="Previous">
            <SkipBack size={19} />
          </button>
          <button className="play-btn" onClick={() => player.setPlaying((p) => !p)} aria-label={playing ? x.pause : x.play}>
            {playing ? <Pause size={22} /> : <Play size={22} />}
          </button>
          <button className="icon-btn" onClick={() => player.next()} aria-label="Next">
            <SkipForward size={19} />
          </button>
          <button className="icon-btn" onClick={player.shuffle} title={x.shuffle} aria-label={x.shuffle}>
            <Shuffle size={17} />
          </button>
        </div>
        <div className="bar-right">
          <button
            ref={gearRef}
            className={`icon-btn ${menu ? 'on' : ''}`}
            title={x.settings}
            aria-label={x.settings}
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
          >
            <SlidersHorizontal size={17} />
          </button>
          <button
            className={`icon-btn ${subs ? 'on' : ''}`}
            onClick={toggleSubs}
            title={subs ? x.subsOff : x.subsOn}
            aria-label={x.subs}
            aria-pressed={subs}
          >
            <Captions size={18} />
          </button>
          <button className={`icon-btn ${np ? 'on' : ''}`} onClick={() => setNp((v) => !v)} title={x.lyrics} aria-label={x.lyrics}>
            <MicVocal size={17} />
          </button>
          <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel(!panel)} title={panel ? x.hidePanel : x.showPanel} aria-label={x.queue}>
            <ListMusic size={18} />
          </button>
          <button className="icon-btn" onClick={toggleMute} title={player.volume === 0 ? x.unmute : x.mute} aria-label={player.volume === 0 ? x.unmute : x.mute}>
            {player.volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <input type="range" min={0} max={100} value={player.volume} onChange={(e) => player.setVolume(Number(e.target.value))} aria-label={x.volume} />
          <button className="icon-btn" onClick={fullscreen} title={x.full} aria-label={x.full}>
            <Maximize size={16} />
          </button>
          <span className="time">
            <TimeText player={player} total={total} />
          </span>
        </div>
      </footer>

      {np && <NowPlayingOverlay player={player} library={library} onClose={() => setNp(false)} />}
      {spotify && (
        <ImportDialog
          library={library}
          onClose={() => setSpotify(false)}
          onDone={(id) => {
            setSpotify(false);
            open({ kind: 'playlist', id });
          }}
          onLiked={(tracks) => {
            player.addLiked(tracks);
            setSpotify(false);
            open({ kind: 'playlist', id: 'liked' });
          }}
        />
      )}
      {mini && (
        <div className="mini-player" data-tauri-drag-region>
          {current?.videoId ? <VideoSlot className="mini-art" /> : <Cover track={current ?? undefined} className="mini-art" />}
          <div className="mini-main" data-tauri-drag-region>
            <span className="track-text" data-tauri-drag-region>
              <b data-tauri-drag-region>{current?.title ?? x.nothing}</b>
              <small data-tauri-drag-region>{player.resolving ? x.finding : current?.artist}</small>
            </span>
            <div className="mini-controls">
              <button className={`icon-btn ${liked ? 'on' : ''}`} onClick={() => current && player.toggleLike(current)} aria-label={liked ? x.unlike : x.like}>
                <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
              </button>
              <button className="icon-btn" onClick={player.prev} aria-label="Previous">
                <SkipBack size={17} />
              </button>
              <button className="play-btn small" onClick={() => player.setPlaying((p) => !p)} aria-label={playing ? x.pause : x.play}>
                {playing ? <Pause size={18} /> : <Play size={18} />}
              </button>
              <button className="icon-btn" onClick={() => player.next()} aria-label="Next">
                <SkipForward size={17} />
              </button>
              <button className="icon-btn" onClick={() => setMini(false)} title={x.miniExit} aria-label={x.miniExit}>
                <Maximize2 size={15} />
              </button>
            </div>
            <span className="mini-progress">
              <ProgressFill player={player} total={total} />
            </span>
          </div>
        </div>
      )}
      {cropSrc && (
        <CropImage
          src={cropSrc}
          aspect={window.innerWidth / window.innerHeight}
          onCancel={closeCrop}
          onDone={(url) => {
            setPicture(url);
            closeCrop();
          }}
        />
      )}
      {keysHelp && (
        <Modal title={x.shortcuts} onClose={() => setKeysHelp(false)}>
          <dl className="keys-list">
            {x.keys.map(([k, what]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </div>
    </OpenArtist.Provider>
  );
}
