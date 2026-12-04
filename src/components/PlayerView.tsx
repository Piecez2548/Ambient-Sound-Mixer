import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Heart, ImagePlus, Music, Pause, Play, Repeat, Repeat1, Search, Shuffle, SkipBack, SkipForward, Volume2, FolderOpen, Trash2, ListPlus,
  ListMusic, Maximize, SlidersHorizontal, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { audiusSearch, audiusTrending } from '../lib/audius';
import type { Player, Track } from '../state/usePlayer';

type Tab = 'queue' | 'playlists' | 'library';

const TEXT = {
  en: {
    title: 'Playlists / Queue', hint: 'Hides when the pointer leaves', queue: 'Current queue', playlists: 'Playlists', library: 'Library',
    shuffle: 'Shuffle', save: 'Save queue', clear: 'Clear', empty: 'Queue is empty. Add songs from the Music library.',
    search: 'Search Audius (free, no ads)…', trending: 'Trending', files: 'Add local files', nowPlaying: 'Now playing',
    nothing: 'Nothing playing', name: 'Playlist name', noLists: 'No saved playlists yet.', bg: 'Background', bgAuto: 'Follow the song',
    bgPick: 'Choose image', failed: 'Could not reach Audius.', add: 'Add to queue', playAll: 'Play all',
    repeatOne: 'Repeat one', repeatAll: 'Repeat all', repeatOff: 'Repeat off', loading: 'Loading trending songs…',
    queueBtn: 'Queue', full: 'Full screen', settings: 'Background settings',
    showPanel: 'Show playlists and queue', hidePanel: 'Hide this panel', count: '{n} songs in the queue',
    noResults: 'Nothing found on Audius for “{q}”.', sourceNote: 'Songs come from Audius, a free music service where artists upload their own tracks (mostly independent and electronic music). Major-label songs usually aren’t there. You can also add music files from your PC.',
  },
  th: {
    title: 'เพลย์ลิสต์ / คิว', hint: 'ซ่อนเมื่อเมาส์ออกจากแถบ', queue: 'คิวปัจจุบัน', playlists: 'เพลย์ลิสต์', library: 'คลังเพลง',
    shuffle: 'สุ่ม', save: 'บันทึกคิว', clear: 'ล้าง', empty: 'คิวว่าง เพิ่มเพลงจากคลังเพลงได้เลย',
    search: 'ค้นหาใน Audius (ฟรี ไร้โฆษณา)…', trending: 'มาแรง', files: 'เพิ่มไฟล์ในเครื่อง', nowPlaying: 'กำลังเล่น',
    nothing: 'ยังไม่มีเพลงที่เล่น', name: 'ชื่อเพลย์ลิสต์', noLists: 'ยังไม่มีเพลย์ลิสต์ที่บันทึก', bg: 'พื้นหลัง', bgAuto: 'ตามเพลง',
    bgPick: 'เลือกรูป', failed: 'เชื่อมต่อ Audius ไม่ได้', add: 'เพิ่มในคิว', playAll: 'เล่นทั้งหมด',
    repeatOne: 'เล่นซ้ำเพลงเดียว', repeatAll: 'เล่นซ้ำทั้งหมด', repeatOff: 'ไม่เล่นซ้ำ', loading: 'กำลังโหลดเพลงมาแรง…',
    queueBtn: 'คิว', full: 'เต็มจอ', settings: 'ตั้งค่าพื้นหลัง',
    showPanel: 'แสดงเพลย์ลิสต์และคิว', hidePanel: 'ซ่อนแถบนี้', count: 'มี {n} เพลงในคิว',
    noResults: 'ไม่พบ “{q}” ใน Audius', sourceNote: 'เพลงมาจาก Audius บริการเพลงฟรีที่ศิลปินอัปโหลดเพลงเอง (ส่วนใหญ่เป็นศิลปินอิสระและเพลงอิเล็กทรอนิกส์) เพลงจากค่ายใหญ่มักไม่มี เพิ่มไฟล์เพลงจากเครื่องได้ด้วย',
  },
} as const;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const hue = (s: string) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

const gradient = (t: Track) => `linear-gradient(135deg, hsl(${hue(t.title)} 60% 40%), hsl(${hue(t.artist)} 60% 22%))`;

function Cover({ track, className = '' }: { track: Track | undefined; className?: string }) {
  // Some Audius content nodes are offline: fall back to a colour cover instead of a broken image.
  const [broken, setBroken] = useState<string | null>(null);
  if (!track) return <div className={`cover ${className}`} />;
  return track.cover && broken !== track.cover ? (
    <img className={`cover ${className}`} src={track.cover} alt="" decoding="async" draggable={false} onError={() => setBroken(track.cover)} />
  ) : (
    <div className={`cover fallback ${className}`} style={{ background: gradient(track) }}>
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
  // The queue panel opens and closes with a button (remembered), never on its own.
  const [panel, setPanelState] = useState(() => {
    try {
      return localStorage.getItem('asm:player:panel') !== 'closed';
    } catch {
      return true;
    }
  });
  const setPanel = (open: boolean) => {
    setPanelState(open);
    try {
      localStorage.setItem('asm:player:panel', open ? 'open' : 'closed');
    } catch {
      /* ignore */
    }
  };
  const [menu, setMenu] = useState(false);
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

  // The query whose results are shown ('' for Trending), and whether a request is running.
  const [shownQuery, setShownQuery] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (fn: () => Promise<Track[]>, query = '') => {
    setErr(false);
    setLoading(true);
    fn()
      .then((r) => {
        setResults(r);
        setShownQuery(query);
      })
      .catch(() => setErr(true))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (tab === 'library' && results.length === 0 && !q) load(audiusTrending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // First run: an empty player is just a black screen, so start with today's trending songs.
  useEffect(() => {
    if (queue.length) return;
    let live = true;
    audiusTrending()
      .then((t) => live && t.length && player.addToQueue(t.slice(0, 20)))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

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
  const slots = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((o) => ({ o, track: queue[index + o] }));
  const bgImage = bg ?? current?.cover ?? null;
  const total = player.duration || current?.duration || 0;
  const pct = total ? Math.min(100, (player.time / total) * 100) : 0;
  const liked = !!current && player.liked.includes(current.id);

  return (
    <div className={`player-view ${bg ? 'custom-bg' : ''} ${panel ? 'panel-open' : ''}`}>
      {/* The colour layer underneath shows through if the picture fails to load. */}
      <div
        className="player-bg"
        style={{
          backgroundImage: [bgImage && `url("${bgImage}")`, current ? gradient(current) : null].filter(Boolean).join(', ') || undefined,
        }}
      />
      <div className="player-shade" />

      {!panel && (
        <button className="panel-open-btn" onClick={() => setPanel(true)} title={x.showPanel} aria-label={x.showPanel}>
          <PanelLeftOpen size={18} />
        </button>
      )}
      <aside className={`queue-panel ${panel ? '' : 'hidden'}`} aria-hidden={!panel}>
        <header>
          <div>
            <h2>{x.title}</h2>
            <p>{queue.length ? x.count.replace('{n}', String(queue.length)) : x.queue}</p>
          </div>
          <div className="panel-head-actions">
            <button className="btn-small" onClick={player.shuffle}>
              <Shuffle size={13} /> {x.shuffle}
            </button>
            <button className="icon-btn" onClick={() => setPanel(false)} title={x.hidePanel} aria-label={x.hidePanel}>
              <PanelLeftClose size={17} />
            </button>
          </div>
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
              <button className="btn-small" onClick={player.cycleRepeat}>
                {player.repeat === 'one' ? x.repeatOne : player.repeat === 'all' ? x.repeatAll : x.repeatOff}
              </button>
              <span className="grow" />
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
                if (q.trim()) load(() => audiusSearch(q.trim()), q.trim());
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
              {loading && <p className="hint pad">{x.loading}</p>}
              {!err && !loading && shownQuery && results.length === 0 && (
                <p className="hint pad">{x.noResults.replace('{q}', shownQuery)}</p>
              )}
              {results.map((t) => (
                <TrackRow key={t.id} track={t} active={current?.id === t.id} onPlay={() => player.playTrack(t, results)} onAdd={() => player.addToQueue([t])} addLabel={x.add} />
              ))}
              <p className="hint pad source-note">{x.sourceNote}</p>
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
                  key={track.id}
                  className={`slide ${o === 0 ? 'now' : 'side'}`}
                  style={{ ['--o' as string]: o, ['--a' as string]: Math.abs(o), ['--s' as string]: Math.sign(o) }}
                  onClick={() => (o === 0 ? player.setPlaying((p) => !p) : player.setIndex(index + o))}
                  aria-label={track.title}
                >
                  <Cover track={track} className="slide-art" />
                  {o === 0 ? (
                    <span className="slide-info">
                      <small>{x.nowPlaying}</small>
                      <b>{track.title}</b>
                      <em>{track.artist}</em>
                      <span className="slide-progress">
                        <i style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                  ) : (
                    <span className="slide-caption">{track.title}</span>
                  )}
                </button>
              ) : null,
            )}
          </div>
        ) : (
          <p className="hint">{x.loading}</p>
        )}
      </section>

      <div className="bg-pick">
        {menu && (
          <div className="bg-menu">
            <button className="btn-small" onClick={() => { setMenu(false); bgRef.current?.click(); }}>
              <ImagePlus size={13} /> {x.bgPick}
            </button>
            <button className={`btn-small ${bg ? '' : 'on'}`} onClick={() => { setMenu(false); resetBg(); }}>
              <Music size={13} /> {x.bgAuto}
            </button>
          </div>
        )}
        <button className="icon-btn round" title={x.settings} aria-label={x.settings} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <SlidersHorizontal size={17} />
        </button>
        <input ref={bgRef} type="file" accept="image/*" hidden onChange={pickBg} />
      </div>

      <footer className="player-bar">
        <div className="seek-wrap">
          <input
            className="seek"
            type="range"
            min={0}
            max={Math.max(total, 1)}
            step={0.5}
            value={Math.min(player.time, total)}
            onChange={(e) => player.seek(Number(e.target.value))}
            style={{ ['--p' as string]: `${pct}%` }}
            aria-label="Seek"
          />
        </div>
        <div className="bar-now">
          <Cover track={current ?? undefined} className="thumb" />
          <span className="track-text">
            <b>{current?.title ?? x.nothing}</b>
            <small>{current ? `${current.artist} · ${current.source}` : ''}</small>
          </span>
        </div>
        <div className="bar-controls">
          <button className={`icon-btn ${liked ? 'on' : ''}`} onClick={() => current && player.toggleLike(current.id)} aria-label="Like">
            <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
          </button>
          <button className={`icon-btn ${player.repeat !== 'off' ? 'on' : ''}`} onClick={player.cycleRepeat} aria-label="Repeat">
            {player.repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </button>
          <button className="icon-btn" onClick={player.prev} aria-label="Previous">
            <SkipBack size={19} />
          </button>
          <button className="play-btn" onClick={() => player.setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={22} /> : <Play size={22} />}
          </button>
          <button className="icon-btn" onClick={() => player.next()} aria-label="Next">
            <SkipForward size={19} />
          </button>
          <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={() => setPanel(!panel)} title={x.queueBtn} aria-label={x.queueBtn}>
            <ListMusic size={18} />
          </button>
          <button className="icon-btn" onClick={player.shuffle} title={x.shuffle} aria-label={x.shuffle}>
            <Shuffle size={17} />
          </button>
        </div>
        <div className="bar-right">
          <Volume2 size={17} />
          <input type="range" min={0} max={100} value={player.volume} onChange={(e) => player.setVolume(Number(e.target.value))} aria-label="Volume" />
          <button className="icon-btn" onClick={fullscreen} title={x.full} aria-label={x.full}>
            <Maximize size={16} />
          </button>
          <span className="time">
            {fmt(player.time)} / {fmt(total)}
          </span>
        </div>
      </footer>
    </div>
  );
}
