import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncOnce, writeMeta, readMeta } from './sync';

// ---------- a fake device (localStorage) and a fake sync server (compare-and-set on rev) ----------
class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}
const devices = { A: new MemoryStorage(), B: new MemoryStorage() };
const use = (d: MemoryStorage) => vi.stubGlobal('localStorage', d);
const get = (d: MemoryStorage, k: string) => JSON.parse(d.getItem(k) ?? 'null');
const set = (d: MemoryStorage, k: string, v: unknown) => d.setItem(k, JSON.stringify(v));

let server: { rev: number; blob: string } | null;
function fakeServer() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (method === 'GET') {
      const rev = new URL(url).searchParams.get('rev');
      if (!server) return reply({ error: 'Not found', rev: 0 }, 404);
      if (rev && Number(rev) === server.rev) return reply({ rev: server.rev, unchanged: true });
      return reply(server);
    }
    if (method === 'PUT') {
      const body = JSON.parse(String(init!.body));
      if ((server?.rev ?? 0) !== body.baseRev) return reply({ error: 'Conflict', ...server }, 409);
      server = { rev: (server?.rev ?? 0) + 1, blob: body.blob };
      return reply({ rev: server.rev });
    }
    return reply({ deleted: true });
  });
}

const CODE = '0123456789ABCDEFGHJK';
const song = (id: string) => ({ id, title: id, artist: 'x', cover: null, url: '', videoId: id, source: 'YouTube' });

beforeEach(() => {
  devices.A = new MemoryStorage();
  devices.B = new MemoryStorage();
  server = null;
  vi.stubGlobal('fetch', fakeServer());
});
afterEach(() => vi.unstubAllGlobals());

describe('syncing the music library', () => {
  it('a brand-new code uploads liked songs and playlists, and a joining device gets them', async () => {
    use(devices.A);
    set(devices.A, 'asm:player:likedTracks', [song('a')]);
    set(devices.A, 'asm:player:playlists', [{ id: 'pl:1', name: 'Mine', tracks: [song('a')], createdAt: 1 }]);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce();

    use(devices.B);
    set(devices.B, 'asm:player:likedTracks', [song('b')]);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce(true);
    // Joining combines liked songs; the playlist arrives.
    expect(get(devices.B, 'asm:player:likedTracks').map((t: any) => t.id).sort()).toEqual(['a', 'b']);
    expect(get(devices.B, 'asm:player:playlists')[0].name).toBe('Mine');

    // And A gets B's liked song on its next sync.
    use(devices.A);
    await syncOnce();
    expect(get(devices.A, 'asm:player:likedTracks').map((t: any) => t.id).sort()).toEqual(['a', 'b']);
  });

  it('devices already linked before this version upload and combine their libraries', async () => {
    // Both linked under an older version: the cloud copy has only mixer settings.
    use(devices.A);
    set(devices.A, 'asm:master', 50);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce();
    use(devices.B);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce(true);
    // An older version had no music keys, so it saved no times for them.
    for (const d of [devices.A, devices.B]) {
      use(d);
      const m = readMeta()!;
      for (const k of Object.keys(m.ts)) if (k.startsWith('asm:player:')) delete m.ts[k as keyof typeof m.ts];
      writeMeta(m);
    }

    // Then both update and already have liked songs, with no sync timestamps for them.
    use(devices.A);
    set(devices.A, 'asm:player:likedTracks', [song('a')]);
    await syncOnce();
    use(devices.B);
    set(devices.B, 'asm:player:likedTracks', [song('b')]);
    await syncOnce();
    use(devices.A);
    await syncOnce();

    expect(get(devices.A, 'asm:player:likedTracks').map((t: any) => t.id).sort()).toEqual(['a', 'b']);
    expect(get(devices.B, 'asm:player:likedTracks').map((t: any) => t.id).sort()).toEqual(['a', 'b']);
    expect(readMeta()?.ts['asm:player:likedTracks']).toBeGreaterThan(0);
  });

  it('a joining device uploads liked songs the cloud copy has none of', async () => {
    use(devices.A);
    set(devices.A, 'asm:master', 50); // no liked songs on A
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce();

    use(devices.B);
    set(devices.B, 'asm:player:likedTracks', [song('b')]);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce(true);

    use(devices.A);
    await syncOnce();
    expect(get(devices.A, 'asm:player:likedTracks').map((t: any) => t.id)).toEqual(['b']);
  });

  it('after that, the newer change wins (so unliking on one device unlikes everywhere)', async () => {
    use(devices.A);
    set(devices.A, 'asm:player:likedTracks', [song('a'), song('b')]);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce();
    use(devices.B);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce(true);

    // B unlikes "a" (what useSync does on a local change: store it, mark the time, sync).
    set(devices.B, 'asm:player:likedTracks', [song('b')]);
    const m = readMeta()!;
    m.ts['asm:player:likedTracks'] = Date.now() + 1000;
    writeMeta(m);
    await syncOnce();

    use(devices.A);
    await syncOnce();
    expect(get(devices.A, 'asm:player:likedTracks').map((t: any) => t.id)).toEqual(['b']);
  });

  it('leaves listening history out when the library is huge, so the rest still syncs', async () => {
    use(devices.A);
    const big = Array.from({ length: 2500 }, (_, i) => ({ ...song(`s${i}`), title: 'x'.repeat(200) }));
    set(devices.A, 'asm:player:history', big);
    set(devices.A, 'asm:player:likedTracks', [song('a')]);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce();
    expect(server!.blob.length).toBeLessThan(900_000);

    use(devices.B);
    writeMeta({ code: CODE, rev: 0, ts: {}, lastSync: null });
    await syncOnce(true);
    expect(get(devices.B, 'asm:player:likedTracks').map((t: any) => t.id)).toEqual(['a']);
    expect(get(devices.B, 'asm:player:history')).toBeNull();
  });
});
