// The bar at the bottom: the song playing, the play controls, and the buttons for the panels,
// lyrics, volume and full screen.
import type { Ref } from 'react';
import { Captions, Heart, ListMusic, Maximize, MicVocal, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import type { Player } from '../../state/usePlayer';
import { ArtistName, Cover, useText } from './common';
import { SeekBar, TimeText } from './playerParts';

interface Props {
  player: Player;
  total: number;
  gearRef: Ref<HTMLButtonElement>;
  menu: boolean;
  onMenu: () => void;
  subs: boolean;
  onSubs: () => void;
  np: boolean;
  onNowPlaying: (open: boolean) => void;
  panel: boolean;
  onPanel: () => void;
  onMute: () => void;
  onFullscreen: () => void;
}

export function PlayerBar({ player, total, gearRef, menu, onMenu, subs, onSubs, np, onNowPlaying, panel, onPanel, onMute, onFullscreen }: Props) {
  const x = useText();
  const { current, playing } = player;
  const liked = !!current && player.liked.includes(current.id);
  return (
    <footer className="player-bar">
      <div className="seek-wrap">
        <SeekBar player={player} total={total} />
      </div>
      <div className="bar-now" role="button" tabIndex={0} onClick={() => current && onNowPlaying(true)} title={x.nowPlayingView}>
        <Cover track={current ?? undefined} className="thumb" />
        <span className="track-text">
          <b>{current?.title ?? x.nothing}</b>
          <small>
            {current ? (
              player.resolving ? (
                x.finding
              ) : (
                <>
                  {current.source === 'File' ? current.artist : <ArtistName artist={current.artist} />} · {current.source === 'File' ? x.localFile : current.source}
                </>
              )
            ) : (
              ''
            )}
          </small>
        </span>
      </div>
      <div className="bar-controls">
        <button className={`icon-btn ${liked ? 'on' : ''}`} onClick={() => current && player.toggleLike(current)} aria-label={liked ? x.unlike : x.like}>
          <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
        </button>
        <button className={`icon-btn ${player.repeat !== 'off' ? 'on' : ''}`} onClick={player.cycleRepeat} aria-label="Repeat" title={player.repeat === 'one' ? x.repeatOne : player.repeat === 'all' ? x.repeatAll : x.repeatOff}>
          {player.repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
        </button>
        <button className="icon-btn" onClick={player.prev} aria-label="Previous">
          <SkipBack size={19} />
        </button>
        <button className="play-btn" onClick={() => player.setPlaying((p) => !p)} aria-label={playing ? x.pause : x.play}>
          {playing ? <Pause size={22} /> : <Play size={22} />}
        </button>
        <button className="icon-btn" onClick={() => player.next()} aria-label="Next">
          <SkipForward size={19} />
        </button>
        <button className="icon-btn" onClick={player.shuffle} title={x.shuffle} aria-label={x.shuffle}>
          <Shuffle size={17} />
        </button>
      </div>
      <div className="bar-right">
        <button
          ref={gearRef}
          className={`icon-btn ${menu ? 'on' : ''}`}
          title={x.settings}
          aria-label={x.settings}
          aria-expanded={menu}
          onClick={onMenu}
        >
          <SlidersHorizontal size={17} />
        </button>
        <button
          className={`icon-btn ${subs ? 'on' : ''}`}
          onClick={onSubs}
          title={subs ? x.subsOff : x.subsOn}
          aria-label={x.subs}
          aria-pressed={subs}
        >
          <Captions size={18} />
        </button>
        <button className={`icon-btn ${np ? 'on' : ''}`} onClick={() => onNowPlaying(!np)} title={x.lyrics} aria-label={x.lyrics}>
          <MicVocal size={17} />
        </button>
        <button className={`icon-btn ${panel ? 'on' : ''}`} onClick={onPanel} title={panel ? x.hidePanel : x.showPanel} aria-label={x.queue}>
          <ListMusic size={18} />
        </button>
        <button className="icon-btn" onClick={onMute} title={player.volume === 0 ? x.unmute : x.mute} aria-label={player.volume === 0 ? x.unmute : x.mute}>
          {player.volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <input type="range" min={0} max={100} value={player.volume} onChange={(e) => player.setVolume(Number(e.target.value))} aria-label={x.volume} />
        <button className="icon-btn" onClick={onFullscreen} title={x.full} aria-label={x.full}>
          <Maximize size={16} />
        </button>
        <span className="time">
          <TimeText player={player} total={total} />
        </span>
      </div>
    </footer>
  );
}
