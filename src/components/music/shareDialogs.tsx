// The two playlist-sharing dialogs: sending a link (with a QR code to open it on a phone) and
// receiving one (what's in it, before it's added to Your Library).
import { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { findSamePlaylist, type SharedPlaylist } from '../../lib/sharePlaylist';
import type { Track } from '../../state/usePlayer';
import { Modal } from '../Modal';
import { Mosaic, fmt, useText } from './common';

/** QR codes stop scanning reliably well before their limit: longer links skip the code. */
const QR_MAX = 1800;
const PREVIEW = 6;

export function ShareLinkDialog({ title, url, note, heading, onClose }: { title: string; url: string; note: string; heading?: string; onClose: () => void }) {
  const x = useText();
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  useEffect(() => {
    void copy();
    if (url.length > QR_MAX) return;
    let live = true;
    // Loaded only when needed: the QR library isn't part of the first download.
    void import('qrcode')
      .then((QRCode) => QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0a0b10', light: '#ffffff' } }))
      .then((svg) => live && setQr(svg))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return (
    <Modal title={heading ?? x.shareTitle} subtitle={title} onClose={onClose}>
      <div className="share-dialog">
        {url.length <= QR_MAX ? (
          <div className="share-qr-wrap">
            <div className="sync-qr share-qr" dangerouslySetInnerHTML={qr ? { __html: qr } : undefined} />
            <p className="hint">{x.shareQrHint}</p>
          </div>
        ) : (
          <p className="hint">{x.shareTooLongQr}</p>
        )}
        <div className="share-link-row">
          <input className="share-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={x.shareTitle} />
          <button type="button" className={`btn-outline${copied ? ' done' : ''}`} onClick={() => void copy()}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? x.copied : x.copyLink}
          </button>
        </div>
        <p className="hint" role="status">
          {copied ? x.linkCopied : ''}
          {note && ` · ${note}`}
        </p>
      </div>
    </Modal>
  );
}

interface LibraryPlaylist {
  id: string;
  name: string;
  tracks: Track[];
}

export function SharedPlaylistDialog({
  shared,
  playlists,
  onAdd,
  onOpen,
  onMerge,
  onClose,
}: {
  shared: SharedPlaylist;
  playlists: LibraryPlaylist[];
  onAdd: () => void;
  onOpen: (id: string) => void;
  onMerge: (id: string) => void;
  onClose: () => void;
}) {
  const x = useText();
  const { name, tracks } = shared;
  const same = useMemo(() => findSamePlaylist(playlists, tracks), [playlists, tracks]);
  const [target, setTarget] = useState('');
  const into = playlists.find((p) => p.id === target);
  const fresh = into ? tracks.filter((t) => !into.tracks.some((o) => o.id === t.id)).length : 0;
  const total = tracks.reduce((s, t) => s + (t.duration ?? 0), 0);
  const more = tracks.length - PREVIEW;
  return (
    <Modal title={x.sharedTitle} onClose={onClose}>
      <div className="import-dialog">
        <div className="import-head">
          <Mosaic tracks={tracks} className="import-art" />
          <div>
            <h3>{name}</h3>
            <p className="hint">
              {x.songsCount.replace('{n}', String(tracks.length))}
              {total > 0 && ` · ${fmt(total)}`}
            </p>
          </div>
        </div>
        <ol className="import-list">
          {tracks.slice(0, PREVIEW).map((t) => (
            <li key={t.id}>
              <b>{t.title}</b>
              <span>{t.artist}</span>
            </li>
          ))}
        </ol>
        {more > 0 && <p className="hint">{x.andMore.replace('{n}', String(more))}</p>}
        {same && <p className="import-same">{x.importSame.replace('{name}', same.name)}</p>}
        {playlists.length > 0 && (
          <div className="import-merge">
            <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label={x.mergeInto}>
              <option value="">{x.mergeInto}</option>
              {playlists.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {into && (
              <button type="button" className="btn-outline" disabled={fresh === 0} onClick={() => onMerge(into.id)}>
                {fresh > 0 ? x.mergeAdd.replace('{n}', String(fresh)) : x.mergeNone}
              </button>
            )}
          </div>
        )}
        <div className="import-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            {x.notNow}
          </button>
          {same ? (
            <>
              <button type="button" className="btn-outline" onClick={onAdd}>
                {x.importCopy}
              </button>
              <button type="button" className="btn-primary" onClick={() => onOpen(same.id)} autoFocus>
                {x.openExisting}
              </button>
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={onAdd} autoFocus>
              {x.importAdd}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
