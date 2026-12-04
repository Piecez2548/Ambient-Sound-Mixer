// When the app runs inside the Tauri shell, expose the same `window.ambient` API
// the Electron preload used to provide, so the rest of the UI doesn't care which shell it's in.
// Dynamic imports keep @tauri-apps/api out of the plain web bundle's startup path.
export async function installTauriBridge(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in window)) return;
  const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);

  const on = <T,>(event: string, cb: (payload: T) => void) => {
    const un = listen<T>(event, (e) => cb(e.payload));
    return () => void un.then((f) => f());
  };

  (window as any).ambient = {
    isElectron: false,
    isTauri: true,
    platform: 'win32',
    onTogglePlay: (cb: () => void) => on<null>('toggle-play', () => cb()),
    setPlaying: (playing: boolean) => void invoke('set_playing', { playing: Boolean(playing) }),
    onUpdateReady: (cb: (v: string) => void) => on<string>('update-ready', cb),
    getUpdate: () => invoke<string | null>('get_update'),
    installUpdate: () => void invoke('install_update'),
    setLanguage: (lang: string) => void invoke('set_language', { lang: String(lang) }),
  };

  // Links that would open a new window ("Watch on YouTube") go to the system browser.
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest?.('a[target="_blank"]') as HTMLAnchorElement | null;
    if (!a || !/^https?:/.test(a.href)) return;
    e.preventDefault();
    void invoke('plugin:opener|open_url', { url: a.href });
  });
}
