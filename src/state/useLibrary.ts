import { useCallback, useEffect, useMemo, useState } from 'react';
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

function load(): Playlist[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Playlist[];
    // Older versions saved { name: tracks } under asm:player:lists.
    const old = JSON.parse(localStorage.getItem('asm:player:lists') ?? '{}') as Record<string, Track[]>;
    return Object.entries(old).map(([name, tracks], i) => ({ id: `pl:old${i}`, name, tracks, createdAt: Date.now() - i }));
  } catch {
    return [];
  }
}

/** Your playlists (Spotify's "Your Library"). Kept in localStorage. */
export function useLibrary() {
  const [playlists, setPlaylists] = useState<Playlist[]>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(playlists.map((p) => ({ ...p, tracks: p.tracks.filter(keepable) }))));
    } catch {
      /* full or blocked */
    }
  }, [playlists]);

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

  /** When a Spotify song gets matched to a YouTube video, remember that in every playlist holding it. */
  const updateTrack = useCallback((track: Track) => {
    setPlaylists((l) => l.map((p) => (p.tracks.some((t) => t.id === track.id) ? { ...p, tracks: p.tracks.map((t) => (t.id === track.id ? track : t)) } : p)));
  }, []);

  return useMemo(
    () => ({ playlists, create, rename, remove, addTracks, removeTrack, moveTrack, updateTrack }),
    [playlists, create, rename, remove, addTracks, removeTrack, moveTrack, updateTrack],
  );
}

export type Library = ReturnType<typeof useLibrary>;
