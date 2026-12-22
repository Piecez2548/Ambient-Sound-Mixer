// Subtitles on the Now Playing view, end to end: shifting their timing by hand (keys and buttons),
// going back to automatic, trying another version of the lyrics, and leaving another song's
// timing alone. LRCLIB is answered with made-up lyrics and YouTube is kept offline.
import { expect, test, type Page } from '@playwright/test';

const SONG = { id: 'yt:subtestAAAA', title: 'Test Song', artist: 'Test Artist', cover: '', url: '', videoId: 'subtestAAAA', duration: 200, source: 'YouTube' };
const lrc = (word: string) => [1, 5, 9].map((s) => `[00:0${s}.00] ${word} line ${s}`).join('\n');
// Two timed versions (the one as long as the song comes first) and a copy of the first.
const VERSIONS = [
  { trackName: 'Test Song', artistName: 'Test Artist', duration: 230, instrumental: false, plainLyrics: 'b', syncedLyrics: lrc('Beta') },
  { trackName: 'Test Song', artistName: 'Test Artist', duration: 201, instrumental: false, plainLyrics: 'a', syncedLyrics: lrc('Alpha') },
  { trackName: 'Test Song', artistName: 'Test Artist', duration: 201, instrumental: false, plainLyrics: 'a', syncedLyrics: lrc('Alpha') },
];

const NO_LYRICS = { ...SONG, id: 'yt:subtestBBBB', videoId: 'subtestBBBB', title: 'No Lyrics Song' };

async function start(page: Page, opts: { queue?: (typeof SONG)[]; mvSync?: Record<string, number>; versions?: typeof VERSIONS } = {}) {
  const { queue = [SONG], mvSync = {}, versions = VERSIONS } = opts;
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  // Only "Test Song" has lyrics.
  await page.route(/lrclib\.net\/api\/search/, (r) => r.fulfill({ json: r.request().url().includes('Test+Song') ? versions : [] }));
  await page.addInitScript(
    ([songs, sync]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.clear();
      localStorage.setItem('asm:mode', 'player');
      localStorage.setItem('asm:player:queue', JSON.stringify(songs));
      localStorage.setItem('asm:player:index', '0');
      localStorage.setItem('asm:player:mvSync', JSON.stringify(sync));
    },
    [queue, mvSync] as const,
  );
  await page.goto('/');
}

const value = (page: Page) => page.locator('.ll-sync-value');
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('asm:player:mvSync') ?? '{}'));

test('keys and buttons shift the subtitles, quick presses all count, and Auto undoes it', async ({ page }) => {
  await start(page);
  await expect(page.locator('.live-lyrics').getByText('Alpha line 1')).toBeVisible({ timeout: 15_000 });
  await expect(value(page)).toHaveText('0.0s');

  // Two presses before the page can draw in between: both count (+0.5 then +5).
  await page.evaluate(() => {
    for (const key of [']', '}']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  await expect(value(page)).toHaveText('+5.5s');
  await page.keyboard.press('[');
  await page.keyboard.press('{');
  await expect(value(page)).toHaveText('0.0s');
  await page.getByRole('button', { name: '−0.5s' }).click();
  await expect(value(page)).toHaveText('−0.5s');
  expect(await stored(page)).toEqual({ [SONG.videoId]: -0.5 });

  await page.getByRole('button', { name: 'Auto' }).click();
  await expect(value(page)).toHaveText('0.0s');
  expect(await stored(page)).toEqual({});
});

test('the timing tools show when the pointer is over them', async ({ page }) => {
  await start(page);
  const tools = page.locator('.ll-sync-tools');
  const button = page.getByRole('button', { name: '+0.5s' });
  const opacity = () => button.evaluate((el) => Number(getComputedStyle(el).opacity));
  await expect(tools).toBeAttached({ timeout: 15_000 });
  await page.mouse.move(5, 5);
  await expect.poll(opacity).toBeLessThan(0.1);
  // Over the strip's edge, beside the buttons, still counts.
  const box = (await tools.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await expect.poll(opacity).toBeGreaterThan(0.9);
});

test('another version of the lyrics replaces them and drops the shift set for the old ones', async ({ page }) => {
  await start(page, { mvSync: { [SONG.videoId]: 2 } });
  await expect(page.locator('.live-lyrics').getByText('Alpha line 1')).toBeVisible({ timeout: 15_000 });
  await expect(value(page)).toHaveText('+2.0s');
  await page.getByRole('button', { name: 'Other lyrics version' }).click();
  await expect(page.locator('.live-lyrics').getByText('Beta line 1')).toBeVisible();
  await expect(value(page)).toHaveText('0.0s');
  expect(await stored(page)).toEqual({});
  // The copy of the first version doesn't count: the next press goes back to it.
  await page.getByRole('button', { name: 'Other lyrics version' }).click();
  await expect(page.locator('.live-lyrics').getByText('Alpha line 1')).toBeVisible();
});

test("on a song with no timed lyrics, the keys leave the previous song's timing alone", async ({ page }) => {
  await start(page, { queue: [SONG, NO_LYRICS] });
  await expect(page.locator('.live-lyrics').getByText('Alpha line 1')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('.live-lyrics')).toHaveCount(0);
  // Its lookup has finished (nothing found) before the keys are pressed.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('no lyrics song')))).toBe(true);
  await page.keyboard.press(']');
  await page.keyboard.press('}');
  expect(await stored(page)).toEqual({});
});

test('Translate puts a translated line under the line being sung, and remembers the choice', async ({ page }) => {
  // The translation service answers every line with "TH <line>"; the request is for the app's language.
  const asked: string[] = [];
  await page.route(/translate\.googleapis\.com/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    asked.push(q);
    r.fulfill({ json: [q.split('\n').map((l) => [`TH ${l}\n`, l]), null, 'en'] });
  });
  // A shift of −2 s puts the song's clock (stuck at 0, YouTube is offline) on "line 1".
  await start(page, { mvSync: { [SONG.videoId]: -2 } });
  await expect(page.locator('.live-lyrics .ll-cur')).toHaveText('Alpha line 1', { timeout: 15_000 });
  await expect(page.locator('.ll-tr')).toHaveCount(0);

  await page.getByRole('button', { name: 'Translate' }).click();
  await expect(page.locator('.ll-tr')).toHaveText('TH Alpha line 1');
  expect(asked.join('\n')).toContain('Alpha line 5');
  expect(await page.evaluate(() => localStorage.getItem('asm:player:subsTr'))).toBe('true');

  await page.getByRole('button', { name: 'Translate' }).click();
  await expect(page.locator('.ll-tr')).toHaveCount(0);
});

test('Translate falls back to MyMemory when Google blocks the request', async ({ page }) => {
  await page.route(/translate\.googleapis\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html><title>Sorry...</title></html>' }));
  await page.route(/api\.mymemory\.translated\.net/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    r.fulfill({ json: { responseStatus: 200, responseData: { translatedText: q.split('\n').map((l) => `MM ${l}`).join('\n') } } });
  });
  await start(page, { mvSync: { [SONG.videoId]: -2 } });
  await expect(page.locator('.live-lyrics .ll-cur')).toHaveText('Alpha line 1', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Translate' }).click();
  await expect(page.locator('.ll-tr')).toHaveText('MM Alpha line 1');
});

test('Translate only asks for the part of the song being sung, and the next part later', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/translate\.googleapis\.com/, (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    asked.push(q);
    r.fulfill({ json: [q.split('\n').map((l) => [`TH ${l}\n`, l]), null, 'en'] });
  });
  // 30 lines, four seconds apart; the song's clock is stuck at 2 s, so line 0 is being sung.
  const long = Array.from({ length: 30 }, (_, k) => `[${String(Math.floor((1 + 4 * k) / 60)).padStart(2, '0')}:${String((1 + 4 * k) % 60).padStart(2, '0')}.00] Gamma ${k}`).join('\n');
  const versions = [{ trackName: 'Test Song', artistName: 'Test Artist', duration: 201, instrumental: false, plainLyrics: 'g', syncedLyrics: long }];
  await start(page, { versions, mvSync: { [SONG.videoId]: -2 } });
  await expect(page.locator('.live-lyrics .ll-cur')).toHaveText('Gamma 0', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Translate' }).click();
  await expect(page.locator('.ll-tr')).toHaveText('TH Gamma 0');
  const all = asked.join('\n');
  expect(all).toContain('Gamma 11');
  expect(all).not.toContain('Gamma 12');
  expect(all).not.toContain('Gamma 29');
});

test('a block still being translated is kept when the song moves on to the next block', async ({ page }) => {
  let first = true;
  await page.route(/translate\.googleapis\.com/, async (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    if (first) {
      first = false;
      await new Promise((done) => setTimeout(done, 1500)); // the first answer is slow
    }
    await r.fulfill({ json: [q.split('\n').map((l) => [`TH ${l}\n`, l]), null, 'en'] });
  });
  const long = Array.from({ length: 30 }, (_, k) => `[${String(Math.floor((1 + 4 * k) / 60)).padStart(2, '0')}:${String((1 + 4 * k) % 60).padStart(2, '0')}.00] Gamma ${k}`).join('\n');
  const versions = [{ trackName: 'Test Song', artistName: 'Test Artist', duration: 201, instrumental: false, plainLyrics: 'g', syncedLyrics: long }];
  await start(page, { versions, mvSync: { [SONG.videoId]: -2 } });
  await expect(page.locator('.live-lyrics .ll-cur')).toHaveText('Gamma 0', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Translate' }).click();
  // While the first answer is on its way, move 30 s on: past the middle of the first block, so the next block is asked for too.
  for (let n = 0; n < 6; n++) await page.keyboard.press('{');
  await expect(page.locator('.live-lyrics .ll-cur')).toHaveText(/Gamma [6-9]/);
  const sung = (await page.locator('.live-lyrics .ll-cur').textContent())!.trim();
  await expect(page.locator('.ll-tr')).toHaveText(`TH ${sung}`, { timeout: 10_000 });
});
