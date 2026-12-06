import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Download, FolderPlus, GripVertical, HardDrive, MoreHorizontal, PanelLeftClose, Pencil, Pin, Play, Plus, Trash2, X } from 'lucide-react';
import type { Lyrics } from '../../lib/lyrics';
import { useLyricOffset, useLyrics } from './LiveLyrics';
import { lookupTrack, MusicError, parsePlaylistCsv, parseSongList, spotifyImport, youtubePlaylist } from '../../lib/music';
import { registerSlot } from '../../lib/videoHost';
import { addFolder, foldersSupported, useFolders } from '../../lib/folders';
import { usePlayerTime, type Player, type Track } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { ArtistName, Cover, LikedArt, Mosaic, SongRow, useText, type RowDrag } from './common';
import { usePrompts } from './prompts';
import type { View } from './pages';
import { Modal } from '../Modal';

/** Where the YouTube video appears (lib/videoHost lays the player over this box). */
export function VideoSlot({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? registerSlot(ref.current) : undefined), []);
  return <div ref={ref} className={`video-slot ${className}`} />;
}

// ---------- left: Your Library + queue ----------
export function LibraryPanel({
  player, library, view, open, onClose, onImport, pinned = true, peeking = false, leaving = false, onPin,
}: {
  player: Player;
  library: Library;
  view: View;
  open: (v: View) => void;
  onClose: () => void;
  onImport: () => void;
  /** Pinned open (pushes the page aside) or peeking (floats over it while the mouse is there). */
  pinned?: boolean;
  peeking?: boolean;
  /** Sliding out. */
  leaving?: boolean;
  onPin?: () => void;
}) {
  const x = useText();
  const { ask, undoable } = usePrompts();
  const [tab, setTab] = useState<'lists' | 'queue'>('lists');
  const { queue, index } = player;
  const selected = view.kind === 'playlist' ? view.id : '';
  const folders = useFolders();
  return (
    <aside className={`queue-panel ${peeking ? 'peek' : ''} ${leaving ? 'leaving' : ''}`}>
      <header>
        <div>
          <h2>{x.library}</h2>
          <p>
            {tab === 'queue'
              ? `${x.queue} · ${x.songsCount.replace('{n}', String(queue.length))}`
              : `${x.playlists} · ${library.playlists.length + 1}`}
          </p>
        </div>
        <div className="panel-head-actions">
          <button
            className="icon-btn"
            title={x.create}
            aria-label={x.create}
            onClick={() => {
              const name = window.prompt(x.playlistName, `${x.playlist} ${library.playlists.length + 1}`);
              if (name) open({ kind: 'playlist', id: library.create(name).id });
            }}
          >
            <Plus size={18} />
          </button>
          <button className="icon-btn" title={x.importSpotify} aria-label={x.importSpotify} onClick={onImport}>
            <Download size={17} />
          </button>
          {pinned || !onPin ? (
            <button className="icon-btn" onClick={onClose} title={x.hidePanel} aria-label={x.hidePanel}>
              <PanelLeftClose size={17} />
            </button>
          ) : (
            <button className="icon-btn" onClick={onPin} title={x.pinPanel} aria-label={x.pinPanel}>
              <Pin size={16} />
            </button>
          )}
        </div>
      </header>
      <nav className="pills">
        <button className={tab === 'lists' ? 'active' : ''} onClick={() => setTab('lists')}>
          {x.playlists}
        </button>
        <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>
          {x.queue}
        </button>
      </nav>

      {tab === 'lists' && (
        <div className="track-list">
          <LibRow
            active={selected === 'liked'}
            onOpen={() => open({ kind: 'playlist', id: 'liked' })}
            art={<LikedArt className="thumb" />}
            title={x.liked}
            sub={`${x.playlist} · ${x.songsCount.replace('{n}', String(player.likedTracks.length))}`}
            actions={[
              { label: x.play, icon: Play, disabled: !player.likedTracks.length, run: () => player.playList(player.likedTracks) },
              {
                label: x.clearLiked,
                icon: Trash2,
                danger: true,
                disabled: !player.likedTracks.length,
                run: () => {
                  const before = player.likedTracks;
                  ask({
                    title: x.clearLiked,
                    body: x.clearLikedConfirm.replace('{n}', String(before.length)),
                    confirm: x.removeAll,
                    run: () => {
                      player.clearLiked();
                      undoable(x.likedCleared.replace('{n}', String(before.length)), () => player.restoreLiked(before));
                    },
                  });
                },
              },
            ]}
          />
          {foldersSupported() && (
            <LibRow
              active={view.kind === 'folders'}
              onOpen={() => open({ kind: 'folders' })}
              art={
                <div className="thumb folder-art">
                  <HardDrive size={20} />
                </div>
              }
              title={x.folders}
              sub={x.folderSongs.replace('{n}', String(folders.reduce((n, f) => n + f.tracks.length, 0)))}
              actions={[
                { label: x.play, icon: Play, disabled: !folders.some((f) => f.tracks.length), run: () => player.playList(folders.flatMap((f) => f.tracks)) },
                { label: x.folderAdd, icon: FolderPlus, run: () => void addFolder().then((ok) => ok && open({ kind: 'folders' })) },
              ]}
            />
          )}
          {library.playlists.map((p, i) => (
            <LibRow
              key={p.id}
              drag={{ index: i, onMove: library.movePlaylist }}
              active={selected === p.id}
              onOpen={() => open({ kind: 'playlist', id: p.id })}
              art={<Mosaic tracks={p.tracks} cover={p.cover} className="thumb" />}
              title={p.name}
              sub={`${p.source === 'spotify' ? 'Spotify' : x.playlist} · ${x.songsCount.replace('{n}', String(p.tracks.length))}`}
              actions={[
                { label: x.play, icon: Play, disabled: !p.tracks.length, run: () => player.playList(p.tracks) },
                {
                  label: x.rename,
                  icon: Pencil,
                  run: () => {
                    const name = window.prompt(x.playlistName, p.name);
                    if (name) library.rename(p.id, name);
                  },
                },
                {
                  label: x.delete,
                  icon: Trash2,
                  danger: true,
                  run: () =>
                    ask({
                      title: x.deleteTitle,
                      body: x.deleteBody.replace('{n}', p.name).replace('{c}', String(p.tracks.length)),
                      confirm: x.delete,
                      run: () => {
                        const at = library.playlists.findIndex((o) => o.id === p.id);
                        library.remove(p.id);
                        if (selected === p.id) open({ kind: 'home' });
                        undoable(x.deleted.replace('{n}', p.name), () => library.restore(p, at));
                      },
                    }),
                },
              ]}
            />
          ))}
        </div>
      )}

      {tab === 'queue' && (
        <>
          <div className="queue-tools">
            <button className="btn-small" onClick={player.cycleRepeat}>
              {player.repeat === 'one' ? x.repeatOne : player.repeat === 'all' ? x.repeatAll : x.repeatOff}
            </button>
            <span className="grow" />
            <button
              className="btn-small"
              disabled={!queue.length}
              onClick={() => {
                const name = window.prompt(x.playlistName, `${x.playlist} ${library.playlists.length + 1}`);
                if (name) library.create(name, queue.filter((t) => !t.url.startsWith('blob:')));
              }}
            >
              {x.saveQueue}
            </button>
            <button className="btn-small" onClick={player.clear} disabled={!queue.length}>
              <Trash2 size={12} /> {x.clear}
            </button>
          </div>
          <div className="track-list">
            {queue.length === 0 && <p className="hint pad">{x.queueEmpty}</p>}
            {queue.map((t, i) => (
              <SongRow
                key={t.id}
                track={t}
                player={player}
                library={library}
                active={i === index}
                playing={player.playing}
                showSource={false}
                onPlay={() => (player.setIndex(i), player.setPlaying(true))}
                onRemove={() => player.removeFromQueue(i)}
                removeLabel={x.removeFromQueue}
                drag={{ index: i, onMove: player.moveInQueue }}
              />
            ))}
          </div>
        </>
      )}

      {/* Away from the Now Playing view, a YouTube song's video sits here (Spotify's sidebar card). */}
      {player.current?.videoId && view.kind !== 'now' && !peeking && (
        <div className="panel-video">
          <VideoSlot className="panel-video-slot" />
        </div>
      )}
    </aside>
  );
}

// ---------- a row in Your Library, with a ⋯ menu (also on right-click) ----------
interface RowAction {
  label: string;
  icon: typeof Play;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
}
let libDragFrom = -1;
function LibRow({
  active, onOpen, art, title, sub, actions, drag,
}: { active: boolean; onOpen: () => void; art: ReactNode; title: string; sub: string; actions: RowAction[]; drag?: RowDrag }) {
  const x = useText();
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);
  return (
    <div
      ref={ref}
      className={`lib-row ${active ? 'active' : ''} ${menu ? 'menu-open' : ''} ${over ? 'drop' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu(true);
      }}
      {...(drag && {
        draggable: true,
        onDragStart: (e: DragEvent) => {
          libDragFrom = drag.index;
          setMenu(false);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(drag.index));
        },
        onDragOver: (e: DragEvent) => {
          if (libDragFrom < 0) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          if (libDragFrom >= 0) drag.onMove(libDragFrom, drag.index);
          libDragFrom = -1;
        },
        onDragEnd: () => {
          libDragFrom = -1;
          setOver(false);
        },
      })}
    >
      {drag && <GripVertical size={14} className="grip lib-grip" />}
      <button className="lib-item" onClick={onOpen}>
        {art}
        <span className="track-text">
          <b>{title}</b>
          <small>{sub}</small>
        </span>
      </button>
      <button className="icon-btn lib-more" aria-label={x.more} title={x.more} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
        <MoreHorizontal size={16} />
      </button>
      {menu && (
        <div className="menu-pop lib-menu" role="menu">
          {actions.map((a) => (
            <button
              key={a.label}
              role="menuitem"
              className={a.danger ? 'danger' : ''}
              disabled={a.disabled}
              onClick={() => {
                setMenu(false);
                a.run();
              }}
            >
              <a.icon size={14} /> {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- importing a playlist: CSV file, a pasted list, a YouTube playlist, or a Spotify link ----------
type ImportTab = 'csv' | 'text' | 'youtube' | 'spotify';

export function ImportDialog({
  library, onDone, onClose, onLiked,
}: {
  library: Library;
  onDone: (id: string) => void;
  onClose: () => void;
  /** Songs from a "Liked Songs" export go to Liked Songs instead of a new playlist. */
  onLiked: (tracks: Track[]) => void;
}) {
  const x = useText();
  const [tab, setTab] = useState<ImportTab>('csv');
  const [toLiked, setToLiked] = useState(false);
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const listId = () => Date.now().toString(36);

  const finish = (title: string, tracks: Track[], extra: Parameters<Library['create']>[2] = {}) => {
    if (!tracks.length) {
      setError(x.importEmpty);
      return;
    }
    onDone(library.create(title, tracks, extra).id);
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(
        e instanceof MusicError && e.reason === 'spotifyNotConfigured' ? x.spotifyNotSetUp : e instanceof Error ? e.message : String(e),
      );
    } finally {
      setBusy(false);
    }
  };

  const fromFile = (file: File) =>
    run(async () => {
      const songs = parsePlaylistCsv(await file.text());
      const id = listId();
      const name = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const tracks = songs.map((t, i) => lookupTrack(t, i, id, 'Import'));
      // Exportify names a Liked Songs export "liked" / "liked songs".
      if (toLiked || /^liked( songs)?$/i.test(name)) {
        if (!tracks.length) return setError(x.importEmpty);
        return onLiked(tracks);
      }
      finish(name || x.playlist, tracks);
    });

  const submit = () =>
    run(async () => {
      if (tab === 'text') {
        const id = listId();
        finish(name.trim() || `${x.playlist} ${library.playlists.length + 1}`, parseSongList(text).map((t, i) => lookupTrack(t, i, id, 'Import')));
      } else if (tab === 'youtube') {
        const list = await youtubePlaylist(link);
        finish(list.name, list.tracks, { cover: list.cover, owner: list.owner });
      } else if (tab === 'spotify') {
        const list = await spotifyImport(link);
        const id = listId();
        finish(list.name, list.tracks.map((t, i) => lookupTrack(t, i, id)), { cover: list.cover, owner: list.owner, source: 'spotify' });
      }
    });

  const tabs: { k: ImportTab; label: string }[] = [
    { k: 'csv', label: x.importCsv },
    { k: 'text', label: x.importText },
    { k: 'youtube', label: x.importYoutube },
    { k: 'spotify', label: 'Spotify' },
  ];
  return (
    <Modal title={x.importTitle} onClose={onClose}>
      <div className="spotify-form">
        <nav className="music-chips import-tabs">
          {tabs.map((t) => (
            <button key={t.k} className={tab === t.k ? 'active' : ''} onClick={() => (setTab(t.k), setError(null))}>
              {t.label}
            </button>
          ))}
        </nav>

        {tab === 'csv' && (
          <>
            <p className="hint fine">{x.csvHelp}</p>
            <div
              className="drop-zone"
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void fromFile(f);
              }}
            >
              <Download size={20} />
              <span>{busy ? x.importing : x.csvDrop}</span>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={toLiked} onChange={(e) => setToLiked(e.target.checked)} />
              <span>{x.csvToLiked}</span>
            </label>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,.txt"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void fromFile(f);
                e.target.value = '';
              }}
            />
          </>
        )}

        {tab !== 'csv' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {tab === 'text' && (
              <>
                <label>
                  {x.playlistName}
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${x.playlist} ${library.playlists.length + 1}`} />
                </label>
                <label>
                  {x.textLabel}
                  <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'SURIYA MQT - 1 ในล้าน\nBodyslam - ความรักทำให้คนตาบอด\nTaylor Swift - Love Story'} />
                </label>
                <p className="hint fine">{x.textHelp}</p>
              </>
            )}
            {tab === 'youtube' && (
              <>
                <label>
                  {x.ytLabel}
                  <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/playlist?list=…" />
                </label>
                <p className="hint fine">{x.ytHelp}</p>
              </>
            )}
            {tab === 'spotify' && (
              <>
                <label>
                  {x.spotifyLabel}
                  <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://open.spotify.com/playlist/…" />
                </label>
                <p className="hint fine">{x.spotifyHelp}</p>
              </>
            )}
            <div className="modal-actions">
              <button type="button" className="btn-small" onClick={onClose}>
                {x.cancel}
              </button>
              <button type="submit" className="btn-primary" disabled={busy || (tab === 'text' ? !text.trim() : !link.trim())}>
                {busy ? x.importing : x.import}
              </button>
            </div>
          </form>
        )}
        {error && <p className="hint warn">{error}</p>}
      </div>
    </Modal>
  );
}

// ---------- full Now Playing: video/cover, lyrics, up next ----------
export function NowPlayingOverlay({ player, library, onClose }: { player: Player; library: Library; onClose: () => void }) {
  const x = useText();
  const t = player.current;
  // Same lyrics and timing shift as the subtitles (LiveLyrics), so the two always agree.
  const found = useLyrics(t);
  const lyrics: Lyrics | null | 'loading' = found === undefined ? 'loading' : found;
  const shift = useLyricOffset(t);
  const time = usePlayerTime(player);

  // The synced line being sung, kept in view.
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  const synced = lyrics && lyrics !== 'loading' ? lyrics.synced : null;
  let active = -1;
  if (synced) for (let i = 0; i < synced.length && synced[i].at <= time - shift + 0.6; i++) active = i;
  useEffect(() => {
    if (active >= 0) lineRefs.current[active]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const upNext: Track[] = player.queue.slice(player.index + 1, player.index + 11);
  return (
    <div className="np-overlay">
      <button className="icon-btn np-close" onClick={onClose} aria-label={x.close} title={x.close}>
        <X size={20} />
      </button>
      <div className="np-left">
        {t?.videoId ? <VideoSlot className="np-video" /> : <Cover track={t ?? undefined} className="np-cover" />}
        <h2>{t?.title ?? x.nothing}</h2>
        <p>{t && t.source !== 'File' ? <ArtistName artist={t.artist} /> : t?.artist}</p>
        {player.resolving && <p className="hint">{x.finding}</p>}
      </div>
      <div className="np-lyrics">
        <h3>{x.lyrics}</h3>
        {lyrics === 'loading' && <p className="hint">{x.lyricsLoading}</p>}
        {lyrics === null && <p className="hint">{x.noLyrics}</p>}
        {synced &&
          synced.map((l, i) => (
            <p
              key={i}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              className={i === active ? 'on' : i < active ? 'past' : ''}
              onClick={() => player.seek(l.at)}
            >
              {l.text || '♪'}
            </p>
          ))}
        {lyrics && lyrics !== 'loading' && !synced && lyrics.plain && <pre>{lyrics.plain}</pre>}
        {lyrics && lyrics !== 'loading' && <small className="hint fine">{x.lyricsSource}</small>}
      </div>
      <div className="np-next">
        <h3>{x.nextUp}</h3>
        {upNext.map((s, i) => (
          <SongRow
            key={s.id}
            track={s}
            player={player}
            library={library}
            showSource={false}
            onPlay={() => (player.setIndex(player.index + 1 + i), player.setPlaying(true))}
          />
        ))}
      </div>
    </div>
  );
}
