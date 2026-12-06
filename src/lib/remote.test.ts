import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RemoteClient, connectPlayer, remoteCodeFromHash, remoteLink, startRemote, stopRemote, type RemoteCmd, type RemoteState } from './remote';

// An in-memory stand-in for api/remote.ts.
function fakeServer() {
  const rooms = new Map<string, { state: string; seen: number; cmds: string[] }>();
  const seenBodies: string[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body as string) : null;
    if (body) seenBodies.push(init.body as string);
    const id = body?.id ?? new URL(url).searchParams.get('id');
    const res = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    const room = rooms.get(id);
    if (method === 'POST') {
      const r = room ?? { state: '', seen: 0, cmds: [] };
      r.state = body.state;
      const cmds = r.cmds;
      r.cmds = [];
      rooms.set(id, r);
      return res({ seen: r.seen, cmds });
    }
    if (method === 'GET') {
      if (!room) return res({ error: 'Not found' }, 404);
      room.seen = Date.now();
      return res({ state: room.state });
    }
    if (method === 'PUT') {
      if (!room) return res({ error: 'Not found' }, 404);
      room.cmds.push(body.cmd);
      return res({ ok: true });
    }
    if (method === 'DELETE') {
      rooms.delete(id);
      return res({ deleted: true });
    }
    return res({}, 405);
  });
  return { rooms, fetchMock, seenBodies };
}

// WebCrypto finishes outside the fake clock: let it run.
const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};

/** Runs the clock forward until `done` (WebCrypto can be slow when tests run side by side). */
const until = async (done: () => boolean) => {
  for (let i = 0; i < 60 && !done(); i++) {
    await vi.advanceTimersByTimeAsync(500);
    await settle();
  }
};

const state = (over: Partial<RemoteState> = {}): RemoteState => ({
  track: { id: 'yt:1', title: 'Song One', artist: 'Artist', cover: null },
  playing: true,
  time: 12,
  at: Date.now(),
  duration: 200,
  volume: 60,
  liked: false,
  next: [{ id: 'yt:2', title: 'Song Two', artist: 'Artist', cover: null, index: 1 }],
  ...over,
});

describe('phone remote', () => {
  let server: ReturnType<typeof fakeServer>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    server = fakeServer();
    vi.stubGlobal('fetch', server.fetchMock);
  });
  afterEach(async () => {
    await stopRemote();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reads the code back from a link', () => {
    expect(remoteCodeFromHash(new URL(remoteLink('0123456789ABCDEFGHJK')).hash)).toBe('0123456789ABCDEFGHJK');
    expect(remoteCodeFromHash('#sync=0123')).toBeNull();
    expect(remoteCodeFromHash('#remote=nope')).toBeNull();
  });

  it('shows the phone what is playing and passes its button presses back, encrypted', async () => {
    const got: RemoteCmd[] = [];
    connectPlayer(() => state(), (c) => got.push(c));
    const code = await startRemote();
    await until(() => server.rooms.size > 0);
    expect(server.rooms.size).toBe(1);

    const phone = await RemoteClient.open(code);
    const seen = await phone.get();
    expect(seen?.track?.title).toBe('Song One');
    expect(seen?.next[0].index).toBe(1);

    expect(await phone.send({ c: 'next' })).toBe(true);
    expect(await phone.send({ c: 'volume', v: 30 })).toBe(true);
    await until(() => got.length >= 2);
    expect(got).toEqual([{ c: 'next' }, { c: 'volume', v: 30 }]);

    // The server never sees the song or the button in plain text.
    expect(server.seenBodies.join(' ')).not.toMatch(/Song One|volume|next/);
  });

  it('tells the phone when the room is closed', async () => {
    connectPlayer(() => state(), () => {});
    const code = await startRemote();
    await until(() => server.rooms.size > 0);
    const phone = await RemoteClient.open(code);
    await stopRemote();
    expect(await phone.get()).toBeNull();
    expect(await phone.send({ c: 'toggle' })).toBe(false);
  });

  it('ignores commands it cannot read', async () => {
    const got: RemoteCmd[] = [];
    connectPlayer(() => state(), (c) => got.push(c));
    await startRemote();
    await until(() => server.rooms.size > 0);
    const [, room] = [...server.rooms][0];
    room.cmds.push(btoa('garbage-not-encrypted'));
    await until(() => room.cmds.length === 0);
    await settle();
    expect(room.cmds).toEqual([]); // picked up…
    expect(got).toEqual([]); // …and dropped
  });
});
