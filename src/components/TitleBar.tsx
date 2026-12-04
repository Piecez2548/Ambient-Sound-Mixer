import { AudioLines, Cloud, CloudAlert, CloudCheck, Copy, Download, Minus, RefreshCw, Square, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LANGS, useI18n } from '../i18n';
import type { UpdateState } from '../state/useUpdate';
import type { Sync } from '../state/useSync';
import { APP_VERSION } from '../lib/version';
import { syncErrorKey } from './SyncModal';

const isElectron = Boolean((window as any).ambient?.isElectron);
const isTauri = '__TAURI_INTERNALS__' in window;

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
        <span className={`dot ${playing && count > 0 ? 'live' : ''}`} />
        <span className="status-text">
          {playing && count > 0 ? t('status.playing', { n: count, s: count > 1 ? 's' : '' }) : t('status.paused')}
        </span>
        <button className={`sync-btn ${sync.status}`} onClick={onOpenSync} title={syncTitle} aria-label={t('sync.title')}>
          <SyncIcon size={14} className={sync.status === 'syncing' ? 'spin' : ''} />
          <span>{t('sync.button')}</span>
        </button>
        <div className="lang-switch" role="group" aria-label={t('lang.switch')}>
          {LANGS.map((l) => (
            <button key={l} className={lang === l ? 'active' : ''} onClick={() => setLang(l)} aria-pressed={lang === l} lang={l}>
              {l === 'th' ? 'ไทย' : 'EN'}
            </button>
          ))}
        </div>
        {isTauri && <WindowControls />}
      </div>
    </div>
  );
}
