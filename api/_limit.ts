// Per-address request limits, counted in the Upstash Redis the other functions already use.
// (The leading underscore keeps Vercel from serving this file as a route.)
//
// Only requests that cost something are counted: a search that has to go to YouTube, or a sync
// copy that doesn't exist yet. Answers from the cache and updates to a copy are never limited.
// If Redis can't be reached the request goes through: a limiter outage must not stop the app.

type Window = readonly [max: number, seconds: number];

export const LIMITS = {
  /** A new YouTube search: about 101 of the day's 10,000 quota units. */
  search: [[15, 60], [60, 86_400]],
  /** Charts, playable checks and playlist imports: a few units each. */
  lookup: [[30, 60], [300, 86_400]],
  /** A new cloud sync copy: up to 900 KB of storage each. */
  syncCreate: [[3, 3600], [10, 86_400]],
} as const satisfies Record<string, readonly Window[]>;

// Refused requests aren't counted, so retrying doesn't use up the longer window.
// Returns 0 when allowed, else the seconds until the full window resets.
const SCRIPT = `
for i = 1, #KEYS do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i * 2 - 1]) then
    return math.max(redis.call('TTL', KEYS[i]), 1)
  end
end
for i = 1, #KEYS do
  if redis.call('INCR', KEYS[i]) == 1 then redis.call('EXPIRE', KEYS[i], ARGV[i * 2]) end
end
return 0
`;

/** The caller's address as Vercel reports it (a client can't set these headers itself there). */
function address(request: Request) {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
}

/** Counts this request. Returns 0 if it may go ahead, else how many seconds to wait. */
export async function overLimit(request: Request, bucket: keyof typeof LIMITS): Promise<number> {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return 0;
  try {
    // Addresses are stored hashed.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address(request)));
    const who = Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    const windows: readonly Window[] = LIMITS[bucket];
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        'EVAL',
        SCRIPT,
        windows.length,
        ...windows.map(([, seconds]) => `asm:limit:${bucket}:${seconds}:${who}`),
        ...windows.flat(),
      ]),
      signal: AbortSignal.timeout(2500),
    });
    const body: any = await res.json();
    return res.ok && typeof body?.result === 'number' ? body.result : 0;
  } catch {
    return 0;
  }
}

/** The 429 answer. Never cached: a CDN would hand one visitor's refusal to everyone. */
export function tooMany(wait: number, cors: Record<string, string>) {
  return new Response(JSON.stringify({ error: 'Too many requests — please wait a while and try again', reason: 'rateLimited' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(wait), ...cors },
  });
}
