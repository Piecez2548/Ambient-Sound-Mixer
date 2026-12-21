// The mixer's "Lower for music" switch: it turns on and off and is remembered.
import { expect, test } from '@playwright/test';

test('Lower for music is a remembered switch', async ({ page }) => {
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('asm:mode', 'mixer');
  });
  await page.goto('/');
  const duck = page.getByRole('button', { name: /Lower for music/ });
  await expect(duck).toHaveAttribute('aria-pressed', 'false', { timeout: 20_000 });
  await duck.click();
  await expect(duck).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('asm:duck'))).toBe('true');
  await page.reload();
  await expect(page.getByRole('button', { name: /Lower for music/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the ducking level can be set and is remembered', async ({ page }) => {
  await page.route(/youtube\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.clear();
    localStorage.setItem('asm:mode', 'mixer');
  });
  await page.goto('/');
  await expect(page.locator('.duck-level')).toHaveCount(0, { timeout: 20_000 });
  await page.getByRole('button', { name: /Lower for music/ }).click();
  const level = page.locator('.duck-level input');
  await expect(level).toHaveValue('35');
  await level.fill('50');
  await expect(page.locator('.duck-level span')).toHaveText('50%');
  expect(await page.evaluate(() => localStorage.getItem('asm:duckLevel'))).toBe('50');
});
