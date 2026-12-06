import { useCallback, useMemo } from 'react';
import { usePersistentState } from '../lib/storage';
import type { Track } from './usePlayer';

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  /** Imported from Spotify: the original's cover and owner. */
  cover?: string | null;
  owner?: string;
  source?: 'spotify';
  createdAt: number;
}

const KEY = 'asm:player:playlists';
const keepable = (t: Track) => !t.url.startsWith('blob:');
const newId = () => `pl:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Nothing saved under KEY yet: older versions saved { name: tracks } under asm:player:lists. */
function load(): Playlist[] {
  try {
    const old = JSON.parse(localStorage.getItem('asm:player:lists') ?? '{}') as Record<string, Track[]>;
    return Object.entries(old).map(([name, tracks], i) => ({ id: `pl:old${i}`, name, tracks, createdAt: Date.now() - i }));
  } catch {
    return [];
  }
}

/** Local files only work in this session on this device, so they aren't saved (or synced). */
const saveable = (l: Playlist[]) => l.map((p) => ({ ...p, tracks: p.tracks.filter(keepable) }));

/** Your playlists (Spotify's "Your Library"). Kept in localStorage and synced between devices. */
export function useLibrary() {
  const [playlists, setPlaylists] = usePersistentState<Playlist[]>(KEY, load, saveable);

  const create = useCallback((name: string, tracks: Track[] = [], extra: Partial<Playlist> = {}) => {
    const p: Playlist = { id: newId(), name: name.trim() || 'Playlist', tracks, createdAt: Date.now(), ...extra };
    setPlaylists((l) => [p, ...l]);
    return p;
  }, []);

  const rename = useCallback((id: string, name: string) => {
    if (name.trim()) setPlaylists((l) => l.map((p) => (p.id === id ? { ...p, name: name.trim() } : p)));
  }, []);

  const remove = useCallback((id: string) => setPlaylists((l) => l.filter((p) => p.id !== id)), []);

  const addTracks = useCallback((id: string, tracks: Track[]) => {
    setPlaylists((l) =>
      l.map((p) => (p.id === id ? { ...p, tracks: [...p.tracks, ...tracks.filter((t) => !p.tracks.some((x) => x.id === t.id))] } : p)),
    );
  }, []);

  /** Puts a deleted playlist back where it was (Undo). */
  const restore = useCallback((p: Playlist, at: number) => {
    setPlaylists((l) => (l.some((o) => o.id === p.id) ? l : [...l.slice(0, at), p, ...l.slice(at)]));
  }, []);

  const setTracks = useCallback((id: string, tracks: Track[]) => {
    setPlaylists((l) => l.map((p) => (p.id === id ? { ...p, tracks } : p)));
  }, []);

  const removeTrack = useCallback((id: string, trackId: string) => {
    setPlaylists((l) => l.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p)));
  }, []);

  const moveTrack = useCallback((id: string, from: number, to: number) => {
    setPlaylists((l) =>
      l.map((p) => {
        if (p.id !== id || from === to) return p;
        const tracks = [...p.tracks];
        const [t] = tracks.splice(from, 1);
        tracks.splice(to, 0, t);
        return { ...p, tracks };
      }),
    );
  }, []);

  /** Drag a playlist to another place in Your Library. */
  const movePlaylist = useCallback((from: number, to: number) => {
    setPlaylists((l) => {
      if (from === to || from < 0 || to < 0 || from >= l.length || to >= l.length) return l;
      const next = [...l];
      const [p] = next.splice(from, 1);
      next.splice(to, 0, p);
      return next;
    });
  }, []);

  /** When a Spotify song gets matched to a YouTube video, remember that in every playlist holding it. */
  const updateTrack = useCallback((track: Track) => {
    setPlaylists((l) => l.map((p) => (p.tracks.some((t) => t.id === track.id) ? { ...p, tracks: p.tracks.map((t) => (t.id === track.id ? track : t)) } : p)));
  }, []);

  return useMemo(
    () => ({ playlists, create, rename, remove, restore, setTracks, addTracks, removeTrack, moveTrack, movePlaylist, updateTrack }),
    [playlists, create, rename, remove, restore, setTracks, addTracks, removeTrack, moveTrack, movePlaylist, updateTrack],
  );
}

export type Library = ReturnType<typeof useLibrary>;
