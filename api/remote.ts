// Vercel Function: phone remote.
//
// The computer playing music opens a "room" and shows a QR code with a random secret. From the
// secret both sides derive an id (SHA-256) and an AES key, the same way sync does, so this server
// only ever sees an id and ciphertext: what's playing and which buttons were pressed stay private.
//
//   POST   {id, state}  the player: stores what's playing, returns the commands sent since the
//                       last call and when a phone last looked (one Redis call)
//   GET    ?id=          the phone: what's playing (and marks the phone as here)
//   PUT    {id, cmd}     the phone: a button press, queued for the player
//   DELETE ?id=          the player: closes the room
//
// Rooms are forgotten 6 hours after the player last called.

const PROD_ORIGIN = 'https://ambient-sound-mixer-lake.vercel.app';
const ALLOWED_ORIGINS = new Set([PROD_ORIGIN, 'http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:47821', 'http://localhost:47821', 'http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']);
const ID_RE = /^[0-9a-f]{64}$/;
const B64_RE = /^[A-Za-z0-9+/=]+$/;
const MAX_STATE = 60_000;
const MAX_CMD = 4_000;
const TTL = 6 * 3600;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
  });
}

function originOk(request: Request) {
  const origin = request.headers.get('origin');
  return !origin || ALLOWED_ORIGINS.has(origin) || /^https:\/\/ambient-sound-mixer-[\w-]+\.vercel\.app$/.test(origin);
}

function redisConfig() {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

async function redis(command: (string | number)[]) {
  const cfg = redisConfig()!;
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  const body: any = await res.json().catch(() => null);
  if (!res.ok || body?.error) throw new Error(body?.error ?? `Redis error ${res.status}`);
  return body.result;
}

const room = (id: string) => `asm:remote:${id}`;
const cmds = (id: string) => `asm:remote:${id}:cmds`;

// Player: save the state, hand back (and clear) the queued commands and when a phone last looked.
const HOST_SCRIPT = `
redis.call('HSET', KEYS[1], 'state', ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
local list = redis.call('LRANGE', KEYS[2], 0, -1)
redis.call('DEL', KEYS[2])
local seen = redis.call('HGET', KEYS[1], 'seen') or '0'
return {seen, list}
`;
// Phone: what's playing, and note that a phone is here.
const PHONE_SCRIPT = `
local state = redis.call('HGET', KEYS[1], 'state')
if not state then return false end
redis.call('HSET', KEYS[1], 'seen', ARGV[1])
return state
`;
// Phone: queue a button press, only while the room is open.
const CMD_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('RPUSH', KEYS[2], ARGV[1])
redis.call('LTRIM', KEYS[2], -50, -1)
redis.call('EXPIRE', KEYS[2], 600)
return 1
`;

async function guard(request: Request) {
  if (!originOk(request)) return json({ error: 'Origin not allowed' }, 403);
  if (!redisConfig()) return json({ error: 'Cloud storage is not set up', reason: 'notConfigured' }, 503);
  return null;
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: Request) {
  const bad = await guard(request);
  if (bad) return bad;
  const body: any = await request.json().catch(() => null);
  const { id, state } = body ?? {};
  if (typeof id !== 'string' || !ID_RE.test(id)) return json({ error: 'Bad id' }, 400);
  if (typeof state !== 'string' || !state || state.length > MAX_STATE || !B64_RE.test(state)) return json({ error: 'Bad state' }, 400);
  try {
    const [seen, list] = (await redis(['EVAL', HOST_SCRIPT, 2, room(id), cmds(id), state, TTL])) as [string, string[]];
    return json({ seen: Number(seen) || 0, cmds: list ?? [] });
  } catch {
    return json({ error: 'Storage error' }, 502);
  }
}

export async function GET(request: Request) {
  const bad = await guard(request);
  if (bad) return bad;
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!ID_RE.test(id)) return json({ error: 'Bad id' }, 400);
  try {
    const state = (await redis(['EVAL', PHONE_SCRIPT, 1, room(id), Date.now()])) as string | null;
    return state ? json({ state }) : json({ error: 'Not found' }, 404);
  } catch {
    return json({ error: 'Storage error' }, 502);
  }
}

export async function PUT(request: Request) {
  const bad = await guard(request);
  if (bad) return bad;
  const body: any = await request.json().catch(() => null);
  const { id, cmd } = body ?? {};
  if (typeof id !== 'string' || !ID_RE.test(id)) return json({ error: 'Bad id' }, 400);
  if (typeof cmd !== 'string' || !cmd || cmd.length > MAX_CMD || !B64_RE.test(cmd)) return json({ error: 'Bad cmd' }, 400);
  try {
    const ok = (await redis(['EVAL', CMD_SCRIPT, 2, room(id), cmds(id), cmd])) as number;
    return ok ? json({ ok: true }) : json({ error: 'Not found' }, 404);
  } catch {
    return json({ error: 'Storage error' }, 502);
  }
}

export async function DELETE(request: Request) {
  const bad = await guard(request);
  if (bad) return bad;
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!ID_RE.test(id)) return json({ error: 'Bad id' }, 400);
  try {
    await redis(['DEL', room(id), cmds(id)]);
    return json({ deleted: true });
  } catch {
    return json({ error: 'Storage error' }, 502);
  }
}
