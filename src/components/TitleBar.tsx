import { AudioLines, Check, Cloud, CloudAlert, CloudCheck, Copy, Download, Globe, Minus, RefreshCw, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LANGS, useI18n } from '../i18n';
import type { UpdateState } from '../state/useUpdate';
import type { Sync } from '../state/useSync';
import { APP_VERSION, IS_MOBILE_APP } from '../lib/version';
import { syncErrorKey } from './SyncModal';

const isElectron = Boolean((window as any).ambient?.isElectron);
const isTauri = '__TAURI_INTERNALS__' in window && !IS_MOBILE_APP;

// The Tauri window is frameless (one bar, like the Electron app had), so it draws its own
// minimise / maximise / close buttons. Closing goes through the app's close-to-tray logic.
function WindowControls() {
  const [maxed, setMaxed] = useState(false);
  const win = () => import('@tauri-apps/api/window').then((m) => m.getCurrentWindow());
  useEffect(() => {
    let stop: (() => void) | undefined;
    void win().then(async (w) => {
      setMaxed(await w.isMaximized());
      stop = await w.onResized(async () => setMaxed(await w.isMaximized()));
    });
    return () => stop?.();
  }, []);
  return (
    <div className="win-controls">
      <button aria-label="Minimize" onClick={() => void win().then((w) => w.minimize())}>
        <Minus size={15} />
      </button>
      <button aria-label={maxed ? 'Restore' : 'Maximize'} onClick={() => void win().then((w) => w.toggleMaximize())}>
        {maxed ? <Copy size={12} /> : <Square size={12} />}
      </button>
      <button className="close" aria-label="Close" onClick={() => void win().then((w) => w.close())}>
        <X size={16} />
      </button>
    </div>
  );
}

// Language: a globe that opens a short list.
function LangMenu({ lang, setLang, label }: { lang: string; setLang: (l: (typeof LANGS)[number]) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="lang-menu" ref={ref}>
      <button className={`tb-icon ${open ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} title={label} aria-label={label} aria-expanded={open}>
        <Globe size={15} />
        <span className="lang-code">{lang === 'th' ? 'TH' : 'EN'}</span>
      </button>
      {open && (
        <div className="lang-pop" role="menu">
          {LANGS.map((l) => (
            <button
              key={l}
              role="menuitemradio"
              aria-checked={lang === l}
              lang={l}
              onClick={() => {
                setLang(l);
                setOpen(false);
              }}
            >
              <span>{l === 'th' ? 'ไทย' : 'English'}</span>
              {lang === l && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Props {
  playing: boolean;
  count: number;
  extra?: string | null;
  sync: Sync;
  onOpenSync: () => void;
  update: UpdateState;
  mode: 'player' | 'mixer';
  onMode: (m: 'player' | 'mixer') => void;
}

export function TitleBar({ playing, count, extra, sync, onOpenSync, update, mode, onMode }: Props) {
  const { t, lang, setLang } = useI18n();
  const SyncIcon =
    sync.status === 'syncing' ? RefreshCw : sync.status === 'error' ? CloudAlert : sync.status === 'ok' ? CloudCheck : Cloud;
  const errKey = syncErrorKey(sync.error);
  const syncTitle =
    sync.status === 'error' && errKey ? t(errKey) : sync.status === 'syncing' ? t('sync.syncing') : t('sync.title');

  return (
    <div className={`titlebar ${isElectron ? 'is-electron' : ''} ${isTauri ? 'is-tauri' : ''}`} data-tauri-drag-region>
      <div className="brand" title={t('about.title', { v: APP_VERSION })} data-tauri-drag-region>
        <span className="brand-mark">
          <AudioLines size={15} />
        </span>
        <span className="brand-name">Ambient Sound Mixer</span>
      </div>
      <div className="mode-switch" role="group" aria-label="Mode">
        <button className={mode === 'player' ? 'active' : ''} onClick={() => onMode('player')} aria-pressed={mode === 'player'}>
          <span className="long">{lang === 'th' ? 'เครื่องเล่นเพลง' : 'Music player'}</span>
          <span className="short">{lang === 'th' ? 'เพลง' : 'Music'}</span>
        </button>
        <button className={mode === 'mixer' ? 'active' : ''} onClick={() => onMode('mixer')} aria-pressed={mode === 'mixer'}>
          <span className="long">{lang === 'th' ? 'เสียงบรรยากาศ' : 'Ambient mixer'}</span>
          <span className="short">{lang === 'th' ? 'บรรยากาศ' : 'Ambient'}</span>
        </button>
      </div>
      <div className="titlebar-status" data-tauri-drag-region>
        {update.version && (
          <button className="update-btn" onClick={update.install} title={t('update.title', { v: update.version })}>
            <Download size={13} /> <span>{t('update.button')}</span>
          </button>
        )}
        {extra && <span className="titlebar-pill">{extra}</span>}
        {/* The ambient sounds' state: only in that mode (the music has its own player bar). */}
        {mode === 'mixer' && (
          <span className="mixer-status">
            <span className={`dot ${playing && count > 0 ? 'live' : ''}`} />
            <span className="status-text">
              {playing && count > 0 ? t('status.playing', { n: count, s: count > 1 ? 's' : '' }) : t('status.paused')}
            </span>
          </span>
        )}
        <button className={`tb-icon sync-btn ${sync.status}`} onClick={onOpenSync} title={syncTitle} aria-label={t('sync.title')}>
          <SyncIcon size={15} className={sync.status === 'syncing' ? 'spin' : ''} />
        </button>
        <LangMenu lang={lang} setLang={setLang} label={t('lang.switch')} />
        {isTauri && <WindowControls />}
      </div>
    </div>
  );
}
