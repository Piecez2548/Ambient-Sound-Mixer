import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Heart, ImagePlus, Music, Pause, Play, Repeat, Repeat1, Search, Shuffle, SkipBack, SkipForward, Volume2, FolderOpen, Trash2, ListPlus,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { audiusSearch, audiusTrending } from '../lib/audius';
import type { Player, Track } from '../state/usePlayer';

type Tab = 'queue' | 'playlists' | 'library';

const TEXT = {
  en: {
    title: 'Playlists / Queue', hint: 'Hides when the pointer leaves', queue: 'Current queue', playlists: 'Playlists', library: 'Music library',
    shuffle: 'Shuffle', save: 'Save queue', clear: 'Clear', empty: 'Queue is empty. Add songs from the Music library.',
    search: 'Search Audius (free, no ads)…', trending: 'Trending', files: 'Add local files', nowPlaying: 'Now playing',
    nothing: 'Nothing playing', name: 'Playlist name', noLists: 'No saved playlists yet.', bg: 'Background', bgAuto: 'Follow the song',
    bgPick: 'Choose image', failed: 'Could not reach Audius.', add: 'Add to queue', playAll: 'Play all',
  },
  th: {
    title: 'เพลย์ลิสต์ / คิว', hint: 'ซ่อนเมื่อเมาส์ออกจากแถบ', queue: 'คิวปัจจุบัน', playlists: 'เพลย์ลิสต์', library: 'คลังเพลง',
    shuffle: 'สุ่ม', save: 'บันทึกคิว', clear: 'ล้าง', empty: 'คิวว่าง เพิ่มเพลงจากคลังเพลงได้เลย',
    search: 'ค้นหาใน Audius (ฟรี ไร้โฆษณา)…', trending: 'มาแรง', files: 'เพิ่มไฟล์ในเครื่อง', nowPlaying: 'กำลังเล่น',
    nothing: 'ยังไม่มีเพลงที่เล่น', name: 'ชื่อเพลย์ลิสต์', noLists: 'ยังไม่มีเพลย์ลิสต์ที่บันทึก', bg: 'พื้นหลัง', bgAuto: 'ตามเพลง',
    bgPick: 'เลือกรูป', failed: 'เชื่อมต่อ Audius ไม่ได้', add: 'เพิ่มในคิว', playAll: 'เล่นทั้งหมด',
  },
} as const;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const hue = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

function Cover({ track, className = '' }: { track: Track | undefined; className?: string }) {
  if (!track) return <div className={`cover ${className}`} />;
  return track.cover ? (
    <img className={`cover ${className}`} src={track.cover} alt="" decoding="async" draggable={false} />
  ) : (
    <div className={`cover fallback ${className}`} style={{ background: `linear-gradient(135deg, hsl(${hue(track.title)} 60% 40%), hsl(${hue(track.artist)} 60% 22%))` }}>
      <Music size={22} />
    </div>
  );
}

function TrackRow({ track, active, onPlay, onAdd, addLabel }: { track: Track; active?: boolean; onPlay: () => void; onAdd?: () => void; addLabel?: string }) {
  return (
    <div className={`track-row ${active ? 'active' : ''}`}>
      <button className="track-main" onClick={onPlay}>
        <Cover track={track} className="thumb" />
        <span className="track-text">
          <b>{track.title}</b>
          <small>
            {track.artist} · {track.source}
          </small>
        </span>
      </button>
      {onAdd && (
        <button className="icon-btn" onClick={onAdd} title={addLabel} aria-label={addLabel}>
          <ListPlus size={15} />
        </button>
      )}
    </div>
  );
}

export function PlayerView({ player }: { player: Player }) {
  const { lang } = useI18n();
  const x = TEXT[lang === 'th' ? 'th' : 'en'];
  const { queue, index, current, playing } = player;
  const [tab, setTab] = useState<Tab>('queue');
  const [bg, setBg] = useState<string | null>(() => {
    try {
      return localStorage.getItem('asm:player:bg');
    } catch {
      return null;
    }
  });
  const [lists, setLists] = useState<Record<string, Track[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem('asm:player:lists') ?? '{}');
    } catch {
      return {};
    }
  });
  const [results, setResults] = useState<Track[]>([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bgRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem('asm:player:lists', JSON.stringify(lists));
    } catch {
      /* ignore */
    }
  }, [lists]);

  const load = (fn: () => Promise<Track[]>) => {
    setErr(false);
    fn().then(setResults).catch(() => setErr(true));
  };
  useEffect(() => {
    if (tab === 'library' && results.length === 0 && !q) load(audiusTrending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const addFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const tracks: Track[] = Array.from(e.target.files ?? []).map((f) => ({
      id: `file:${f.name}:${f.size}`,
      title: f.name.replace(/\.[^.]+$/, ''),
      artist: 'Local file',
      cover: null,
      url: URL.createObjectURL(f),
      source: 'MP3',
    }));
    if (tracks.length) {
      player.addToQueue(tracks);
      if (!current) player.playTrack(tracks[0]);
    }
    e.target.value = '';
  };

  const pickBg = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const url = String(r.result);
      setBg(url);
      try {
        localStorage.setItem('asm:player:bg', url);
      } catch {
        /* too large to persist: keep for this session */
      }
    };
    r.readAsDataURL(f);
  };
  const resetBg = () => {
    setBg(null);
    try {
      localStorage.removeItem('asm:player:bg');
    } catch {
      /* ignore */
    }
  };

  const saveQueue = () => {
    const name = window.prompt(x.name)?.trim();
    if (name) setLists((l) => ({ ...l, [name]: queue.filter((t) => !t.url.startsWith('blob:')) }));
  };

  // The slider shows the previous / current / next song, fading with distance.
  const slots = [-2, -1, 0, 1, 2].map((o) => ({ o, track: queue[index + o] }));
  const bgImage = bg ?? current?.cover ?? null;

  return (
    <div className="player-view">
      <div className="player-bg" style={bgImage ? { backgroundImage: `url("${bgImage}")` } : { background: current ? `linear-gradient(160deg, hsl(${hue(current.title)} 45% 22%), #0a0b10)` : undefined }} />
      <div className="player-shade" />

      <aside className="queue-panel">
        <header>
          <div>
            <h2>{x.title}</h2>
            <p>{x.hint}</p>
          </div>
          <button className="btn-small" onClick={player.shuffle}>
            <Shuffle size={13} /> {x.shuffle}
          </button>
        </header>
        <nav className="pills">
          {(['queue', 'playlists', 'library'] as Tab[]).map((k) => (
            <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              {x[k]}
            </button>
          ))}
        </nav>

        {tab === 'queue' && (
          <>
            <div className="queue-tools">
              <button className="btn-small" onClick={saveQueue} disabled={!queue.length}>
                {x.save}
              </button>
              <button className="btn-small" onClick={player.clear} disabled={!queue.length}>
                <Trash2 size={12} /> {x.clear}
              </button>
            </div>
            <div className="track-list">
              {queue.length === 0 && <p className="hint pad">{x.empty}</p>}
              {queue.map((t, i) => (
                <TrackRow key={t.id} track={t} active={i === index} onPlay={() => player.playTrack(t)} />
              ))}
            </div>
          </>
        )}

        {tab === 'playlists' && (
          <div className="track-list">
            {Object.keys(lists).length === 0 && <p className="hint pad">{x.noLists}</p>}
            {Object.entries(lists).map(([name, tracks]) => (
              <div key={name} className="list-card">
                <button className="track-main" onClick={() => tracks[0] && player.playTrack(tracks[0], tracks)}>
                  <Cover track={tracks[0]} className="thumb" />
                  <span className="track-text">
                    <b>{name}</b>
                    <small>{tracks.length} · {x.playAll}</small>
                  </span>
                </button>
                <button className="icon-btn" aria-label={x.clear} onClick={() => setLists((l) => Object.fromEntries(Object.entries(l).filter(([k]) => k !== name)))}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'library' && (
          <>
            <form
              className="lib-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) load(() => audiusSearch(q.trim()));
              }}
            >
              <Search size={14} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={x.search} />
            </form>
            <div className="queue-tools">
              <button className="btn-small" onClick={() => fileRef.current?.click()}>
                <FolderOpen size={12} /> {x.files}
              </button>
              <button className="btn-small" onClick={() => load(audiusTrending)}>
                {x.trending}
              </button>
              <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={addFiles} />
            </div>
            <div className="track-list">
              {err && <p className="hint pad">{x.failed}</p>}
              {results.map((t) => (
                <TrackRow key={t.id} track={t} active={current?.id === t.id} onPlay={() => player.playTrack(t, results)} onAdd={() => player.addToQueue([t])} addLabel={x.add} />
              ))}
            </div>
          </>
        )}
      </aside>

      <section className="stage" aria-label={x.nowPlaying}>
        {current ? (
          <div className="carousel">
            {slots.map(({ o, track }) =>
              track ? (
                <button
                  key={`${track.id}:${o}`}
                  className={`slide o${o}`}
                  style={{ ['--o' as string]: o }}
                  onClick={() => (o === 0 ? player.setPlaying((p) => !p) : player.setIndex(index + o))}
                  aria-label={track.title}
                >
                  <Cover track={track} className="slide-art" />
                  {o === 0 && (
                    <span className="slide-info">
                      <small>{x.nowPlaying}</small>
                      <b>{track.title}</b>
                      <em>{track.artist}</em>
                    </span>
                  )}
                </button>
              ) : null,
            )}
          </div>
        ) : (
          <p className="hint">{x.nothing}</p>
        )}
      </section>

      <div className="bg-pick">
        <button className="icon-btn round" title={x.bgPick} aria-label={x.bg} onClick={() => bgRef.current?.click()}>
          <ImagePlus size={16} />
        </button>
        {bg && (
          <button className="btn-small" onClick={resetBg}>
            {x.bgAuto}
          </button>
        )}
        <input ref={bgRef} type="file" accept="image/*" hidden onChange={pickBg} />
      </div>

      <footer className="player-bar">
        <div className="bar-now">
          <Cover track={current ?? undefined} className="thumb" />
          <span className="track-text">
            <b>{current?.title ?? x.nothing}</b>
            <small>{current ? `${current.artist} · ${current.source}` : ''}</small>
          </span>
        </div>
        <div className="bar-controls">
          <button className={`icon-btn ${current && player.liked.includes(current.id) ? 'on' : ''}`} onClick={() => current && player.toggleLike(current.id)} aria-label="Like">
            <Heart size={17} fill={current && player.liked.includes(current.id) ? 'currentColor' : 'none'} />
          </button>
          <button className={`icon-btn ${player.repeat !== 'off' ? 'on' : ''}`} onClick={player.cycleRepeat} aria-label="Repeat">
            {player.repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
          </button>
          <button className="icon-btn" onClick={player.prev} aria-label="Previous">
            <SkipBack size={18} />
          </button>
          <button className="play-btn" onClick={() => player.setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={22} /> : <Play size={22} />}
          </button>
          <button className="icon-btn" onClick={() => player.next()} aria-label="Next">
            <SkipForward size={18} />
          </button>
        </div>
        <div className="bar-right">
          <Volume2 size={16} />
          <input type="range" min={0} max={100} value={player.volume} onChange={(e) => player.setVolume(Number(e.target.value))} aria-label="Volume" />
          <span className="time">
            {fmt(player.time)} / {fmt(player.duration || current?.duration || 0)}
          </span>
        </div>
        <input
          className="seek"
          type="range"
          min={0}
          max={Math.max(player.duration, 1)}
          step={0.5}
          value={Math.min(player.time, player.duration || 0)}
          onChange={(e) => player.seek(Number(e.target.value))}
          aria-label="Seek"
        />
      </footer>
    </div>
  );
}
