// Your listening recap: a month (this one or a past one) or a whole year, from lib/stats, with an
// image to share.
import { useMemo, useState } from 'react';
import { ListMusic, Play, Share2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { combine, readArchive, readStats, summarize, type MonthSummary } from '../../lib/stats';
import type { Player } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { Cover, useText, type Text } from './common';
import type { View } from './pages';

interface Period {
  id: string;
  label: string;
  s: MonthSummary;
}

type Persona = 'loyal' | 'explorer' | 'repeat' | 'mixed';

/** Hours of the day in four parts: night (0–5), morning, afternoon, evening. */
export function peakPart(hours: number[]) {
  const parts = [0, 0, 0, 0];
  hours.forEach((n, h) => (parts[Math.floor(h / 6)] += n));
  const max = Math.max(...parts);
  return max > 0 ? parts.indexOf(max) : -1;
}

/** What kind of listener the period shows. */
export function persona(s: MonthSummary): { kind: Persona; a?: string; p?: number; t?: string; n: number } {
  const artists = s.artistCount ?? s.artists.length;
  const top = s.artists[0];
  const song = s.songs[0];
  if (top && s.plays >= 10 && top.count / s.plays >= 0.3) return { kind: 'loyal', a: top.name, p: Math.round((top.count / s.plays) * 100), n: artists };
  if (song && song.count >= 10 && song.count / s.plays >= 0.15) return { kind: 'repeat', t: song.title, n: song.count };
  if (artists >= 15) return { kind: 'explorer', n: artists };
  return { kind: 'mixed', n: artists };
}

function personaText(x: Text, s: MonthSummary) {
  const p = persona(s);
  const [title, desc] = x.recapTypes[p.kind];
  return [title, desc.replace('{a}', p.a ?? '').replace('{p}', String(p.p ?? 0)).replace('{t}', p.t ?? '').replace('{n}', String(p.n))] as const;
}

export function RecapPage({ player, library, open }: { player: Player; library: Library; open: (v: View) => void }) {
  const x = useText();
  const { locale } = useI18n();
  const periods = useMemo<Period[]>(() => {
    const now = summarize(readStats());
    const past = readArchive();
    const monthName = (m: string) => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    const list: Period[] = [{ id: 'now', label: x.recapThisMonth, s: now }, ...past.map((m) => ({ id: m.month, label: monthName(m.month), s: m }))];
    const all = [now, ...past];
    for (const y of [...new Set(all.filter((m) => m.plays > 0).map((m) => m.month.slice(0, 4)))]) {
      const months = all.filter((m) => m.month.startsWith(y) && m.plays > 0);
      if (months.length < 2) continue;
      const yearName = new Date(+y, 0, 1).toLocaleDateString(locale, { year: 'numeric' });
      list.push({ id: `y${y}`, label: x.recapYear.replace('{y}', yearName), s: combine(months, y) });
    }
    return list;
  }, [locale, x]);
  const [id, setId] = useState('now');
  const [status, setStatus] = useState('');
  const period = periods.find((p) => p.id === id) ?? periods[0];
  const s = period.s;
  const minutes = Math.round(s.seconds / 60);
  const peak = peakPart(s.hours);
  const [kind, desc] = personaText(x, s);
  const top = s.songs.slice(0, 5);
  const tracks = s.songs.map((t) => t.track);
  const maxHour = Math.max(1, ...s.hours);

  const share = async () => {
    setStatus('');
    const blob = await drawRecap(x, period, locale);
    if (!blob) return;
    const name = `recap-${period.id === 'now' ? s.month : period.id}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `${x.recap} · ${period.label}` });
        return;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    setStatus(x.recapSaved);
  };

  return (
    <div className="page page-recap">
      <h1>{x.recap}</h1>
      <div className="recap-periods" role="tablist">
        {periods.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === period.id} className={`chip ${p.id === period.id ? 'active' : ''}`} onClick={() => setId(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      {s.plays === 0 ? (
        <p className="hint">{x.recapEmpty}</p>
      ) : (
        <>
          <div className="recap-hero">
            <div className="recap-persona">
              <small>{period.label}</small>
              <h2>{kind}</h2>
              <p>{desc}</p>
            </div>
            <div className="recap-numbers">
              <div>
                <b>{minutes.toLocaleString(locale)}</b>
                <small>{x.recapMinutes}</small>
              </div>
              <div>
                <b>{s.plays.toLocaleString(locale)}</b>
                <small>{x.recapPlays}</small>
              </div>
              <div>
                <b>{s.days.toLocaleString(locale)}</b>
                <small>{x.recapDays}</small>
              </div>
              <div>
                <b>{(s.artistCount ?? s.artists.length).toLocaleString(locale)}</b>
                <small>{x.recapArtistsN}</small>
              </div>
            </div>
          </div>
          <div className="recap-actions">
            <button className="pill-btn primary" onClick={() => player.playList(tracks)}>
              <Play size={14} /> {x.recapPlayTop}
            </button>
            <button className="pill-btn" onClick={() => open({ kind: 'playlist', id: library.create(x.recapTopName.replace('{p}', period.label), tracks).id })}>
              <ListMusic size={14} /> {x.recapSaveTop}
            </button>
            <button className="pill-btn" onClick={() => void share()}>
              <Share2 size={14} /> {x.recapShare}
            </button>
            <span className="hint" role="status">
              {status}
            </span>
          </div>
          <div className="ms-grid recap-grid">
            <div>
              <h4>{x.statsTopSongs}</h4>
              <ol className="ms-songs">
                {top.map((song, i) => (
                  <li key={`${song.title}|${song.artist}`}>
                    <button onClick={() => player.playTrack(song.track, tracks)}>
                      <span className="ms-rank">{i + 1}</span>
                      <Cover track={song.track} className="thumb" />
                      <span className="track-text">
                        <b>{song.title}</b>
                        <small>{song.artist}</small>
                      </span>
                      <span className="ms-count">{x.recapTimes.replace('{n}', String(song.count))}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h4>{x.statsTopArtists}</h4>
              <div className="ms-artists">
                {s.artists.slice(0, 5).map((a) => (
                  <button key={a.name} onClick={() => open({ kind: 'artist', name: a.name })}>
                    <b>{a.name}</b>
                    <small>{x.recapTimes.replace('{n}', String(a.count))}</small>
                  </button>
                ))}
              </div>
              {peak >= 0 && (
                <>
                  <h4 className="recap-peak-h">{x.recapPeak.replace('{h}', x.recapHours[peak])}</h4>
                  <div className="recap-hours" aria-hidden="true">
                    {s.hours.map((n, h) => (
                      <i key={h} className={Math.floor(h / 6) === peak ? 'peak' : ''} style={{ height: `${Math.max(4, (n / maxHour) * 100)}%` }} />
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}
      <p className="hint fine">{x.recapSince}</p>
    </div>
  );
}

const FONT = '"Segoe UI", "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';

/** The share image: text only (covers from other sites can't be drawn onto a canvas that is saved). */
function drawRecap(x: Text, period: Period, locale: string): Promise<Blob | null> {
  const s = period.s;
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return Promise.resolve(null);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#5b2bd6');
  bg.addColorStop(0.55, '#1d1640');
  bg.addColorStop(1, '#0a0b10');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const fit = (text: string, max: number) => {
    if (g.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t}…`;
  };
  const text = (t: string, x0: number, y: number, size: number, weight = 400, color = '#fff', max = W - 160) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.fillText(fit(t, max), x0, y);
  };
  const [kind, desc] = personaText(x, s);
  text(`${x.recap} · ${period.label}`, 80, 130, 40, 600, 'rgba(255,255,255,0.75)');
  text(kind, 80, 230, 84, 800);
  text(desc, 80, 295, 36, 400, 'rgba(255,255,255,0.8)');
  const nums: [string, string][] = [
    [Math.round(s.seconds / 60).toLocaleString(locale), x.recapMinutes],
    [s.plays.toLocaleString(locale), x.recapPlays],
    [s.days.toLocaleString(locale), x.recapDays],
    [(s.artistCount ?? s.artists.length).toLocaleString(locale), x.recapArtistsN],
  ];
  nums.forEach(([n, label], i) => {
    const x0 = 80 + (i % 2) * 460;
    const y = 430 + Math.floor(i / 2) * 150;
    text(n, x0, y, 76, 800, '#fff', 420);
    text(label, x0, y + 46, 30, 400, 'rgba(255,255,255,0.65)', 420);
  });
  text(x.statsTopSongs, 80, 790, 34, 700, 'rgba(255,255,255,0.7)', 440);
  s.songs.slice(0, 5).forEach((song, i) => {
    text(`${i + 1}  ${song.title}`, 80, 850 + i * 92, 34, 700, '#fff', 440);
    text(`    ${song.artist}`, 80, 890 + i * 92, 26, 400, 'rgba(255,255,255,0.6)', 440);
  });
  text(x.statsTopArtists, 580, 790, 34, 700, 'rgba(255,255,255,0.7)', 420);
  s.artists.slice(0, 5).forEach((a, i) => text(`${i + 1}  ${a.name}`, 580, 850 + i * 92, 34, 700, '#fff', 420));
  text('Ambient Sound Mixer', 80, H - 70, 28, 600, 'rgba(255,255,255,0.5)');
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}
