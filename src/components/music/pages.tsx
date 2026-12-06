import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Download, FolderOpen, Heart, ListX, Music, Pencil, ScanSearch, Search, Share2, Shuffle, Trash2, X } from 'lucide-react';
import { audiusSearch, audiusTrending } from '../../lib/audius';
import { artistTracks, MusicError, youtubeChart, youtubeSearch } from '../../lib/music';
import { duplicateCount, withoutDuplicates } from '../../lib/duplicates';
import { buildPlaylistUrl, shareableCount } from '../../lib/sharePlaylist';
import { readStats, topArtists, topSongs } from '../../lib/stats';
import { usePersistentState } from '../../lib/storage';
import type { Player, Track } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { ArtistName, Card, Cover, LikedArt, Mosaic, PlayGlyph, SongRow, useText } from './common';
import { usePrompts } from './prompts';
import { ShareLinkDialog } from './shareDialogs';
import { applyFixes, HealthDialog } from './healthDialog';
import { MadeForYou } from './madeForYou';

export type View =
  | { kind: 'now' }
  | { kind: 'home' }
  | { kind: 'search' }
  | { kind: 'playlist'; id: string } // 'liked' = Liked Songs
  | { kind: 'list'; title: string; note?: string; tracks: Track[] }
  | { kind: 'artist'; name: string }
  | { kind: 'recap' }
  | { kind: 'folders' };

interface PageProps {
  player: Player;
  library: Library;
  open: (v: View) => void;
}

// ---------- Home ----------
let chartCache: Track[] | null = null;
let audiusCache: Track[] | null = null;

export function HomePage({ player, library, open, onBlend }: PageProps & { onBlend: () => void }) {
  const x = useText();
  const [chart, setChart] = useState<Track[] | null>(chartCache);
  const [trending, setTrending] = useState<Track[] | null>(audiusCache);
  useEffect(() => {
    if (!chartCache) youtubeChart('TH').then((t) => setChart((chartCache = t))).catch(() => setChart([]));
    if (!audiusCache) audiusTrending().then((t) => setTrending((audiusCache = t))).catch(() => setTrending([]));
  }, []);
  const hour = new Date().getHours();
  const greeting = x.greeting[hour < 12 ? 0 : hour < 18 ? 1 : 2];
  const quick = [
    { id: 'liked', name: x.liked, art: <LikedArt className="qa" />, tracks: player.likedTracks },
    ...library.playlists.slice(0, 7).map((p) => ({ id: p.id, name: p.name, art: <Mosaic tracks={p.tracks} cover={p.cover} className="qa" />, tracks: p.tracks })),
  ];

  const row = (title: string, tracks: Track[] | null, note?: string) =>
    tracks && tracks.length > 0 ? (
      <section className="home-row">
        <header>
          <h3>{title}</h3>
          <button className="link-btn" onClick={() => open({ kind: 'list', title, note, tracks })}>
            {x.all}
          </button>
        </header>
        <div className="card-row">
          {tracks.slice(0, 12).map((t) => (
            <Card
              key={t.id}
              title={t.title}
              sub={t.artist}
              art={<Cover track={t} className="card-cover" />}
              onOpen={() => player.playTrack(t, tracks)}
              onPlay={() => player.playTrack(t, tracks)}
            />
          ))}
        </div>
      </section>
    ) : null;

  return (
    <div className="page page-home">
      <h1>{greeting}</h1>
      <div className="quick-grid">
        {quick.map((q) => (
          <div key={q.id} className="quick" role="button" tabIndex={0} onClick={() => open({ kind: 'playlist', id: q.id })}>
            {q.art}
            <b>{q.name}</b>
            {q.tracks.length > 0 && (
              <button className="card-play small" aria-label={x.play} onClick={(e) => (e.stopPropagation(), player.playList(q.tracks))}>
                <PlayGlyph size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
      {row(x.recent, player.history)}
      <MadeForYou player={player} library={library} open={open} onBlend={onBlend} />
      <MonthStats player={player} open={open} />
      {row(x.chart, chart, x.chartNote)}
      {chart === null && <p className="hint">{x.loadingStart}</p>}
      {row(x.audiusTrending, trending)}
      {library.playlists.length > 0 && (
        <section className="home-row">
          <header>
            <h3>{x.yourPlaylists}</h3>
          </header>
          <div className="card-row">
            {library.playlists.map((p) => (
              <Card
                key={p.id}
                title={p.name}
                sub={p.source === 'spotify' ? `${x.fromSpotify}` : x.songsCount.replace('{n}', String(p.tracks.length))}
                art={<Mosaic tracks={p.tracks} cover={p.cover} className="card-cover" />}
                onOpen={() => open({ kind: 'playlist', id: p.id })}
                onPlay={p.tracks.length ? () => player.playList(p.tracks) : undefined}
              />
            ))}
          </div>
        </section>
      )}
      <p className="hint fine">{x.ytNote}</p>
    </div>
  );
}

// ---------- Your month in music (lib/stats) ----------
function MonthStats({ player, open }: { player: Player; open: (v: View) => void }) {
  const x = useText();
  const s = readStats();
  const songs = topSongs(s, 6);
  const artists = topArtists(s, 6);
  const h = Math.floor(s.seconds / 3600);
  const m = Math.floor((s.seconds % 3600) / 60);
  return (
    <section className="home-row month-stats">
      <header>
        <h3>{x.stats}</h3>
        {s.plays > 0 && (
          <span className="ms-totals">
            {x.statsPlays.replace('{n}', String(s.plays))} · {x.statsTime.replace('{h}', String(h)).replace('{m}', String(m))}
          </span>
        )}
        <button className="link-btn" onClick={() => open({ kind: 'recap' })}>
          {x.recapOpen}
        </button>
      </header>
      {s.plays === 0 ? (
        <p className="hint">{x.statsEmpty}</p>
      ) : (
        <div className="ms-grid">
          <div>
            <h4>{x.statsTopSongs}</h4>
            <ol className="ms-songs">
              {songs.map((song, i) => (
                <li key={`${song.title}|${song.artist}`}>
                  <button onClick={() => player.playTrack(song.track)}>
                    <span className="ms-rank">{i + 1}</span>
                    <Cover track={song.track} className="thumb" />
                    <span className="track-text">
                      <b>{song.title}</b>
                      <small>{song.artist}</small>
                    </span>
                    <span className="ms-count">{x.statsTimes.replace('{n}', String(song.count))}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h4>{x.statsTopArtists}</h4>
            <div className="ms-artists">
              {artists.map((a) => (
                <button key={a.name} onClick={() => open({ kind: 'artist', name: a.name })}>
                  <b>{a.name}</b>
                  <small>{x.statsTimes.replace('{n}', String(a.count))}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- Search ----------
type Source = 'all' | 'youtube' | 'audius';
const lastSearch: { q: string; yt: Track[]; au: Track[] } = { q: '', yt: [], au: [] };

/** Searches you ran lately, newest first. Running one again uses this browser's cache: no YouTube quota. */
const MAX_RECENT = 12;

export function SearchPage({ player, library, onImport, onFiles }: PageProps & { onImport: () => void; onFiles: () => void }) {
  const x = useText();
  const [q, setQ] = useState(lastSearch.q);
  const [shown, setShown] = useState(lastSearch.q);
  const [src, setSrc] = useState<Source>('all');
  const [yt, setYt] = useState<Track[]>(lastSearch.yt);
  const [au, setAu] = useState<Track[]>(lastSearch.au);
  const [busy, setBusy] = useState(0);
  const [ytErr, setYtErr] = useState<string | null>(null);
  const [auErr, setAuErr] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const [recent, setRecent] = usePersistentState<string[]>('asm:music:recentSearches', []);

  const run = (query: string) => {
    const s = query.trim();
    if (!s) return;
    setRecent((r) => [s, ...r.filter((v) => v.toLowerCase() !== s.toLowerCase())].slice(0, MAX_RECENT));
    setShown(s);
    setYtErr(null);
    setAuErr(false);
    setBusy(2);
    lastSearch.q = s;
    youtubeSearch(s)
      .then((r) => setYt((lastSearch.yt = r)))
      .catch((e: unknown) => {
        setYt((lastSearch.yt = []));
        setYtErr(e instanceof MusicError ? e.message : String(e));
      })
      .finally(() => setBusy((b) => b - 1));
    audiusSearch(s)
      .then((r) => setAu((lastSearch.au = r)))
      .catch(() => {
        setAu((lastSearch.au = []));
        setAuErr(true);
      })
      .finally(() => setBusy((b) => b - 1));
  };

  const songs = useMemo(() => {
    if (src === 'youtube') return yt;
    if (src === 'audius') return au;
    // Interleave so both sources show up near the top, YouTube first.
    const out: Track[] = [];
    for (let i = 0; i < Math.max(yt.length, au.length); i++) {
      if (yt[i]) out.push(yt[i]);
      if (au[i] && i < 8) out.push(au[i]);
    }
    return out;
  }, [src, yt, au]);
  const top = songs[0];

  return (
    <div className="page page-search">
      <form
        className="search-box"
        onSubmit={(e) => {
          e.preventDefault();
          run(q);
        }}
      >
        <Search size={18} />
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={x.searchPlaceholder} />
      </form>
      <div className="music-chips">
        {(['all', 'youtube', 'audius'] as Source[]).map((s) => (
          <button key={s} className={src === s ? 'active' : ''} onClick={() => setSrc(s)}>
            {x[s]}
          </button>
        ))}
        <span className="grow" />
        <button onClick={onImport}>
          <Download size={13} /> {x.importSpotify}
        </button>
        <button onClick={onFiles}>
          <FolderOpen size={13} /> {x.addFiles}
        </button>
      </div>

      {recent.length > 0 && (!shown || !q.trim()) && (
        <div className="search-recent">
          <div className="search-recent-head">
            <h3>{x.recentSearches}</h3>
            <button className="link" onClick={() => setRecent([])}>
              {x.clearRecent}
            </button>
          </div>
          <div className="search-recent-list">
            {recent.map((r) => (
              <span key={r} className="recent-chip">
                <button
                  onClick={() => {
                    setQ(r);
                    run(r);
                  }}
                >
                  <Clock size={13} /> {r}
                </button>
                <button
                  className="recent-x"
                  aria-label={x.remove}
                  onClick={() => setRecent((cur) => cur.filter((v) => v !== r))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      {!shown && (
        <div className="search-empty">
          <p>{x.searchHint}</p>
          <p className="hint fine">{x.searchQuota}</p>
        </div>
      )}
      {busy > 0 && <p className="hint">{x.searching}</p>}
      {ytErr && (src !== 'audius') && <p className="hint warn">{x.ytError.replace('{e}', ytErr)}</p>}
      {auErr && (src !== 'youtube') && <p className="hint warn">{x.audiusError}</p>}
      {shown && busy === 0 && songs.length === 0 && <p className="hint">{x.noResults.replace('{q}', shown)}</p>}

      {top && (
        <div className="search-top">
          <section>
            <h3>{x.topResult}</h3>
            <div className="top-card" role="button" tabIndex={0} onClick={() => player.playTrack(top, songs)}>
              <Cover track={top} className="top-cover" />
              <b>{top.title}</b>
              <small>
                <ArtistName artist={top.artist} /> <span className={`src src-${top.source.toLowerCase()}`}>{top.source}</span>
              </small>
              <button className="card-play" aria-label={x.play} onClick={(e) => (e.stopPropagation(), player.playTrack(top, songs))}>
                <PlayGlyph />
              </button>
            </div>
          </section>
          <section className="top-songs">
            <h3>{x.songs}</h3>
            {songs.slice(1, 5).map((t) => (
              <SongRow key={t.id} track={t} player={player} library={library} active={player.current?.id === t.id} playing={player.playing} onPlay={() => player.playTrack(t, songs)} />
            ))}
          </section>
        </div>
      )}
      {songs.length > 5 && (
        <section>
          <h3>{x.songs}</h3>
          {songs.slice(5).map((t) => (
            <SongRow key={t.id} track={t} player={player} library={library} active={player.current?.id === t.id} playing={player.playing} onPlay={() => player.playTrack(t, songs)} />
          ))}
        </section>
      )}
    </div>
  );
}

// ---------- Artist ----------
const artistCache = new Map<string, Track[]>();

/** An artist's songs (from a YouTube search for the name), shown like a playlist. */
export function ArtistPage({ player, library, open, name }: PageProps & { name: string }) {
  const x = useText();
  const [tracks, setTracks] = useState<Track[] | null>(artistCache.get(name) ?? null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setErr(null);
    setTracks(artistCache.get(name) ?? null);
    if (!artistCache.has(name)) {
      artistTracks(name)
        .then((t) => {
          artistCache.set(name, t);
          if (live) setTracks(t);
        })
        .catch((e: unknown) => {
          if (live) {
            setTracks([]);
            setErr(e instanceof MusicError ? e.message : String(e));
          }
        });
    }
    return () => {
      live = false;
    };
  }, [name]);
  if (!tracks) return <p className="hint page">{x.artistLoading}</p>;
  if (!tracks.length) return <p className="hint page">{err ? x.ytError.replace('{e}', err) : x.artistNone}</p>;
  return <PlaylistPage player={player} library={library} open={open} view={{ kind: 'list', title: name, note: x.artist, tracks }} />;
}

// ---------- Playlist / Liked Songs / a list from Home ----------
export function PlaylistPage({ player, library, view, open }: PageProps & { view: Extract<View, { kind: 'playlist' | 'list' }> }) {
  const x = useText();
  const { ask, undoable } = usePrompts();
  const isLiked = view.kind === 'playlist' && view.id === 'liked';
  const pl = view.kind === 'playlist' && !isLiked ? library.playlists.find((p) => p.id === view.id) : undefined;
  if (view.kind === 'playlist' && !isLiked && !pl) {
    // Deleted meanwhile.
    queueMicrotask(() => open({ kind: 'home' }));
    return null;
  }
  const tracks = isLiked ? player.likedTracks : pl ? pl.tracks : view.kind === 'list' ? view.tracks : [];
  const title = isLiked ? x.liked : pl ? pl.name : view.kind === 'list' ? view.title : '';
  const dupes = pl ? duplicateCount(pl.tracks) : 0;
  const kindLabel = pl?.source === 'spotify' ? x.fromSpotify : x.playlist;
  const total = tracks.reduce((s, t) => s + (t.duration ?? 0), 0);
  const playingHere = player.playing && tracks.some((t) => t.id === player.current?.id);
  // Share: a link that carries the songs (see sharePlaylist.ts).
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(null), 3500);
    return () => window.clearTimeout(id);
  }, [copied]);
  const canShare = shareableCount(tracks) > 0;
  const share = async () => {
    const url = await buildPlaylistUrl(title, tracks);
    const skipped = tracks.length - shareableCount(tracks);
    const note = skipped > 0 ? x.shareSkipped.replace('{n}', String(skipped)) : '';
    // Phones and tablets: the system share sheet (LINE, Messenger…). Computers copy the link.
    if (matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, url });
        if (note) setCopied(note);
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return; // closed the share sheet
      }
    }
    setSharing({ url, note }); // computers: the link (copied) and a QR code to open it on a phone
  };
  const [sharing, setSharing] = useState<{ url: string; note: string } | null>(null);
  // Check for songs whose video can't be played any more (your own lists only).
  const [checking, setChecking] = useState(false);
  const canCheck = (isLiked || Boolean(pl)) && tracks.some((t) => t.videoId);

  return (
    <div className="page page-playlist">
      <header className="pl-head">
        {isLiked ? <LikedArt className="pl-art" /> : <Mosaic tracks={tracks} cover={pl?.cover} className="pl-art" />}
        <div className="pl-meta">
          <small>{view.kind === 'list' ? view.note ?? x.playlist : kindLabel}</small>
          <h1
            title={pl ? x.rename : undefined}
            onClick={() => {
              if (!pl) return;
              const name = window.prompt(x.playlistName, pl.name);
              if (name) library.rename(pl.id, name);
            }}
            className={pl ? 'editable' : ''}
          >
            {title}
          </h1>
          <p>
            {pl?.owner ? `${pl.owner} · ` : ''}
            {x.songsCount.replace('{n}', String(tracks.length))}
            {total > 0 && ` · ${Math.floor(total / 3600) ? `${Math.floor(total / 3600)} h ` : ''}${Math.floor((total % 3600) / 60)} min`}
          </p>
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
        {canShare && (
          <button className={`icon-btn${copied || sharing ? ' done' : ''}`} title={x.sharePlaylist} aria-label={x.sharePlaylist} onClick={() => void share()}>
            {copied ? <Check size={20} /> : <Share2 size={20} />}
          </button>
        )}
        {pl && (
          <>
            <button
              className="icon-btn"
              title={x.rename}
              aria-label={x.rename}
              onClick={() => {
                const name = window.prompt(x.playlistName, pl.name);
                if (name) library.rename(pl.id, name);
              }}
            >
              <Pencil size={18} />
            </button>
            <button
              className="icon-btn"
              title={x.delete}
              aria-label={x.delete}
              onClick={() =>
                ask({
                  title: x.deleteTitle,
                  body: x.deleteBody.replace('{n}', pl.name).replace('{c}', String(pl.tracks.length)),
                  confirm: x.delete,
                  run: () => {
                    const at = library.playlists.findIndex((p) => p.id === pl.id);
                    library.remove(pl.id);
                    open({ kind: 'home' });
                    undoable(x.deleted.replace('{n}', pl.name), () => library.restore(pl, at));
                  },
                })
              }
            >
              <Trash2 size={18} />
            </button>
            {dupes > 0 && (
              <button
                className="icon-btn"
                title={`${x.dedupe} (${dupes})`}
                aria-label={`${x.dedupe} (${dupes})`}
                onClick={() => {
                  const before = pl.tracks;
                  library.setTracks(pl.id, withoutDuplicates(before));
                  undoable(x.deduped.replace('{n}', String(dupes)), () => library.setTracks(pl.id, before));
                }}
              >
                <ListX size={19} />
              </button>
            )}
          </>
        )}
        {canCheck && (
          <button className="icon-btn" title={x.healthCheck} aria-label={x.healthCheck} onClick={() => setChecking(true)}>
            <ScanSearch size={19} />
          </button>
        )}
        {sharing && <ShareLinkDialog title={title} url={sharing.url} note={sharing.note} onClose={() => setSharing(null)} />}
        {checking && (
          <HealthDialog
            title={title}
            tracks={tracks}
            onClose={() => setChecking(false)}
            onApply={(fixes, dropMissing) => {
              setChecking(false);
              const before = isLiked ? player.likedTracks : pl!.tracks;
              const after = applyFixes(before, fixes, dropMissing);
              const n = before.filter((t) => fixes.has(t.id) && (fixes.get(t.id) || dropMissing)).length;
              if (isLiked) player.restoreLiked(after);
              else library.setTracks(pl!.id, after);
              // The same songs in your other playlists get the new video too.
              for (const f of fixes.values()) if (f) library.updateTrack(f);
              undoable(x.healthFixed.replace('{n}', String(n)), () => (isLiked ? player.restoreLiked(before) : library.setTracks(pl!.id, before)));
            }}
          />
        )}
        {copied && (
          <span className="pl-copied" role="status">
            {copied}
          </span>
        )}
      </div>
      {tracks.length === 0 && view.kind === 'playlist' ? (
        <div className="pl-empty">
          {isLiked ? <Heart size={40} /> : <Music size={40} />}
          <h2>{isLiked ? x.likedEmptyTitle : x.listEmptyTitle}</h2>
          <p>{isLiked ? x.likedEmpty : x.listEmpty}</p>
          <div className="pl-empty-actions">
            <button className="pill-btn primary" onClick={() => open({ kind: 'search' })}>
              <Search size={16} /> {x.findSongs}
            </button>
            <button className="pill-btn" onClick={() => open({ kind: 'home' })}>
              {x.browseHome}
            </button>
          </div>
        </div>
      ) : (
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
            onRemove={pl ? () => library.removeTrack(pl.id, t.id) : isLiked ? () => player.toggleLike(t) : undefined}
            removeLabel={pl ? x.removeFromPlaylist : x.unlike}
            drag={pl ? { index: i, onMove: (a, b) => library.moveTrack(pl.id, a, b) } : undefined}
          />
        ))}
      </div>
      )}
    </div>
  );
}
