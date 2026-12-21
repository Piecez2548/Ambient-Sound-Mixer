// Sharing a playlist by link, end to end: opening the link, spotting one you already have, adding
// the songs to another playlist, and deleting, de-duplicating and undoing in Your Library.
import { expect, test, type Page } from '@playwright/test';
import { buildPlaylistUrl } from '../src/lib/sharePlaylist';
import type { Track } from '../src/state/usePlayer';

interface Song {
  v: string;
  title: string;
  artist?: string;
}

/** A share link made by the app's own code, as the Share button would make it. */
async function linkFor(name: string, songs: Song[]) {
  const tracks: Track[] = songs.map((s) => ({
    id: `yt:${s.v}`, title: s.title, artist: s.artist ?? 'Test', cover: '', url: '', videoId: s.v, duration: 200, source: 'YouTube',
  }));
  return new URL(await buildPlaylistUrl(name, tracks)).hash;
}

async function open(page: Page, hash: string) {
  await page.goto('about:blank');
  await page.goto(`/${hash}`, { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'A playlist was shared with you' });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  return dialog;
}

const A = { v: 'dQw4w9WgXcQ', title: 'Song A' };
const B = { v: '9bZkp7q19f0', title: 'Song B' };
const C = { v: 'kJQP7kiw5Fk', title: 'Song C' };
const songs = (page: Page, n: number) => expect(page.getByText(`Playlist · ${n} songs`, { exact: true }).first()).toBeVisible();

test('a shared link adds a playlist once, then offers the one you have', async ({ page }) => {
  const hash = await linkFor('Shared test', [A, B]);
  const first = await open(page, hash);
  await expect(first.getByText('2 songs')).toBeVisible();
  await first.getByRole('button', { name: 'Add to Your Library' }).click();
  await songs(page, 2);

  const again = await open(page, await linkFor('Shared test', [B, A]));
  await expect(again.getByText('You already have this playlist: “Shared test”')).toBeVisible();
  await again.getByRole('button', { name: 'Open it' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Playlist · 2 songs')).toHaveCount(1); // still just the one
});

test('adds only the new songs to a playlist you choose, and Undo takes them out', async ({ page }) => {
  const mine = await open(page, await linkFor('Mine', [A, B]));
  await mine.getByRole('button', { name: 'Add to Your Library' }).click();
  await songs(page, 2);

  const other = await open(page, await linkFor('Other', [A, C]));
  await other.getByRole('combobox').selectOption({ label: 'Mine' });
  await other.getByRole('button', { name: 'Add 1 songs' }).click();
  await songs(page, 3);
  await expect(page.getByRole('status').filter({ hasText: 'Added 1 songs to “Mine”' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await songs(page, 2);
});

test('delete asks in the app, and Undo brings the playlist back', async ({ page }) => {
  const d = await open(page, await linkFor('To delete', [A]));
  await d.getByRole('button', { name: 'Add to Your Library' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Delete playlist' }).click();
  const ask = page.getByRole('dialog', { name: 'Delete this playlist?' });
  await expect(ask.getByText('“To delete” and its 1 songs will be removed from Your Library.')).toBeVisible();
  await ask.getByRole('button', { name: 'Delete playlist' }).click();
  await expect(page.getByText('Playlist · 1 songs')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Playlist · 1 songs')).toHaveCount(1);
});

test('removes a song listed twice, and Undo puts it back', async ({ page }) => {
  const twice = { v: 'aaaaaaaaaaa', title: 'Song A' }; // the same song from another upload
  const d = await open(page, await linkFor('Twice', [A, B, twice]));
  await d.getByRole('button', { name: 'Add to Your Library' }).click();
  await songs(page, 3);
  await page.getByRole('button', { name: 'Remove duplicate songs (1)' }).click();
  await songs(page, 2);
  await expect(page.getByRole('button', { name: /Remove duplicate songs/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await songs(page, 3);
});
