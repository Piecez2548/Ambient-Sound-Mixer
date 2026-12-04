// Audius: a free, ad-free music network with a public API (no key needed).
import type { Track } from '../state/usePlayer';

const API = 'https://api.audius.co/v1';
const APP = 'ambient_sound_mixer';

interface AudiusTrack {
  id: string;
  title: string;
  duration: number;
  is_streamable?: boolean;
  artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string } | null;
  user: { name: string };
}

function toTrack(a: AudiusTrack): Track {
  return {
    id: `audius:${a.id}`,
    title: a.title,
    artist: a.user.name,
    cover: a.artwork?.['480x480'] ?? a.artwork?.['150x150'] ?? null,
    url: `${API}/tracks/${a.id}/stream?app_name=${APP}`,
    duration: a.duration,
    source: 'Audius',
  };
}

async function get(path: string): Promise<Track[]> {
  const res = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}app_name=${APP}`);
  if (!res.ok) throw new Error(`audius ${res.status}`);
  const json = (await res.json()) as { data: AudiusTrack[] };
  return json.data.filter((t) => t.is_streamable !== false).map(toTrack);
}

export const audiusSearch = (q: string) => get(`/tracks/search?query=${encodeURIComponent(q)}&limit=30`);
export const audiusTrending = () => get('/tracks/trending?limit=30');
