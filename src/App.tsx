import { Suspense, useEffect, useRef, useState } from 'react';
import type { CreateTab } from './components/CreateModal';
import { MixerPanel } from './components/MixerPanel';
import { TemplatesPanel } from './components/TemplatesPanel';
import { TitleBar } from './components/TitleBar';
import { UpdateFailed } from './components/UpdateFailed';
import { YouTubeChannel } from './components/YouTubeChannel';
import type { RoutinesTab } from './components/RoutinesModal';
import { formatClock } from './lib/clock';
import { lazyPart } from './lib/lazyPart';
import { usePlayer } from './state/usePlayer';
import { useI18n } from './i18n';
import { readSharedMix } from './lib/share';
import { hasSharedPlaylist } from './lib/sharePlaylist';
import { readSyncLink } from './lib/sync';
import { useMixer } from './state/useMixer';
import { useRoutines } from './state/useRoutines';
import { useSync } from './state/useSync';
import { useUpdate } from './state/useUpdate';

// Loaded when first opened: the music player and the dialogs aren't part of the first download.
const loadPlayer = () => import('./components/PlayerView');
const PlayerView = lazyPart(() => loadPlayer().then((m) => m.PlayerView));
const SyncModal = lazyPart(() => import('./components/SyncModal').then((m) => m.SyncModal));
const SyncLinkPrompt = lazyPart(() => import('./components/SyncModal').then((m) => m.SyncLinkPrompt));
const RoutinesModal = lazyPart(() => import('./components/RoutinesModal').then((m) => m.RoutinesModal));
const CreateModal = lazyPart(() => import('./components/CreateModal').then((m) => m.CreateModal));
const VideoPickerModal = lazyPart(() => import('./components/VideoPickerModal').then((m) => m.VideoPickerModal));

// Each YouTube player is a whole embedded web page (~90 MB), so they only exist while
// sounds play, plus a short grace period so pause -> resume stays instant.
const PLAYER_LINGER_MS = 2 * 60 * 1000;
function useLinger(on: boolean, ms: number): boolean {
  const [kept, setKept] = useState(on);
  useEffect(() => {
    if (on) {
      setKept(true);
      return;
    }
    const id = window.setTimeout(() => setKept(false), ms);
    return () => window.clearTimeout(id);
  }, [on, ms]);
  return on || kept;
}

export default function App() {
  const mixer = useMixer();
  const player = usePlayer();
  const [mode, setModeState] = useState<'player' | 'mixer'>(() => {
    try {
      return localStorage.getItem('asm:mode') === 'mixer' ? 'mixer' : 'player';
    } catch {
      return 'player';
    }
  });
  const setMode = (m: 'player' | 'mixer') => {
    setModeState(m);
    try {
      localStorage.setItem('asm:mode', m);
    } catch {
      /* ignore */
    }
  };
  const { t } = useI18n();
  const [create, setCreate] = useState<{ tab: CreateTab; query?: string } | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const { playing, setPlaying, active, loadShared } = mixer;
  const playersOn = useLinger(playing, PLAYER_LINGER_MS);
  const [toast, setToast] = useState<string | null>(null);
  const sync = useSync();
  const update = useUpdate();
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncLinkCode, setSyncLinkCode] = useState<string | null>(null);
  const routines = useRoutines(mixer, t);
  const [routinesTab, setRoutinesTab] = useState<RoutinesTab | null>(null);
  const focusLabel =
    routines.run && routines.focusRemaining !== null
      ? `${routines.run.phase === 'focus' ? t('rt.focus') : t('rt.break')} ${formatClock(routines.focusRemaining)}`
      : null;

  // Opened from a shared link (#mix=…): load that mix, then tidy the URL.
  useEffect(() => {
    const open = () => {
      // #sync=CODE from another device's QR code or link: ask before connecting.
      const linkCode = readSyncLink();
      if (linkCode) {
        if (linkCode !== sync.meta?.code) setSyncLinkCode(linkCode);
        history.replaceState(null, '', location.pathname + location.search);
        return;
      }
      // #pl=… (a shared music playlist): the music player picks it up.
      if (hasSharedPlaylist()) return setMode('player');
      const shared = readSharedMix();
      if (!shared) return;
      if (loadShared(shared)) setToast(t('toast.sharedLoaded', { n: shared.sounds.length }));
      history.replaceState(null, '', location.pathname + location.search);
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadShared]);

  // Tell the user once when a new version has finished downloading.
  const updateVersion = update.version;
  useEffect(() => {
    if (updateVersion) setToast(t('update.toast', { v: updateVersion }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateVersion]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Ducking: tell the mixer when the music player is playing.
  const { setMusicPlaying } = mixer;
  useEffect(() => setMusicPlaying(player.playing), [player.playing, setMusicPlaying]);

  // Space toggles play/pause (outside text fields).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || el.closest('input, textarea, select, button, [role="button"]')) return;
      e.preventDefault();
      if (mode === 'player') player.setPlaying((p) => !p);
      else setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPlaying, mode, player.setPlaying]);

  // Tray menu Play/Pause and the global shortcuts (Ctrl+Alt+P, Ctrl+Alt+→ / ←, from anywhere in
  // Windows): they act on whichever mode is open, and the tray label follows it.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    const bridge = (window as any).ambient;
    const offs = [
      bridge?.onTogglePlay?.(() => (modeRef.current === 'player' ? player.setPlaying((p) => !p) : setPlaying((p) => !p))),
      bridge?.onMediaNext?.(() => modeRef.current === 'player' && player.next()),
      bridge?.onMediaPrev?.(() => modeRef.current === 'player' && player.prev()),
    ];
    return () => offs.forEach((off) => off?.());
  }, [setPlaying, player.setPlaying, player.next, player.prev]);
  useEffect(() => {
    (window as any).ambient?.setPlaying?.(mode === 'player' ? player.playing : playing && active.length > 0);
  }, [mode, player.playing, playing, active.length]);

  // Media keys / OS media overlay (the music player sets its own while it's open).
  useEffect(() => {
    if (!('mediaSession' in navigator) || mode === 'player') return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Ambient Sound Mixer', artist: t('media.sounds', { n: active.length }) });
    navigator.mediaSession.setActionHandler('play', () => setPlaying(true));
    navigator.mediaSession.setActionHandler('pause', () => setPlaying(false));
  }, [active.length, setPlaying, t, mode]);

  // Fetch the music player in the background soon after opening, so switching to it is instant.
  useEffect(() => {
    const id = window.setTimeout(() => void loadPlayer().catch(() => {}), 2500);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className={`app mode-${mode}`}>
      <TitleBar playing={playing} count={active.length} extra={focusLabel} sync={sync} onOpenSync={() => setSyncOpen(true)} update={update} mode={mode} onMode={setMode} />
      {mode === 'player' && (
        <Suspense fallback={<div className="player-loading" />}>
          <PlayerView player={player} />
        </Suspense>
      )}
      <main className="layout" hidden={mode !== 'mixer'}>
        <MixerPanel
          mixer={mixer}
          onAddSound={() => setCreate({ tab: 'library' })}
          onPickVideo={setPickFor}
          onNotify={setToast}
          routines={routines}
          focusLabel={focusLabel}
          onOpenRoutines={setRoutinesTab}
        />
        <TemplatesPanel
          mixer={mixer}
          onCreate={() => setCreate({ tab: 'library' })}
          onSearchYouTube={(query) => setCreate({ tab: 'youtube', query })}
        />
      </main>

      {/* Hidden YouTube players — one per active sound. */}
      <div className="players" aria-hidden="true">
        {(playersOn ? active : []).map((entry) => {
          const video = mixer.videos[entry.id];
          if (!video) return null;
          return (
            <YouTubeChannel
              key={`${entry.id}:${video.id}`}
              videoId={video.id}
              volume={mixer.effectiveVolume(entry.volume, entry.id)}
              playing={playing}
              onStatus={(status) => mixer.setChannel(entry.id, { status })}
              onError={(code) => {
                console.warn(`YouTube player error ${code} for ${entry.id} (${video.id}); trying next result`);
                mixer.reportPlayerError(entry.id, video.id);
              }}
            />
          );
        })}
      </div>

      <UpdateFailed update={update} onNotify={setToast} />

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      <Suspense fallback={null}>
      {syncOpen && <SyncModal sync={sync} onClose={() => setSyncOpen(false)} onNotify={setToast} />}
      {syncLinkCode && (
        <SyncLinkPrompt code={syncLinkCode} sync={sync} onDone={() => setSyncLinkCode(null)} onNotify={setToast} />
      )}
      {routinesTab && (
        <RoutinesModal mixer={mixer} routines={routines} initialTab={routinesTab} onClose={() => setRoutinesTab(null)} />
      )}
      {create && <CreateModal mixer={mixer} initialTab={create.tab} initialQuery={create.query} onClose={() => setCreate(null)} />}
      {pickFor && <VideoPickerModal mixer={mixer} soundId={pickFor} onClose={() => setPickFor(null)} />}
      </Suspense>
    </div>
  );
}
