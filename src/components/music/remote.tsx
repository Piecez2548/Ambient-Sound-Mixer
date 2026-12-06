// Phone remote: the computer's side (wiring the player in, the dialog with the QR code) and the
// phone's side (RemoteApp, shown instead of the app when the page is opened with "#remote=…").
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Heart, Pause, Play, SkipBack, SkipForward, Smartphone, Volume2 } from 'lucide-react';
import {
  RemoteClient,
  RemoteError,
  connectPlayer,
  remoteChanged,
  remoteLink,
  startRemote,
  stopRemote,
  useRemoteStatus,
  type RemoteCmd,
  type RemoteState,
  type RemoteTrack,
} from '../../lib/remote';
import type { Player, Track } from '../../state/usePlayer';
import { Modal } from '../Modal';
import { fmt, gradient, useText } from './common';

const UP_NEXT = 5;
const small = (t: Track): RemoteTrack => ({ id: t.id, title: t.title, artist: t.artist, cover: t.cover });

/** Lets an open remote read the player and press its buttons. Call once, in the player view. */
export function useRemoteHost(player: Player) {
  const ref = useRef(player);
  ref.current = player;
  useEffect(() => {
    connectPlayer(
      () => {
        const p = ref.current;
        const next: RemoteState['next'] = [];
        for (let i = p.index + 1; i < p.queue.length && next.length < UP_NEXT; i++) next.push({ ...small(p.queue[i]), index: i });
        return {
          track: p.current ? small(p.current) : null,
          playing: p.playing,
          time: p.clock.get(),
          at: Date.now(),
          duration: p.duration,
          volume: p.volume,
          liked: !!p.current && p.liked.includes(p.current.id),
          next,
        };
      },
      (cmd: RemoteCmd) => {
        const p = ref.current;
        if (cmd.c === 'toggle') p.setPlaying(!p.playing);
        else if (cmd.c === 'next') p.next();
        else if (cmd.c === 'prev') p.prev();
        else if (cmd.c === 'like') p.current && p.toggleLike(p.current);
        else if (cmd.c === 'seek') p.seek(Math.max(0, Math.min(cmd.s, p.duration || cmd.s)));
        else if (cmd.c === 'volume') p.setVolume(Math.max(0, Math.min(100, Math.round(cmd.v))));
        else if (cmd.c === 'play' && cmd.i >= 0 && cmd.i < p.queue.length) {
          p.setIndex(cmd.i);
          p.setPlaying(true);
        }
        remoteChanged();
      },
    );
  }, []);
  const liked = !!player.current && player.liked.includes(player.current.id);
  useEffect(() => {
    remoteChanged();
  }, [player.current?.id, player.playing, player.volume, liked, player.index, player.queue.length, player.duration]);
}

export function RemoteDialog({ onClose }: { onClose: () => void }) {
  const x = useText();
  const status = useRemoteStatus();
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!status.code) startRemote().catch((e) => setFailed(String((e as Error)?.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const url = status.code ? remoteLink(status.code) : '';
  useEffect(() => {
    if (!url) return;
    let live = true;
    void import('qrcode')
      .then((QRCode) => QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0a0b10', light: '#ffffff' } }))
      .then((svg) => live && setQr(svg))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [url]);
  const here = status.seen > 0 && Date.now() - status.seen < 30_000;
  const err = failed || status.error;
  return (
    <Modal title={x.remote} subtitle={x.remoteNote} onClose={onClose}>
      <div className="share-dialog remote-dialog">
        <div className="share-qr-wrap">
          <div className="sync-qr share-qr" dangerouslySetInnerHTML={qr ? { __html: qr } : undefined} />
          <div>
            <p className={`remote-status${here ? ' on' : ''}`} role="status">
              <Smartphone size={16} /> {here ? x.remoteConnected : x.remoteWaiting}
            </p>
            <p className="hint fine">{x.remotePrivacy}</p>
          </div>
        </div>
        {url && (
          <div className="share-link-row">
            <input className="share-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={x.remote} />
            <button
              type="button"
              className={`btn-outline${copied ? ' done' : ''}`}
              onClick={() =>
                navigator.clipboard.writeText(url).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? x.copied : x.copyLink}
            </button>
          </div>
        )}
        {err && <p className="hint health-error">{err === 'notConfigured' ? x.remoteNotSetUp : err === 'offline' ? x.remoteOffline : err}</p>}
        <div className="remote-actions">
          <button
            className="pill-btn"
            onClick={() => {
              void stopRemote();
              onClose();
            }}
          >
            {x.remoteStop}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- The phone ----------
function Art({ t }: { t: RemoteTrack | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!t) return <div className="rm-art" />;
  return t.cover && broken !== t.cover ? (
    <img className="rm-art" src={t.cover} alt="" onError={() => setBroken(t.cover)} />
  ) : (
    <div className="rm-art" style={{ background: gradient(t) }} />
  );
}

export function RemoteApp({ code }: { code: string }) {
  const x = useText();
  const [client, setClient] = useState<RemoteClient | null>(null);
  const [state, setState] = useState<RemoteState | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [vol, setVol] = useState<number | null>(null); // while dragging
  const [seekTo, setSeekTo] = useState<number | null>(null);
  const pending = useRef(0); // ignore polls for a moment after a press, so buttons don't flicker back

  useEffect(() => {
    document.title = x.remoteTitle;
    void RemoteClient.open(code).then(setClient);
  }, [code, x.remoteTitle]);

  useEffect(() => {
    if (!client || gone) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const s = await client.get();
          if (!live) return;
          if (!s) setGone(true);
          else if (Date.now() > pending.current) setState(s);
          setError('');
        } catch (e) {
          if (live) setError(e instanceof RemoteError ? e.message : 'offline');
        }
      }
      if (live) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, gone]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const send = async (cmd: RemoteCmd, optimistic?: Partial<RemoteState>) => {
    if (!client) return;
    if (optimistic && state) {
      setState({ ...state, ...optimistic });
      pending.current = Date.now() + 1500;
    }
    try {
      if (!(await client.send(cmd))) setGone(true);
    } catch (e) {
      setError(e instanceof RemoteError ? e.message : 'offline');
    }
  };

  if (gone) {
    return (
      <div className="rm-page">
        <p className="rm-msg">{x.remoteOff}</p>
      </div>
    );
  }
  const t = state?.track ?? null;
  const time = state ? Math.min(state.duration || Infinity, state.time + (state.playing ? (now - state.at) / 1000 : 0)) : 0;
  const shownTime = seekTo ?? time;
  const press = (cmd: RemoteCmd, optimistic?: Partial<RemoteState>) => () => void send(cmd, optimistic);
  return (
    <div className="rm-page">
      <header className="rm-head">
        <Smartphone size={16} /> {x.remote}
      </header>
      {error && <p className="rm-error">{error === 'notConfigured' ? x.remoteNotSetUp : x.remoteOffline}</p>}
      <Art t={t} />
      <div className="rm-meta">
        <div className="rm-text">
          <h1>{t?.title ?? (state ? x.remoteNothing : x.remoteWaiting)}</h1>
          <p>{t?.artist ?? ''}</p>
        </div>
        <button
          className={`rm-like${state?.liked ? ' on' : ''}`}
          disabled={!t}
          aria-label={state?.liked ? x.unlike : x.like}
          onClick={press({ c: 'like' }, { liked: !state?.liked })}
        >
          <Heart size={24} fill={state?.liked ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="rm-progress">
        <input
          type="range"
          min={0}
          max={Math.max(1, state?.duration ?? 1)}
          step={1}
          value={shownTime}
          disabled={!t || !state?.duration}
          aria-label={x.remoteSeek}
          onChange={(e) => setSeekTo(Number(e.target.value))}
          onPointerUp={() => {
            if (seekTo === null) return;
            void send({ c: 'seek', s: seekTo }, { time: seekTo, at: Date.now() });
            setSeekTo(null);
          }}
          onKeyUp={() => {
            if (seekTo === null) return;
            void send({ c: 'seek', s: seekTo }, { time: seekTo, at: Date.now() });
            setSeekTo(null);
          }}
        />
        <div className="rm-times">
          <span>{fmt(shownTime)}</span>
          <span>{state?.duration ? fmt(state.duration) : '0:00'}</span>
        </div>
      </div>
      <div className="rm-controls">
        <button aria-label={x.remotePrev} disabled={!state} onClick={press({ c: 'prev' })}>
          <SkipBack size={30} fill="currentColor" />
        </button>
        <button
          className="rm-play"
          aria-label={state?.playing ? x.pause : x.play}
          disabled={!t}
          onClick={press({ c: 'toggle' }, { playing: !state?.playing, time, at: Date.now() })}
        >
          {state?.playing ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" />}
        </button>
        <button aria-label={x.remoteNext} disabled={!state} onClick={press({ c: 'next' })}>
          <SkipForward size={30} fill="currentColor" />
        </button>
      </div>
      <label className="rm-volume">
        <Volume2 size={18} />
        <input
          type="range"
          min={0}
          max={100}
          value={vol ?? state?.volume ?? 0}
          disabled={!state}
          aria-label={x.volume}
          onChange={(e) => setVol(Number(e.target.value))}
          onPointerUp={() => {
            if (vol === null) return;
            void send({ c: 'volume', v: vol }, { volume: vol });
            setVol(null);
          }}
          onKeyUp={() => {
            if (vol === null) return;
            void send({ c: 'volume', v: vol }, { volume: vol });
            setVol(null);
          }}
        />
      </label>
      {!!state?.next.length && (
        <section className="rm-next">
          <h2>{x.remoteUpNext}</h2>
          {state.next.map((n) => (
            <button key={`${n.index}-${n.id}`} onClick={press({ c: 'play', i: n.index })}>
              <Art t={n} />
              <span>
                <b>{n.title}</b>
                <small>{n.artist}</small>
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
