// The request limits of api/search.ts, api/music.ts and api/sync.ts, against an in-memory stand-in
// for Upstash and YouTube. (Outside src/: these functions run on Node, not in the browser.)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as music } from '../api/music';
import { GET as search } from '../api/search';
import { PUT as sync } from '../api/sync';

let store: Map<string, { value: any; until: number }>;
let youtubeCalls: number;
let redisDown: boolean;

const live = (k: string) => {
  const e = store.get(k);
  return e && e.until > Date.now() ? e : undefined;
};

/** What the functions ask of Redis, including the two Lua scripts redone in JavaScript. */
function redis([cmd, ...args]: any[]) {
  if (cmd === 'GET') return live(args[0])?.value ?? null;
  if (cmd === 'SET') return void store.set(args[0], { value: args[1], until: Date.now() + args[3] * 1000 }) ?? 'OK';
  if (cmd === 'EXISTS') return live(args[0]) ? 1 : 0;
  if (cmd === 'HMGET') return args.slice(1).map((f: string) => live(args[0])?.value[f] ?? null);
  const [script, n, ...rest] = args;
  const keys: string[] = rest.slice(0, n);
  const argv = rest.slice(n);
  if (script.includes('INCR')) {
    for (const [i, k] of keys.entries()) {
      const e = live(k);
      if (e && e.value >= argv[i * 2]) return Math.max(Math.ceil((e.until - Date.now()) / 1000), 1);
    }
    for (const [i, k] of keys.entries()) {
      const e = live(k);
      if (e) e.value++;
      else store.set(k, { value: 1, until: Date.now() + argv[i * 2 + 1] * 1000 });
    }
    return 0;
  }
  const [base, blob, now] = argv;
  const rev = String(live(keys[0])?.value.rev ?? 0);
  if (rev !== base) return [0, rev];
  const next = String(Number(rev) + 1);
  store.set(keys[0], { value: { rev: next, blob, updatedAt: now }, until: Infinity });
  return [1, next];
}

beforeEach(() => {
  store = new Map();
  youtubeCalls = 0;
  redisDown = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubEnv('KV_REST_API_URL', 'https://redis.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'token');
  vi.stubEnv('YOUTUBE_API_KEY', 'key');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://redis.test') {
        if (redisDown) throw new Error('down');
        return new Response(JSON.stringify({ result: redis(JSON.parse(init!.body as string)) }));
      }
      youtubeCalls++;
      return new Response(JSON.stringify({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 't' } }] }));
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const from = (ip: string) => ({ headers: { 'x-real-ip': ip } });
const find = (q: string, ip = '1.1.1.1') => search(new Request(`https://x.test/api/search?q=${q}`, from(ip)));
const song = (q: string, ip = '1.1.1.1') => music(new Request(`https://x.test/api/music?q=${q}`, from(ip)));
const put = (n: number, baseRev = 0, ip = '1.1.1.1') =>
  sync(
    new Request('https://x.test/api/sync', {
      method: 'PUT',
      ...from(ip),
      body: JSON.stringify({ id: n.toString(16).padStart(64, '0'), baseRev, blob: 'QUJD' }),
    }),
  );
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

describe('search limits', () => {
  it('refuses a burst of new searches, without calling YouTube, and only for that address', async () => {
    for (let i = 0; i < 15; i++) expect((await find(`q${i}`)).status).toBe(200);
    const no = await find('q15');
    expect(no.status).toBe(429);
    expect(no.headers.get('Cache-Control')).toBe('no-store');
    expect(Number(no.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(no.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(youtubeCalls).toBe(15);
    expect((await find('q0')).status).toBe(200); // already answered: not limited
    expect((await find('q15', '2.2.2.2')).status).toBe(200);
    later(61);
    expect((await find('q16')).status).toBe(200);
  });

  it('has a daily ceiling that refused requests do not use up', async () => {
    for (let minute = 0; minute < 4; minute++) {
      for (let i = 0; i < 25; i++) await find(`m${minute}-${i}`); // 15 pass, 10 are refused
      later(61);
    }
    expect(youtubeCalls).toBe(60);
    expect((await find('one-more')).status).toBe(429);
    later(86_400);
    expect((await find('next-day')).status).toBe(200);
  });

  it('counts the music player and the sound search together', async () => {
    for (let i = 0; i < 15; i++) await find(`q${i}`);
    expect((await song('new')).status).toBe(429);
  });

  it('lets requests through when Redis is down', async () => {
    redisDown = true;
    for (let i = 0; i < 20; i++) expect((await find(`q${i}`)).status).toBe(200);
  });
});

describe('sync limits', () => {
  it('limits new copies but never updates to an existing one', async () => {
    for (let n = 1; n <= 3; n++) expect((await put(n)).status).toBe(200);
    expect((await put(4)).status).toBe(429);
    for (let rev = 1; rev <= 30; rev++) expect((await put(1, rev)).status).toBe(200);
    expect((await put(1, 0)).status).toBe(409); // an existing copy: a conflict as before, not a limit
    expect((await put(4, 0, '2.2.2.2')).status).toBe(200);
    later(3601);
    expect((await put(5)).status).toBe(200);
  });
});
