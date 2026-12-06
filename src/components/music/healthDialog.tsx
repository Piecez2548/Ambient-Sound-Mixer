// "Check for songs that can't play": asks the server which of a playlist's videos were removed,
// made private or had playing in other apps turned off, finds another video of each song, and fixes
// the playlist in one go (with Undo, see PlaylistPage).
import { useEffect, useState } from 'react';
import { checkVideos, findReplacement } from '../../lib/music';
import type { Track } from '../../state/usePlayer';
import { Modal } from '../Modal';
import { useText } from './common';

export type Fixes = Map<string, Track | null>;

/** The list with each broken song swapped for its new video, or (with `dropMissing`) left out. */
export function applyFixes(tracks: Track[], fixes: Fixes, dropMissing: boolean): Track[] {
  return tracks.flatMap((t) => {
    if (!fixes.has(t.id)) return [t];
    const f = fixes.get(t.id);
    return f ? [f] : dropMissing ? [] : [t];
  });
}

export function HealthDialog({ title, tracks, onApply, onClose }: { title: string; tracks: Track[]; onApply: (fixes: Fixes, dropMissing: boolean) => void; onClose: () => void }) {
  const x = useText();
  const [phase, setPhase] = useState<'checking' | 'finding' | 'done' | 'error'>('checking');
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [broken, setBroken] = useState<Track[]>([]);
  const [fixes, setFixes] = useState<Fixes>(new Map());
  const [error, setError] = useState('');
  const [dropMissing, setDropMissing] = useState(false);
  const withVideo = tracks.filter((t) => t.videoId);
  const later = tracks.length - withVideo.length;

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const bad = await checkVideos(
          withVideo.map((t) => t.videoId!),
          (d, n) => live && setProgress([d, n]),
        );
        if (!live) return;
        const list = withVideo.filter((t) => bad.has(t.videoId!));
        setBroken(list);
        if (!list.length) return setPhase('done');
        setPhase('finding');
        for (const t of list) {
          const found = await findReplacement(t);
          if (!live) return;
          setFixes((m) => new Map(m).set(t.id, found));
        }
        setPhase('done');
      } catch (e) {
        if (!live) return;
        setError((e as Error).message);
        setPhase('error');
      }
    })();
    return () => {
      live = false;
    };
    // Checks the list as it was when the dialog opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = [...fixes.values()].filter(Boolean).length;
  const missing = broken.length - found;
  const changes = found + (dropMissing ? missing : 0);

  return (
    <Modal title={x.healthTitle} subtitle={title} onClose={onClose}>
      <div className="health-dialog">
        {phase === 'checking' && (
          <p className="hint" role="status">
            {x.healthChecking.replace('{d}', String(progress[0])).replace('{n}', String(progress[1] || withVideo.length))}
          </p>
        )}
        {phase === 'error' && <p className="hint health-error">{x.healthError.replace('{e}', error)}</p>}
        {phase !== 'checking' && phase !== 'error' && broken.length === 0 && <p className="health-ok">{x.healthAllGood.replace('{n}', String(withVideo.length))}</p>}
        {broken.length > 0 && (
          <>
            <p>{x.healthFound.replace('{n}', String(broken.length))}</p>
            {phase === 'finding' && (
              <p className="hint" role="status">
                {x.healthFinding.replace('{n}', String(broken.length))}
              </p>
            )}
            <ol className="import-list health-list">
              {broken.map((t) => {
                const f = fixes.get(t.id);
                return (
                  <li key={t.id}>
                    <b>{t.title}</b>
                    <span>{t.artist}</span>
                    <em className={f ? 'ok' : f === null ? 'none' : ''}>{f ? x.healthNew : f === null ? x.healthNone : '…'}</em>
                  </li>
                );
              })}
            </ol>
            {phase === 'done' && missing > 0 && (
              <label className="health-drop">
                <input type="checkbox" checked={dropMissing} onChange={(e) => setDropMissing(e.target.checked)} /> {x.healthRemoveMissing}
              </label>
            )}
          </>
        )}
        {later > 0 && <p className="hint fine">{x.healthLater}</p>}
        <div className="import-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            {x.close}
          </button>
          {broken.length > 0 && (
            <button type="button" className="btn-primary" disabled={phase !== 'done' || changes === 0} onClick={() => onApply(fixes, dropMissing)}>
              {x.healthFix.replace('{n}', String(changes))}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
