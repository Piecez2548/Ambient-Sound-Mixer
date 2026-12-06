// The Customize panel's settings: how Now Playing looks, lyrics and autoplay, the background picture,
// crossfade, the sleep timer and links to the mini player, the phone remote and keyboard shortcuts.
import { Captions, EyeOff, ImagePlus, Infinity as InfinityIcon, Keyboard, PictureInPicture2, Smartphone, Trash2 } from 'lucide-react';
import { useRemoteStatus } from '../../lib/remote';
import type { Player } from '../../state/usePlayer';
import { useText } from './common';
import { NOW_STYLES, Toggle, type NowStyle } from './playerParts';
import { usePrompts } from './prompts';

interface Props {
  player: Player;
  nowStyle: NowStyle;
  onStyle: (s: NowStyle) => void;
  subs: boolean;
  onSubs: () => void;
  bg: string | null;
  onPickBg: () => void;
  onRemoveBg: () => void;
  sleepText: string;
  canMini: boolean;
  onMini: () => void;
  onRemote: () => void;
  onKeys: () => void;
}

export function CustomizeBody({ player, nowStyle, onStyle, subs, onSubs, bg, onPickBg, onRemoveBg, sleepText, canMini, onMini, onRemote, onKeys }: Props) {
  const x = useText();
  const prompts = usePrompts();
  const remote = useRemoteStatus();
  return (
    <div className="rp-body">
      <section>
        <h3>{x.nowStyle}</h3>
        <div className="style-tiles">
          {NOW_STYLES.map(({ s, icon: Icon }) => (
            <button key={s} className={nowStyle === s ? 'active' : ''} aria-pressed={nowStyle === s} onClick={() => onStyle(s)}>
              <Icon size={20} />
              <span>{x.nowStyles[s]}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <Toggle on={subs} onChange={onSubs} icon={Captions} label={x.subs} note={x.subsNote} />
        <Toggle
          on={player.autoplay}
          onChange={() => player.setAutoplay(!player.autoplay)}
          icon={InfinityIcon}
          label={x.autoplay}
          note={x.autoplayNote}
        />
        {player.hidden.length > 0 && (
          <div className="rp-hidden">
            <EyeOff size={17} />
            <span className="rp-toggle-text">
              <b>{x.hiddenSongs.replace('{n}', String(player.hidden.length))}</b>
              <small>{x.hiddenNote}</small>
            </span>
            <button
              className="pill-btn"
              onClick={() => {
                const before = player.hidden;
                player.restoreHidden([]);
                prompts.undoable(x.hiddenCleared, () => player.restoreHidden(before));
              }}
            >
              {x.hiddenClear}
            </button>
          </div>
        )}
      </section>

      {nowStyle === 'image' && (
      <section>
        <h3>{x.bg}</h3>
        <div className="rp-row">
          <button className="pill-btn" onClick={onPickBg}>
            <ImagePlus size={14} /> {bg ? x.bgChange : x.bgPick}
          </button>
          {bg && (
            <button className="pill-btn" onClick={onRemoveBg}>
              <Trash2 size={14} /> {x.bgRemove}
            </button>
          )}
        </div>
        <p className="rp-note">{bg ? x.bgNoteOwn : x.bgNoteAuto}</p>
      </section>
      )}

      <section>
        <h3>{x.crossfade}</h3>
        <div className="rp-chips" role="radiogroup" aria-label={x.crossfade}>
          {[0, 3, 6, 9, 12].map((n) => (
            <button key={n} role="radio" aria-checked={player.crossfade === n} className={player.crossfade === n ? 'on' : ''} onClick={() => player.setCrossfade(n)}>
              {n ? x.crossfadeSec.replace('{n}', String(n)) : x.crossfadeOff}
            </button>
          ))}
        </div>
        <p className="rp-note">{x.crossfadeNote}</p>
      </section>

      <section>
        <h3>
          {x.sleep}
          {sleepText && <span className="rp-status"> · {sleepText}</span>}
        </h3>
        <div className="rp-chips rp-sleep">
          <button className={!player.sleep ? 'on' : ''} onClick={() => player.setSleep(null)}>
            {x.off}
          </button>
          {[15, 30, 60].map((m) => (
            <button key={m} onClick={() => player.setSleep({ until: Date.now() + m * 60_000 })}>
              {x.min.replace('{n}', String(m))}
            </button>
          ))}
          <button className={player.sleep === 'end' ? 'on' : ''} onClick={() => player.setSleep('end')}>
            {x.sleepEnd}
          </button>
        </div>
      </section>

      <section className="rp-links">
        {canMini && (
          <button onClick={onMini} title={x.miniNote}>
            <PictureInPicture2 size={16} /> {x.mini}
          </button>
        )}
        <button onClick={onRemote} title={x.remoteNote}>
          <Smartphone size={16} /> {x.remote}
          {remote.code && <span className="rp-status"> · {remote.seen ? x.remoteConnected : x.remoteWaiting}</span>}
        </button>
        <button onClick={onKeys}>
          <Keyboard size={16} /> {x.shortcuts}
        </button>
      </section>
    </div>
  );
}
