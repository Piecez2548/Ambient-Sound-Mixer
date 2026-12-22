// Translated subtitles: each lyric line gets a line in the app's language under it.
// Uses Google Translate's free web endpoint (no key), and MyMemory when that fails. Only the lyrics text is sent.
import { storage } from './storage';

const ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
/** Keep each request's address short. */
const CHUNK_CHARS = 1200;
const KEEP = 30;
const INDEX = 'asm:tr:index';

/** One short hash of the text, so a song's translation can be found again. */
export function hashLines(lines: string[], target: string) {
  let h = 5381;
  for (const ch of `${target}\n${lines.join('\n')}`) h = ((h * 33) ^ ch.codePointAt(0)!) >>> 0;
  return h.toString(36);
}

/** Groups of line numbers whose text fits one request. */
export function chunkLines(lines: string[], max = CHUNK_CHARS): number[][] {
  const groups: number[][] = [];
  let cur: number[] = [];
  let size = 0;
  lines.forEach((l, i) => {
    if (cur.length && size + l.length + 1 > max) {
      groups.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(i);
    size += l.length + 1;
  });
  if (cur.length) groups.push(cur);
  return groups;
}

/** The translated text out of the endpoint's reply (its pieces joined back together). */
export function readReply(data: unknown): string | null {
  const parts = (data as any)?.[0];
  if (!Array.isArray(parts)) return null;
  return parts.map((p: unknown) => (Array.isArray(p) && typeof p[0] === 'string' ? p[0] : '')).join('');
}

/** The translated text out of MyMemory's reply, when it says it worked. */
export function readMyMemory(data: unknown): string | null {
  const d = data as any;
  return d?.responseStatus === 200 && d?.quotaFinished !== true && typeof d?.responseData?.translatedText === 'string' ? d.responseData.translatedText : null;
}

/** MyMemory takes about 500 characters at a time: whole lines are grouped to fit. */
const MYMEMORY_CHARS = 450;

async function myMemory(text: string, target: string): Promise<string | null> {
  const out: string[] = [];
  for (const group of chunkLines(text.split('\n'), MYMEMORY_CHARS)) {
    const q = group.map((i) => text.split('\n')[i]).join('\n');
    const res = await fetch(`https://api.mymemory.translated.net/get?${new URLSearchParams({ q: q.slice(0, 500), langpair: `autodetect|${target}` })}`);
    const got = res.ok ? readMyMemory(await res.json()) : null;
    if (got === null) return null;
    out.push(got);
  }
  return out.join('\n');
}

/** Google answered with a block page (or didn't answer): skip it for a while. */
const GOOGLE_PAUSE_MS = 10 * 60_000;
let googleDownAt = 0;

async function google(text: string, target: string): Promise<string | null> {
  const res = await fetch(`${ENDPOINT}?${new URLSearchParams({ client: 'gtx', sl: 'auto', tl: target, dt: 't', q: text })}`);
  return res.ok ? readReply(await res.json()) : null;
}

/** Google first; when it fails, MyMemory (a free translation memory with a daily limit). */
async function request(text: string, target: string): Promise<string | null> {
  if (Date.now() - googleDownAt > GOOGLE_PAUSE_MS) {
    try {
      const got = await google(text, target);
      if (got !== null) return got;
    } catch {
      /* blocked, offline or not JSON */
    }
    googleDownAt = Date.now();
  }
  try {
    return await myMemory(text, target);
  } catch {
    return null;
  }
}

/** Translates a group of lines in one request when the lines come back one to one, else line by line. */
async function translateGroup(lines: string[], target: string): Promise<string[] | null> {
  const joined = await request(lines.join('\n'), target);
  if (joined === null) return null;
  const back = joined.split('\n');
  if (back.length === lines.length) return back.map((s) => s.trim());
  const out: string[] = [];
  for (const line of lines) {
    const one = await request(line, target);
    if (one === null) return null;
    out.push(one.replace(/\n/g, ' ').trim());
  }
  return out;
}

/**
 * Translations for each line (same order), '' for blank lines. Null when it can't be done
 * (offline, blocked). Remembers the last few songs so they aren't translated twice.
 */
export async function translateLines(lines: string[], target: string): Promise<string[] | null> {
  const key = `asm:tr:${hashLines(lines, target)}`;
  const known = storage.get<string[]>(key);
  if (known && known.length === lines.length) return known;
  const todo = lines.map((text, i) => ({ text: text.trim(), i })).filter((l) => l.text);
  const result = lines.map(() => '');
  try {
    for (const group of chunkLines(todo.map((l) => l.text))) {
      const got = await translateGroup(group.map((g) => todo[g].text), target);
      if (!got) return null;
      group.forEach((g, k) => (result[todo[g].i] = got[k]));
    }
  } catch {
    return null;
  }
  storage.set(key, result);
  const index = (storage.get<string[]>(INDEX) ?? []).filter((k) => k !== key);
  index.push(key);
  for (const old of index.splice(0, Math.max(0, index.length - KEEP))) storage.remove(old);
  storage.set(INDEX, index);
  return result;
}
