// When the app runs inside the Tauri shell, expose the same `window.ambient` API
// the Electron preload used to provide, so the rest of the UI doesn't care which shell it's in.
// Dynamic imports keep @tauri-apps/api out of the plain web bundle's startup path.
import { IS_MOBILE_APP } from './version';
export async function installTauriBridge(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) return;
  const { invoke, convertFileSrc } = await import('@tauri-apps/api/core');

  // Links that would open a new window ("Watch on YouTube") go to the system browser.
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
    if (!a || !/^https?:/.test(a.href)) return;
    e.preventDefault();
    void invoke('plugin:opener|open_url', { url: a.href });
  });

  // The Android app has none of the desktop commands: it works like the web app.
  if (IS_MOBILE_APP) return;
  const { listen } = await import('@tauri-apps/api/event');

  // First run after moving from the Electron app: bring over its saved sounds, volumes and
  // presets before the UI reads localStorage. Keys already set here are left alone.
  try {
    const old = await invoke<Record<string, string> | null>('take_electron_storage');
    if (old) {
      for (const [k, v] of Object.entries(old)) {
        if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
      }
      // They were using the mixer (the Electron app had no player): open there, not in the player.
      if (!('asm:mode' in old) && localStorage.getItem('asm:mode') === null) localStorage.setItem('asm:mode', 'mixer');
      await invoke('finish_electron_migration');
    }
  } catch {
    /* nothing to bring over */
  }

  const on = <T,>(event: string, cb: (payload: T) => void) => {
    const un = listen<T>(event, (e) => cb(e.payload));
    return () => void un.then((f) => f());
  };

  (window as any).ambient = {
    isElectron: false,
    isTauri: true,
    platform: 'win32',
    onTogglePlay: (cb: () => void) => on<null>('toggle-play', () => cb()),
    /** Ctrl+Alt+→ / Ctrl+Alt+← pressed anywhere in Windows. */
    onMediaNext: (cb: () => void) => on<null>('media-next', () => cb()),
    onMediaPrev: (cb: () => void) => on<null>('media-prev', () => cb()),
    setPlaying: (playing: boolean) => void invoke('set_playing', { playing: Boolean(playing) }),
    onUpdateReady: (cb: (v: string) => void) => on<string>('update-ready', cb),
    getUpdate: () => invoke<string | null>('get_update'),
    installUpdate: () => void invoke('install_update'),
    /** The version the last update should have brought, when the app is still older. */
    getUpdateFailed: () => invoke<string | null>('get_update_failed'),
    onUpdateFailed: (cb: (v: string) => void) => on<string>('update-failed', cb),
    dismissUpdateFailed: () => void invoke('dismiss_update_failed'),
    retryUpdate: () => invoke<'installing' | 'latest' | 'error'>('retry_update'),
    setLanguage: (lang: string) => void invoke('set_language', { lang: String(lang) }),
    /** Windows master volume, 0–1, so the player's slider is the same as Windows'. */
    getSystemVolume: () => invoke<{ volume: number; muted: boolean } | null>('get_system_volume'),
    setSystemVolume: (volume: number) => void invoke('set_system_volume', { volume }),
    onSystemVolume: (cb: (v: { volume: number; muted: boolean }) => void) => on('system-volume', cb),
    /** Mini player: a small always-on-top window, or back to the normal one. */
    setMini: (on: boolean) => invoke('set_mini', { on }),
    /** Music on this computer: pick a folder, list its songs, and the URL the player reads one from. */
    pickMusicFolder: () => invoke<string | null>('pick_music_folder'),
    scanMusicFolder: (path: string) => invoke('scan_music_folder', { path }),
    fileUrl: (path: string) => convertFileSrc(path),
  };

  // Music folders become readable again only after a scan, so rescan them now (not when the page opens).
  void import('./folders').then((f) => f.start());
}
