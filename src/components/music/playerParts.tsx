// Small pieces of the music player (PlayerView): stored settings, the Customize toggle, edge
// panels, the seek bar and the time readouts, and the phone-size check.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Clapperboard, GalleryHorizontal, Image as ImageIcon, type Disc3 } from 'lucide-react';
import { usePlayerTime, type Player } from '../../state/usePlayer';
import { fmt } from './common';

export const readLS = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
export const writeLS = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* too large or blocked: keep for this session */
  }
};

export type NowStyle = 'cards' | 'video' | 'image';
export const NOW_STYLES: { s: NowStyle; icon: typeof Disc3 }[] = [
  { s: 'cards', icon: GalleryHorizontal },
  { s: 'video', icon: Clapperboard },
  { s: 'image', icon: ImageIcon },
];

/** An on/off row in the Customize panel. */
export function Toggle({ on, onChange, icon: Icon, label, note }: { on: boolean; onChange: () => void; icon: typeof Disc3; label: string; note?: string }) {
  return (
    <button className="rp-toggle" role="switch" aria-checked={on} onClick={onChange} title={note}>
      <Icon size={17} />
      <span className="rp-toggle-text">
        <b>{label}</b>
        {note && <small>{note}</small>}
      </span>
      <span className={`switch ${on ? 'on' : ''}`} aria-hidden="true">
        <i />
      </span>
    </button>
  );
}

/**
 * A side panel that opens while the mouse is at the screen's edge (or over the panel) and closes
 * shortly after it leaves; `leaving` is the brief slide-out before it's gone.
 */
export function usePeek() {
  const [peek, setPeek] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const clear = () => window.clearTimeout(timer.current);
  /** The mouse reached the edge: open after a moment (just passing by doesn't count). */
  const open = () => {
    clear();
    timer.current = window.setTimeout(() => {
      setLeaving(false);
      setPeek(true);
    }, 90);
  };
  /** The mouse is (back) over the panel: stay. */
  const stay = () => {
    clear();
    setLeaving(false);
  };
  /** The mouse left: close after a short grace period, with the slide-out. */
  const close = () => {
    clear();
    timer.current = window.setTimeout(() => {
      setLeaving(true);
      timer.current = window.setTimeout(() => {
        setPeek(false);
        setLeaving(false);
      }, 200);
    }, 380);
  };
  /** Gone at once (the panel was pinned or closed by hand). */
  const reset = () => {
    clear();
    setPeek(false);
    setLeaving(false);
  };
  useEffect(() => clear, []);
  return { peek, leaving, open, stay, close, reset };
}

// ---------- the parts that follow the playback position (the rest doesn't redraw with it) ----------
/**
 * The bar along the top of the player bar: a coloured fill that runs with the song, and drag to
 * seek. Pointing at it shows the time at that spot; on a phone the times sit at both ends.
 */
export function SeekBar({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  const pct = total ? Math.min(100, (time / total) * 100) : 0;
  const [tip, setTip] = useState<number | null>(null); // 0–1 along the bar, while pointing at it
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <>
      <span className="seek-time">{fmt(Math.min(time, total))}</span>
      <div className="seek-line" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setTip(null)} onPointerUp={(e) => e.pointerType !== 'mouse' && setTip(null)}>
        <div className={`seek-track${player.playing ? ' on' : ''}`} aria-hidden>
          <i style={{ width: `${pct}%` }} />
        </div>
        <input
          className="seek"
          type="range"
          min={0}
          max={Math.max(total, 1)}
          step={0.5}
          value={Math.min(time, total)}
          onChange={(e) => player.seek(Number(e.target.value))}
          aria-label="Seek"
        />
        {tip !== null && total > 0 && (
          <span className="seek-tip" style={{ left: `${tip * 100}%` }} aria-hidden>
            {fmt(tip * total)}
          </span>
        )}
      </div>
      <span className="seek-time">{fmt(total)}</span>
    </>
  );
}
export function ProgressFill({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  return <i style={{ width: `${total ? Math.min(100, (time / total) * 100) : 0}%` }} />;
}
export function TimeText({ player, total }: { player: Player; total: number }) {
  const time = usePlayerTime(player);
  return (
    <>
      {fmt(time)} / {fmt(total)}
    </>
  );
}

export const PHONE = '(max-width: 700px)';
export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const onChange = () => setOn(m.matches);
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [query]);
  return on;
}
