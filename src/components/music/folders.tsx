// "Music on this computer" (Windows app): the folders you picked and every song in them.
import { useMemo, useState } from 'react';
import { Clock, FolderPlus, HardDrive, RefreshCw, Shuffle, X } from 'lucide-react';
import { addFolder, removeFolder, rescan, setUnknownArtist, useFolders } from '../../lib/folders';
import type { Player } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { PlayGlyph, SongRow, useText } from './common';

export function FoldersPage({ player, library }: { player: Player; library: Library }) {
  const x = useText();
  setUnknownArtist(x.localFile);
  const folders = useFolders();
  const [only, setOnly] = useState<string | null>(null);
  const [error, setError] = useState('');
  const shown = only ? folders.filter((f) => f.path === only) : folders;
  const tracks = useMemo(() => shown.flatMap((f) => f.tracks), [shown]);
  const playingHere = player.playing && tracks.some((t) => t.id === player.current?.id);
  const add = async () => {
    setError('');
    try {
      await addFolder();
    } catch (e) {
      setError(x.folderFailed.replace('{e}', String((e as Error)?.message ?? e)));
    }
  };

  return (
    <div className="page page-playlist page-folders">
      <header className="pl-head">
        <div className="pl-art folder-art">
          <HardDrive size={56} />
        </div>
        <div className="pl-meta">
          <small>{x.localFile}</small>
          <h1>{x.folders}</h1>
          <p>{x.folderSongs.replace('{n}', String(tracks.length))}</p>
        </div>
      </header>
      <div className="pl-actions">
        <button
          className="big-play"
          disabled={!tracks.length}
          aria-label={playingHere ? x.pause : x.play}
          onClick={() => (playingHere ? player.setPlaying(false) : player.playList(tracks))}
        >
          {playingHere ? <span className="pause-glyph" /> : <PlayGlyph size={24} />}
        </button>
        <button className="icon-btn" disabled={!tracks.length} title={x.shuffle} aria-label={x.shuffle} onClick={() => player.playList(tracks, true)}>
          <Shuffle size={22} />
        </button>
        <button className="pill-btn" onClick={() => void add()}>
          <FolderPlus size={16} /> {x.folderAdd}
        </button>
      </div>
      <p className="hint fine folder-note">{x.folderNote}</p>
      {error && <p className="hint health-error">{error}</p>}
      {folders.length > 0 && (
        <div className="music-chips folder-chips">
          {folders.length > 1 && (
            <button className={only === null ? 'active' : ''} onClick={() => setOnly(null)}>
              {x.folderAll}
            </button>
          )}
          {folders.map((f) => (
            <span key={f.path} className={`folder-chip${only === f.path ? ' active' : ''}`} title={f.path}>
              <button onClick={() => setOnly(only === f.path ? null : f.path)}>
                {f.name} · {f.scanning ? x.folderScanning : f.error ? '!' : f.tracks.length}
              </button>
              <button aria-label={x.folderRescan} title={x.folderRescan} disabled={f.scanning} onClick={() => void rescan(f.path)}>
                <RefreshCw size={12} />
              </button>
              <button
                aria-label={x.folderRemove}
                title={x.folderRemove}
                onClick={() => {
                  if (only === f.path) setOnly(null);
                  removeFolder(f.path);
                }}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {shown.map((f) => f.error && <p key={f.path} className="hint health-error">{x.folderFailed.replace('{e}', f.error)}</p>)}
      {shown.some((f) => !f.scanning && !f.error && !f.tracks.length) && <p className="hint">{x.folderEmpty}</p>}
      {tracks.length > 0 && (
        <div className="song-table">
          <div className="song-head">
            <span>#</span>
            <span>{x.title}</span>
            <span />
            <span>
              <Clock size={14} />
            </span>
            <span />
          </div>
          {tracks.map((t, i) => (
            <SongRow
              key={t.id}
              n={i + 1}
              track={t}
              player={player}
              library={library}
              active={player.current?.id === t.id}
              playing={player.playing}
              onPlay={() => player.playTrack(t, tracks)}
              showSource={false}
            />
          ))}
        </div>
      )}
    </div>
  );
}
