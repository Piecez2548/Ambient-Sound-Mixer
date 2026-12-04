// The music player's one YouTube player. YouTube's rules want the video visible (no hidden
// audio-only playback), so it sits in a fixed layer laid over whichever "video slot" is on
// screen: the Now Playing card, the full Now Playing view, or a small corner player otherwise.
// Moving an iframe in the DOM would reload it, so the layer moves instead.
import { loadYouTubeApi } from './ytPlayer';

let host: HTMLDivElement | null = null;
let player: YT.Player | null = null;
let playerPromise: Promise<YT.Player> | null = null;
const slots: HTMLElement[] = [];
let frame = 0;
let shown = false;
let playingNow = false;

/** While paused with no slot on screen, the corner player gets out of the way. */
export function setVideoPlaying(on: boolean) {
  playingNow = on;
  schedule();
}

function ensureHost() {
  if (host) return host;
  host = document.createElement('div');
  host.className = 'yt-music-host';
  host.setAttribute('aria-hidden', 'false');
  const mount = document.createElement('div');
  host.appendChild(mount);
  document.body.appendChild(host);
  return host;
}

function place() {
  frame = 0;
  if (!host) return;
  if (!shown) {
    host.style.display = 'none';
    return;
  }
  host.style.display = 'block';
  // The newest slot that is actually on screen wins.
  const slot = [...slots].reverse().find((s) => {
    const r = s.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && s.offsetParent !== null;
  });
  if (slot) {
    const r = slot.getBoundingClientRect();
    const radius = getComputedStyle(slot).borderRadius;
    Object.assign(host.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: radius });
    host.classList.remove('mini');
  } else {
    Object.assign(host.style, { left: '', top: '', width: '', height: '', borderRadius: '' });
    host.classList.add('mini');
    if (!playingNow) host.style.display = 'none';
  }
  frame = requestAnimationFrame(place); // follow slots while they animate
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(place);
}

/** A place on screen where the video should appear. Returns a cleanup function. */
export function registerSlot(el: HTMLElement) {
  slots.push(el);
  schedule();
  return () => {
    const i = slots.indexOf(el);
    if (i >= 0) slots.splice(i, 1);
    schedule();
  };
}

/** Show or hide the video layer (hidden when the current song isn't a YouTube one). */
export function showVideo(on: boolean) {
  shown = on;
  if (!on && frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  if (host) host.style.display = on ? 'block' : 'none';
  if (on) schedule();
}

export interface VideoEvents {
  onState: (state: number) => void;
  onError: (code: number) => void;
}
let events: VideoEvents = { onState: () => {}, onError: () => {} };
export function setVideoEvents(e: VideoEvents) {
  events = e;
}

export function getPlayer(): Promise<YT.Player> {
  if (player) return Promise.resolve(player);
  if (playerPromise) return playerPromise;
  const h = ensureHost();
  playerPromise = loadYouTubeApi().then(
    (YTApi) =>
      new Promise<YT.Player>((resolve) => {
        const p = new YTApi.Player(h.firstElementChild as HTMLElement, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              player = p;
              resolve(p);
            },
            onStateChange: (e) => events.onState(Number(e.data)),
            onError: (e) => events.onError(Number(e.data)),
          },
        });
      }),
  );
  return playerPromise;
}
