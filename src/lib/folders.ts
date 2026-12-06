// "Music on this computer" (Windows app only): folders you picked, remembered on this computer
// (not synced, the paths mean nothing elsewhere) and rescanned each time the app opens. Their songs
// play from disk through Tauri's asset protocol, in the same <audio> element as other files.
import { useSyncExternalStore } from 'react';
import type { Track } from '../state/usePlayer';
import { storage } from './storage';

const KEY = 'asm:music:folders';

export interface MusicFile {
  path: string;
  name: string;
  folder: string;
  size: number;
}
interface FolderApi {
  pickMusicFolder(): Promise<string | null>;
  scanMusicFolder(path: string): Promise<MusicFile[]>;
  fileUrl(path: string): string;
}
const api = (): FolderApi | null => {
  const a = (globalThis as any).window?.ambient;
  return a?.scanMusicFolder ? (a as FolderApi) : null;
};
export const foldersSupported = () => api() !== null;

/** "01. Artist - Title" → { artist, title }. No " - " → the whole name is the title. */
export function parseSongName(name: string): { title: string; artist: string } {
  const clean = name
    .replace(/_/g, ' ')
    .replace(/^\s*\d{1,3}\s*(?:[.)\-–]\s*|\s+)(?=\S)/, '') // track number
    .replace(/\s+/g, ' ')
    .trim();
  const m = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { title: clean || name, artist: '' };
}

export function fileTrack(f: MusicFile, url: string, unknownArtist: string): Track {
  const { title, artist } = parseSongName(f.name);
  return { id: `file:${f.path}`, title, artist: artist || f.folder.split(/[\\/]/).pop() || unknownArtist, cover: null, url, source: 'File' };
}

export interface Folder {
  path: string;
  name: string;
  tracks: Track[];
  scanning: boolean;
  error?: string;
}
interface State {
  folders: Folder[];
}

let state: State = { folders: [] };
let started = false;
const subs = new Set<() => void>();
const set = (next: State) => {
  state = next;
  subs.forEach((f) => f());
};
const update = (path: string, patch: Partial<Folder>) =>
  set({ folders: state.folders.map((f) => (f.path === path ? { ...f, ...patch } : f)) });
const save = () => storage.set(KEY, state.folders.map((f) => f.path));
const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

let unknownArtist = 'Local file';
export const setUnknownArtist = (s: string) => (unknownArtist = s);

export async function rescan(path: string) {
  const a = api();
  if (!a) return;
  update(path, { scanning: true, error: undefined });
  try {
    const files = await a.scanMusicFolder(path);
    update(path, { scanning: false, tracks: files.map((f) => fileTrack(f, a.fileUrl(f.path), unknownArtist)) });
  } catch (e) {
    update(path, { scanning: false, error: String((e as Error)?.message ?? e) });
  }
}

/** Rescans the remembered folders (once), so their songs can play straight away. */
export function start() {
  if (started || !api()) return;
  started = true;
  const paths = storage.get<string[]>(KEY) ?? [];
  set({ folders: paths.map((path) => ({ path, name: baseName(path), tracks: [], scanning: true })) });
  for (const p of paths) void rescan(p);
}

/** Asks for a folder and adds it. Returns false when cancelled. */
export async function addFolder(): Promise<boolean> {
  const a = api();
  if (!a) return false;
  const path = await a.pickMusicFolder();
  if (!path) return false;
  if (!state.folders.some((f) => f.path.toLowerCase() === path.toLowerCase())) {
    set({ folders: [...state.folders, { path, name: baseName(path), tracks: [], scanning: true }] });
    save();
  }
  await rescan(path);
  return true;
}

export function removeFolder(path: string) {
  set({ folders: state.folders.filter((f) => f.path !== path) });
  save();
}

export function useFolders(): Folder[] {
  start();
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state.folders,
  );
}
