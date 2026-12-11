import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { open, seed, stored } from './helpers';
import { validState } from '../unit/fixtures';

test('AC58: clear history asks first; cancel keeps it', async ({ page }) => {
  await seed(page, validState(), '#/history');
  await page.getByRole('button', { name: 'Clear history' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect((await stored(page)).sessions).toHaveLength(2);
  await page.getByRole('button', { name: 'Clear history' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear history' }).click();
  await expect(page.getByText('No sessions yet.')).toBeVisible();
  const s = await stored(page);
  expect(s.sessions).toHaveLength(0);
  expect(s.persons).toHaveLength(2);
  expect(s.next_seq).toBe(6);
});

test('AC43: Delete everything needs DELETE exactly', async ({ page }) => {
  await seed(page, validState(), '#/settings');
  await page.evaluate(() => localStorage.setItem('haterz:checkpoint', '{}'));
  const btn = page.getByRole('button', { name: 'Delete everything' });
  await page.getByLabel('Type DELETE to confirm').fill('delete');
  await expect(btn).toBeDisabled();
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await btn.click();
  await expect(page.getByText('No one here yet.')).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem('haterz:data'), localStorage.getItem('haterz:checkpoint')])).toEqual([null, null]);
});

test('AC39 (UI): plaintext export warns and downloads backup-YYYY-MM-DD.json', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-11T12:00:00') });
  await seed(page, validState(), '#/settings');
  await expect(page.getByText('This file is not encrypted.')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  expect(dl.suggestedFilename()).toBe('backup-2026-12-11.json');
  expect(JSON.parse(await readFile((await dl.path())!, 'utf8')).persons).toHaveLength(2);
});

test('encrypted export then import with confirmation replaces the data', async ({ page }) => {
  await seed(page, validState(), '#/settings');
  await page.getByLabel('Passphrase (optional)').fill('correct horse');
  await page.getByLabel('Repeat passphrase').fill('correct horse');
  await expect(page.getByText('This file is not encrypted.')).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = await readFile((await dl.path())!);
  expect(file.toString()).not.toContain('Kevin');

  await page.goto('/#/people');
  await page.getByRole('link', { name: /Kevin/ }).click();
  await page.getByRole('button', { name: 'Delete person' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible();

  await page.goto('/#/settings');
  await page.locator('input[type=file]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: file });
  await page.getByLabel('Backup passphrase').fill('wrong horse');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('[data-error="IMPORT_INVALID"]')).toHaveText("Can't import: Wrong passphrase or damaged file.");
  await page.getByLabel('Backup passphrase').fill('correct horse');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('dialog', { name: 'Replace all current data?' }).getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByText('Backup imported.')).toBeVisible();
  expect((await stored(page)).persons.map((p: { label: string }) => p.label)).toEqual(['Kevin', 'Dana']);
});

test('ambient toggle is saved', async ({ page }) => {
  await open(page, '#/settings');
  await page.getByRole('button', { name: 'Ambient sound' }).click();
  await expect(page.getByRole('button', { name: 'Ambient sound' })).toHaveAttribute('aria-pressed', 'true');
  expect((await stored(page)).settings.ambient_sound).toBe(true);
});

test('AC60 UI: unreadable data shows its screen and exports the raw string', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('haterz:data', '{bad'));
  await page.reload();
  await expect(page.getByText('Stored data is unreadable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add someone' })).toHaveCount(0);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export raw data' }).click()]);
  expect(await readFile((await dl.path())!, 'utf8')).toBe('{bad');
  expect(await page.evaluate(() => localStorage.getItem('haterz:data'))).toBe('{bad');
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('button', { name: 'Add someone' })).toBeVisible();
});

test('AC61 UI: newer data in another tab shows the reload screen', async ({ context }) => {
  const a = await context.newPage();
  await open(a);
  const b = await context.newPage();
  await open(b);
  await b.evaluate(() => localStorage.setItem('haterz:data', JSON.stringify({ schema_version: 2 })));
  await expect(a.getByText('A newer version of Haterz is open. Reload to update.')).toBeVisible();
  await expect(a.getByRole('button', { name: 'Reload' })).toBeVisible();
});
