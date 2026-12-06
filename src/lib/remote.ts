// Phone remote: control the music on this computer from a phone, through a QR code.
//
// The computer opens a "room" with a random secret and shows it as a link. Both sides derive an id
// and an AES key from the secret (like sync, with different salts), so the server (api/remote.ts)
// only stores an id and ciphertext. The computer posts what's playing and picks up button presses;
// the phone polls what's playing and posts button presses.
import { useSyncExternalStore } from 'react';
import { SYNC_SITE, decrypt, encrypt, generateCode, hex, normalizeCode, sha256, type Keys } from './sync';

const PROD_API = 'https://ambient-sound-mixer-lake.vercel.app/api/remote';
const API =
  (import.meta.env?.VITE_REMOTE_API as string | undefined) ??
  (typeof location !== 'undefined' && location.hostname.endsWith('.vercel.app') ? '/api/remote' : PROD_API);

export interface RemoteTrack {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
}
export interface RemoteState {
  track: RemoteTrack | null;
  playing: boolean;
  /** Seconds into the song, and when that was true (ms), so the phone can count on. */
  time: number;
  at: number;
  duration: number;
  volume: number;
  liked: boolean;
  /** The next few songs, with their place in the queue. */
  next: (RemoteTrack & { index: number })[];
}
export type RemoteCmd =
  | { c: 'toggle' }
  | { c: 'next' }
  | { c: 'prev' }
  | { c: 'like' }
  | { c: 'seek'; s: number }
  | { c: 'volume'; v: number }
  | { c: 'play'; i: number };

export class RemoteError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export async function remoteKeys(code: string): Promise<Keys> {
  const id = hex(await sha256(`ambient-sound-mixer:remote-id:${code}`));
  const raw = await sha256(`ambient-sound-mixer:remote-key:${code}`);
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { id, key };
}

export const remoteLink = (code: string) => `${SYNC_SITE}#remote=${code}`;
/** The secret in a "#remote=…" link, or null. */
export function remoteCodeFromHash(hash: string): string | null {
  const m = hash.match(/[#&]remote=([^&]+)/);
  return m ? normalizeCode(decodeURIComponent(m[1])) : null;
}

async function call(method: string, body?: unknown, query = ''): Promise<any> {
  let res: Response;
  try {
    res = await fetch(API + query, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new RemoteError('offline');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new RemoteError(data?.reason ?? data?.error ?? `HTTP ${res.status}`, res.status);
  return data;
}

const isCmd = (c: any): c is RemoteCmd =>
  c &&
  (['toggle', 'next', 'prev', 'like'].includes(c.c) ||
    (c.c === 'seek' && Number.isFinite(c.s)) ||
    (c.c === 'volume' && Number.isFinite(c.v)) ||
    (c.c === 'play' && Number.isInteger(c.i)));

// ---------- The computer ----------
const FAST = 1000; // while a phone is looking
const SLOW = 4000; // otherwise
const PHONE_GONE = 30_000;
const IDLE_STOP = 30 * 60_000; // no phone for this long: close the room

export interface HostStatus {
  code: string | null;
  /** When a phone last looked (ms), 0 = not yet. */
  seen: number;
  error: string | null;
}

let status: HostStatus = { code: null, seen: 0, error: null };
const subs = new Set<() => void>();
const setStatus = (patch: Partial<HostStatus>) => {
  status = { ...status, ...patch };
  subs.forEach((f) => f());
};
export const useRemoteStatus = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => status,
  );

interface Host {
  keys: Keys;
  timer: ReturnType<typeof setTimeout> | null;
  busy: boolean;
  again: boolean;
  started: number;
}
let host: Host | null = null;
let getState: () => RemoteState = () => ({ track: null, playing: false, time: 0, at: Date.now(), duration: 0, volume: 0, liked: false, next: [] });
let onCmd: (cmd: RemoteCmd) => void = () => {};

/** What the player wires in: how to read what's playing, and what to do with a button press. */
export function connectPlayer(state: () => RemoteState, cmd: (c: RemoteCmd) => void) {
  getState = state;
  onCmd = cmd;
}

async function tick() {
  const h = host;
  if (!h) return;
  if (h.busy) {
    h.again = true;
    return;
  }
  h.busy = true;
  if (h.timer) clearTimeout(h.timer);
  h.timer = null;
  try {
    const blob = await encrypt(h.keys, getState());
    const res = await call('POST', { id: h.keys.id, state: blob });
    if (host !== h) return;
    const seen = Number(res.seen) || 0;
    if (seen !== status.seen || status.error) setStatus({ seen, error: null });
    for (const c of (res.cmds as string[]) ?? []) {
      try {
        const cmd = await decrypt<RemoteCmd>(h.keys, c);
        if (isCmd(cmd)) onCmd(cmd);
      } catch {
        /* not ours */
      }
    }
  } catch (e) {
    if (host === h) setStatus({ error: (e as Error).message });
  } finally {
    h.busy = false;
  }
  if (host !== h) return;
  const lastPhone = Math.max(status.seen, h.started);
  if (Date.now() - lastPhone > IDLE_STOP) {
    void stopRemote();
    return;
  }
  const near = status.seen && Date.now() - status.seen < PHONE_GONE;
  if (h.again) {
    h.again = false;
    h.timer = setTimeout(tick, 150);
  } else h.timer = setTimeout(tick, near ? FAST : SLOW);
}

/** Opens a room (or returns the open one) and starts sending what's playing. */
export async function startRemote(): Promise<string> {
  if (host && status.code) return status.code;
  const code = generateCode();
  host = { keys: await remoteKeys(code), timer: null, busy: false, again: false, started: Date.now() };
  setStatus({ code, seen: 0, error: null });
  void tick();
  return code;
}

/** Something changed (play/pause, next song…): tell the phone soon instead of at the next poll. */
export function remoteChanged() {
  if (!host || !status.seen || Date.now() - status.seen > PHONE_GONE) return;
  if (host.busy) host.again = true;
  else {
    if (host.timer) clearTimeout(host.timer);
    host.timer = setTimeout(tick, 100);
  }
}

export async function stopRemote() {
  const h = host;
  host = null;
  setStatus({ code: null, seen: 0, error: null });
  if (!h) return;
  if (h.timer) clearTimeout(h.timer);
  await call('DELETE', undefined, `?id=${h.keys.id}`).catch(() => {});
}

// ---------- The phone ----------
export class RemoteClient {
  private constructor(private keys: Keys) {}
  static async open(code: string) {
    return new RemoteClient(await remoteKeys(code));
  }
  /** What's playing, or null when the computer closed the room. */
  async get(): Promise<RemoteState | null> {
    try {
      const res = await call('GET', undefined, `?id=${this.keys.id}`);
      return await decrypt<RemoteState>(this.keys, res.state);
    } catch (e) {
      if (e instanceof RemoteError && e.status === 404) return null;
      throw e;
    }
  }
  /** Sends a button press. False when the room is gone. */
  async send(cmd: RemoteCmd): Promise<boolean> {
    try {
      await call('PUT', { id: this.keys.id, cmd: await encrypt(this.keys, cmd) });
      return true;
    } catch (e) {
      if (e instanceof RemoteError && e.status === 404) return false;
      throw e;
    }
  }
}
