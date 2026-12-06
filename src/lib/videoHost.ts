// The music player's YouTube player. YouTube's rules want the video visible (no hidden
// audio-only playback), so it sits in a fixed layer laid over whichever "video slot" is on
// screen: the Now Playing card, the full Now Playing view, or a small corner player otherwise.
// Moving an iframe in the DOM would reload it, so the layer moves instead.
// The layer holds two players, one over the other: the one on screen (getPlayer) and a standby
// one (getStandby) that the next song starts in when songs crossfade (swapPlayers).
import { loadYouTubeApi } from './ytPlayer';

let host: HTMLDivElement | null = null;
const layers: HTMLDivElement[] = [];
const players: (YT.Player | null)[] = [null, null];
const promises: (Promise<YT.Player> | null)[] = [null, null];
let active = 0;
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
  for (let i = 0; i < 2; i++) {
    const layer = document.createElement('div');
    layer.className = 'yt-layer';
    Object.assign(layer.style, { zIndex: i === active ? '2' : '1', opacity: i === active ? '1' : '0' });
    layer.appendChild(document.createElement('div'));
    host.appendChild(layer);
    layers.push(layer);
  }
  document.body.appendChild(host);
  // Slots move when the window resizes, a list scrolls, or something animates (panels sliding,
  // the coverflow turning): follow them frame by frame then, and otherwise check now and again.
  // (Measuring every frame all the time made the whole app stutter.)
  window.addEventListener('resize', () => schedule(300));
  document.addEventListener('scroll', () => schedule(150), true);
  document.addEventListener('transitionrun', () => schedule(900), true);
  document.addEventListener('animationstart', () => schedule(900), true);
  window.setInterval(() => shown && schedule(), 300);
  return host;
}

let burstUntil = 0;
let lastPlace = '';
const radii = new WeakMap<HTMLElement, string>();

function place() {
  frame = 0;
  if (!host) return;
  if (!shown) {
    host.style.display = 'none';
    lastPlace = '';
    return;
  }
  // The newest slot that is actually on screen wins.
  let slot: HTMLElement | undefined;
  let r: DOMRect | undefined;
  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i];
    if (s.offsetParent === null) continue;
    const b = s.getBoundingClientRect();
    if (b.width > 0 && b.height > 0) {
      slot = s;
      r = b;
      break;
    }
  }
  // Only touch the layer when something actually changed.
  const key = slot && r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}` : `mini:${playingNow}`;
  if (key !== lastPlace) {
    lastPlace = key;
    host.style.display = 'block';
    if (slot && r) {
      let radius = radii.get(slot);
      if (radius === undefined) {
        radius = getComputedStyle(slot).borderRadius;
        radii.set(slot, radius);
      }
      Object.assign(host.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: radius });
      host.classList.remove('mini');
    } else {
      Object.assign(host.style, { left: '', top: '', width: '', height: '', borderRadius: '' });
      host.classList.add('mini');
      if (!playingNow) host.style.display = 'none';
    }
  }
  if (performance.now() < burstUntil) frame = requestAnimationFrame(place);
}

/**
 * About to start a video: make the layer visible right now. A YouTube player that is hidden
 * (display: none, e.g. paused with no slot on screen) loads the video but doesn't start it.
 */
export function revealForPlay() {
  playingNow = true;
  if (!host || !shown) return;
  if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  lastPlace = '';
  place();
}

/** The page's layout just changed (a panel pinned, another view): follow the slots for a moment. */
export function followSlots(ms = 500) {
  schedule(ms);
}

/** Place the layer on the next frame, and keep following for `ms` (while things animate). */
function schedule(ms = 0) {
  burstUntil = Math.max(burstUntil, performance.now() + ms);
  if (!frame) frame = requestAnimationFrame(place);
}

// ---------- YouTube's own captions ----------
// Our lyrics are the subtitles; YouTube's captions on top would be a second set (often a
// translation), so they're switched off while ours are shown.
let captionsOff = false;
function applyCaptions(p: YT.Player) {
  const anyP = p as unknown as { unloadModule?: (m: string) => void; loadModule?: (m: string) => void };
  try {
    if (captionsOff) {
      anyP.unloadModule?.('captions');
      anyP.unloadModule?.('cc');
    } else anyP.loadModule?.('captions');
  } catch {
    /* not supported by this player version */
  }
}
export function setYouTubeCaptions(on: boolean) {
  if (captionsOff === !on) return;
  captionsOff = !on;
  for (const p of players) if (p) applyCaptions(p);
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

/** Events from the standby player (while it gets the next song ready); the one on screen reports to setVideoEvents. */
let standbyEvents: VideoEvents = { onState: () => {}, onError: () => {} };
export function setStandbyEvents(e: VideoEvents) {
  standbyEvents = e;
}

/** The player on screen. */
export function getPlayer(): Promise<YT.Player> {
  return makePlayer(active);
}

/** The other player, for getting the next song ready to crossfade into. */
export function getStandby(): Promise<YT.Player> {
  return makePlayer(1 - active);
}

/**
 * The standby player becomes the one on screen, its video fading in over `seconds` on top of the
 * old one (which the caller fades out and stops). Returns the player that just left the screen.
 */
export function swapPlayers(seconds: number): YT.Player | null {
  ensureHost();
  const incoming = layers[1 - active];
  const outgoing = layers[active];
  Object.assign(incoming.style, { transition: 'none', opacity: '0', zIndex: '2' });
  outgoing.style.zIndex = '1';
  void incoming.offsetWidth; // start the fade from 0
  Object.assign(incoming.style, { transition: `opacity ${Math.max(0.2, seconds)}s linear`, opacity: '1' });
  const old = players[active];
  active = 1 - active;
  return old;
}

/** Ends a crossfade early: only the player on screen shows. */
export function settleLayers() {
  layers.forEach((l, i) => Object.assign(l.style, { transition: 'none', opacity: i === active ? '1' : '0', zIndex: i === active ? '2' : '1' }));
}

function makePlayer(i: number): Promise<YT.Player> {
  const ready = players[i];
  if (ready) return Promise.resolve(ready);
  const pending = promises[i];
  if (pending) return pending;
  ensureHost();
  const mount = layers[i].firstElementChild as HTMLElement;
  const made = loadYouTubeApi().then(
    (YTApi) =>
      new Promise<YT.Player>((resolve) => {
        const p = new YTApi.Player(mount, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              players[i] = p;
              resolve(p);
            },
            onStateChange: (e) => {
              const s = Number(e.data);
              // Each new video brings its captions back: switch them off again (buffering / playing).
              if (captionsOff && (s === 1 || s === 3)) applyCaptions(p);
              (i === active ? events : standbyEvents).onState(s);
            },
            onError: (e) => (i === active ? events : standbyEvents).onError(Number(e.data)),
          },
        });
      }),
  );
  promises[i] = made;
  return made;
}
