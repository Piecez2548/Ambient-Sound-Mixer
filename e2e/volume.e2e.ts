// The music player's volume is its own (not Windows' master volume): the slider and the arrow keys
// change the saved player volume, nothing else. On the web there is no system volume to read, so
// this also guards the shared code path.
import { expect, test } from '@playwright/test';

const SONG = { id: 'yt:volumeAAAA', title: 'Volume Song', artist: 'Test Artist', cover: '', url: '', videoId: 'volumeAAAA', duration: 200, source: 'YouTube' };

test('the slider and the arrow keys change the player volume and it is remembered', async ({ page }) => {
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  await page.route(/lrclib\.net/, (r) => r.fulfill({ json: [] }));
  await page.addInitScript((song) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('asm:mode', 'player');
    localStorage.setItem('asm:player:queue', JSON.stringify([song]));
    localStorage.setItem('asm:player:index', '0');
    localStorage.setItem('asm:player:volume', '80');
  }, SONG);
  await page.goto('/');
  const slider = page.getByRole('slider', { name: /volume/i });
  const saved = () => page.evaluate(() => localStorage.getItem('asm:player:volume'));
  await expect(slider).toHaveValue('80', { timeout: 20_000 });

  await slider.fill('35');
  await expect(slider).toHaveValue('35');
  expect(await saved()).toBe('35');

  // Arrow keys: ±5 each, whatever has focus is not a text field.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowUp');
  await expect(slider).toHaveValue('40');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(slider).toHaveValue('30');
  expect(await saved()).toBe('30');

  await page.reload();
  await expect(page.getByRole('slider', { name: /volume/i })).toHaveValue('30');
});
