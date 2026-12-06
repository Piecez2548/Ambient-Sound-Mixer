// "Made for you" on Home (Daily Mixes and friends, from lib/mixes) and Blend: sending your taste
// as a link, and opening a friend's (lib/blend).
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Send, Users } from 'lucide-react';
import { blendMatch, blendTracks, buildBlendUrl, myTaste, sharedArtists, tasteIsEmpty, type Taste } from '../../lib/blend';
import { buildMixes, cachedMixes, quickMixes, saveMixes, type Mix } from '../../lib/mixes';
import { playKey, readStats } from '../../lib/stats';
import { storage } from '../../lib/storage';
import { avoidKeys, type TasteInput } from '../../lib/taste';
import type { Player } from '../../state/usePlayer';
import type { Library } from '../../state/useLibrary';
import { Modal } from '../Modal';
import { Card, Mosaic, useText } from './common';
import type { View } from './pages';
import { ShareLinkDialog } from './shareDialogs';

const NAME_KEY = 'asm:player:blendName';
const PREVIEW = 6;

/** What lib/taste and lib/mixes work from, and the songs to leave out. */
export function useTaste(player: Player, library: Library) {
  const input = useMemo<TasteInput>(
    () => ({ stats: readStats(), liked: player.likedTracks, history: player.history, playlists: library.playlists }),
    [player.likedTracks, player.history, library.playlists],
  );
  const avoid = useMemo(() => new Set(avoidKeys(player.hidden, input.stats)), [player.hidden, input.stats]);
  return { input, avoid };
}

/** One build at a time, even if Home is opened twice while it runs. */
let building: Promise<Mix[]> | null = null;

export function MadeForYou({ player, library, open, onBlend }: { player: Player; library: Library; open: (v: View) => void; onBlend: () => void }) {
  const x = useText();
  const { input, avoid } = useTaste(player, library);
  const quick = useMemo(() => quickMixes(input, avoid), [input, avoid]);
  const [built, setBuilt] = useState<Mix[] | null>(() => cachedMixes(input));
  useEffect(() => {
    if (built) return;
    let live = true;
    building ??= buildMixes(input, avoid)
      .then((m) => (saveMixes(input, m), m))
      .finally(() => (building = null));
    building.then((m) => live && setBuilt(m)).catch(() => live && setBuilt([]));
    return () => {
      live = false;
    };
    // Built once a day: songs played meanwhile don't start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built]);

  // A song hidden since the mixes were made leaves them straight away.
  const mixes = [...(built ?? []), ...quick]
    .map((m) => ({ ...m, tracks: m.tracks.filter((t) => !avoid.has(`play:${playKey(t)}`)) }))
    .filter((m) => m.tracks.length > 0);
  const title = (m: Mix) =>
    m.kind === 'daily' ? x.dailyMix.replace('{n}', String(m.n ?? 1)) : m.kind === 'discover' ? x.mixDiscover : m.kind === 'repeat' ? x.mixRepeat : x.mixRediscover;
  const sub = (m: Mix) => (m.artists.length ? x.andMoreArtists.replace('{a}', m.artists.slice(0, 2).join(', ')) : '');

  return (
    <section className="home-row made-for-you">
      <header>
        <h3>{x.madeForYou}</h3>
        <span className="ms-totals">{built === null && mixes.length > 0 ? x.mixesBuilding : x.madeNote}</span>
      </header>
      {built === null && mixes.length === 0 && <p className="hint">{x.mixesBuilding}</p>}
      <div className="card-row">
        {mixes.map((m) => (
          <Card
            key={m.id}
            title={title(m)}
            sub={sub(m)}
            art={
              <div className={`mix-art mix-${m.kind}`}>
                <Mosaic tracks={m.tracks} className="card-cover" />
                <span className="mix-tag">{title(m)}</span>
              </div>
            }
            onOpen={() => open({ kind: 'list', title: title(m), note: sub(m), tracks: m.tracks })}
            onPlay={() => player.playList(m.tracks)}
          />
        ))}
        <Card
          title={x.blendInvite}
          sub={x.blendNote}
          art={
            <div className="cover card-cover blend-art">
              <Users size={40} />
              <span>{x.blend}</span>
            </div>
          }
          onOpen={onBlend}
        />
      </div>
    </section>
  );
}

/** Asks your name, then shows the link that carries your taste. */
export function BlendInviteDialog({ player, library, onClose }: { player: Player; library: Library; onClose: () => void }) {
  const x = useText();
  const { input, avoid } = useTaste(player, library);
  const [name, setName] = useState(() => storage.get<string>(NAME_KEY) ?? '');
  const [url, setUrl] = useState<string | null>(null);
  const taste = useMemo(() => myTaste(name, input, avoid), [name, input, avoid]);
  const empty = tasteIsEmpty(taste);
  const make = async (e: FormEvent) => {
    e.preventDefault();
    storage.set(NAME_KEY, name.trim());
    setUrl(await buildBlendUrl(taste));
  };
  if (url) return <ShareLinkDialog heading={x.blendLinkTitle} title={x.blend} url={url} note={x.blendLinkNote} onClose={onClose} />;
  return (
    <Modal title={x.blendInvite} subtitle={x.blendNote} onClose={onClose}>
      {empty ? (
        <p className="hint">{x.blendNotEnough}</p>
      ) : (
        <form className="blend-invite" onSubmit={make}>
          <label className="field">
            <span>{x.blendYourName}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus autoComplete="nickname" />
          </label>
          <button type="submit" className="btn-primary">
            <Send size={16} /> {x.blendMakeLink}
          </button>
        </form>
      )}
    </Modal>
  );
}

/** A friend's Blend link: how well your taste matches, and the playlist of both. */
export function BlendDialog({
  theirs,
  player,
  library,
  onSaved,
  onSendBack,
  onClose,
}: {
  theirs: Taste;
  player: Player;
  library: Library;
  onSaved: (id: string) => void;
  onSendBack: () => void;
  onClose: () => void;
}) {
  const x = useText();
  const { input, avoid } = useTaste(player, library);
  const myName = storage.get<string>(NAME_KEY) ?? '';
  const mine = useMemo(() => myTaste(myName, input, avoid), [myName, input, avoid]);
  const tracks = useMemo(() => blendTracks(mine, theirs), [mine, theirs]);
  const match = blendMatch(mine, theirs);
  const shared = sharedArtists(mine, theirs);
  const friend = theirs.name || x.aFriend;
  const listName = x.blendName.replace('{a}', friend).replace('{b}', myName || x.you);
  const more = tracks.length - PREVIEW;
  return (
    <Modal title={x.blendWith.replace('{name}', friend)} onClose={onClose}>
      <div className="import-dialog blend-dialog">
        <div className="import-head">
          <Mosaic tracks={tracks} className="import-art" />
          <div>
            <div className="blend-match" style={{ ['--p' as string]: `${match}%` }}>
              <b>{x.blendMatch.replace('{p}', String(match))}</b>
              <i aria-hidden="true" />
            </div>
            <p className="hint">{x.songsCount.replace('{n}', String(tracks.length))}</p>
          </div>
        </div>
        <div>
          <h4 className="blend-h">{x.blendShared}</h4>
          {shared.length ? (
            <div className="blend-artists">
              {shared.map((a) => (
                <span key={a}>{a}</span>
              ))}
            </div>
          ) : (
            <p className="hint">{x.blendNoShared}</p>
          )}
        </div>
        {tasteIsEmpty(mine) && <p className="hint">{x.blendOnlyTheirs}</p>}
        <ol className="import-list">
          {tracks.slice(0, PREVIEW).map((t) => (
            <li key={t.id}>
              <b>{t.title}</b>
              <span>{t.artist}</span>
            </li>
          ))}
        </ol>
        {more > 0 && <p className="hint">{x.andMore.replace('{n}', String(more))}</p>}
        <div className="import-actions">
          <button type="button" className="btn-outline" onClick={onSendBack}>
            <Send size={15} /> {x.blendSendBack}
          </button>
          <button type="button" className="btn-outline" onClick={() => (player.playList(tracks), onClose())} disabled={!tracks.length}>
            {x.play}
          </button>
          <button
            type="button"
            className="btn-primary"
            autoFocus
            disabled={!tracks.length}
            onClick={() => onSaved(library.create(listName, tracks).id)}
          >
            {x.blendSave}
          </button>
        </div>
      </div>
    </Modal>
  );
}
