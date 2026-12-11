import { test, expect } from '@playwright/test';
import { addPerson, fakeTime, open, seed, startSession, stored } from './helpers';
import { validState } from '../unit/fixtures';

test.beforeEach(async ({ page }) => fakeTime(page));

test('AC19: custom duration validation, and the preset is remembered', async ({ page }) => {
  await addPerson(page, 'Pat', ['p1']);
  await page.goto('/#/session');
  await page.getByRole('button', { name: /Pat/ }).click();
  for (const bad of ['0', '61', '2.5']) {
    await page.getByLabel('Custom minutes').fill(bad);
    await page.getByRole('button', { name: 'Start' }).click();
    await expect(page.locator('[data-error="VALIDATION_FAILED"]')).toBeVisible();
  }
  await page.getByRole('button', { name: '20 min', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(2100);
  await page.getByRole('button', { name: 'End' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/#/session');
  await expect(page.getByRole('button', { name: '20 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect((await stored(page)).settings.last_duration_seconds).toBe(1200);
});

test('AC20: ineligible targets are disabled', async ({ page }) => {
  await addPerson(page, 'Empty');
  await addPerson(page, 'Old', ['o1']);
  await page.getByRole('button', { name: 'Archive' }).click();
  await page.goto('/#/groups');
  await page.getByLabel('Group name').fill('Gone');
  await page.getByRole('button', { name: 'Create group' }).click();
  await page.getByRole('button', { name: /Old/ }).click();
  await page.goto('/#/session');
  await expect(page.getByRole('button', { name: /Empty/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Gone/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Everyone' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Old/ })).toHaveCount(0);
});

test('F4 text-only: a 1-minute session cycles points and is recorded as completed', async ({ page }) => {
  await addPerson(page, 'Pat', ['first point', 'second point']);
  await startSession(page, /Pat/);
  await expect(page.getByText('Voice unavailable: text only')).toBeVisible();
  await expect(page.locator('.now')).toHaveText('You are better than everyone you hate.');
  await page.clock.runFor(11_250);
  await expect(page.locator('.now')).toHaveText('first point');
  await expect(page.locator('.remaining')).toHaveText('00:49');
  await page.clock.runFor(49_000);
  await expect(page.getByText('Session complete')).toBeVisible();
  await expect(page.locator('.summary-elapsed')).toHaveText('01:00');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/#/history');
  await expect(page.getByRole('listitem').filter({ hasText: 'Completed' })).toContainText('Pat');
  await expect(page.getByText('Total sessions: 1')).toBeVisible();
});

test('pause, resume and end early', async ({ page }) => {
  await addPerson(page, 'Pat', ['p1']);
  await startSession(page, /Pat/, '5 min');
  await page.clock.runFor(15_000);
  await page.getByRole('button', { name: 'Pause' }).click();
  const remaining = await page.locator('.remaining').textContent();
  await page.clock.runFor(30_000);
  await expect(page.locator('.remaining')).toHaveText(remaining!);
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.clock.runFor(5_000);
  await page.getByRole('button', { name: 'End' }).click();
  await expect(page.getByText('Session ended early')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  const rec = (await stored(page)).sessions[0];
  expect(rec.outcome).toBe('ended_early');
  expect(rec.elapsed_seconds).toBeGreaterThanOrEqual(19);
  expect(rec.elapsed_seconds).toBeLessThanOrEqual(21);
});

test('AC21 and AC42: another tab cannot start, import or delete while a session runs', async ({ context }) => {
  const a = await context.newPage();
  await fakeTime(a);
  await addPerson(a, 'Pat', ['p1']);
  await startSession(a, /Pat/);
  const b = await context.newPage();
  await fakeTime(b);
  await open(b, '#/session');
  await b.getByRole('button', { name: /Pat/ }).click();
  await b.getByRole('button', { name: 'Start' }).click();
  await expect(b.locator('[data-error="SESSION_ACTIVE"]')).toHaveText('A session is running. End it first.');

  await b.goto('/#/settings');
  await b.getByLabel('Type DELETE to confirm').fill('DELETE');
  await b.getByRole('button', { name: 'Delete everything' }).click();
  await expect(b.locator('[data-error="SESSION_ACTIVE"]')).toBeVisible();
  await b.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(validState())) });
  await expect(b.locator('[data-error="SESSION_ACTIVE"]').first()).toBeVisible();
  expect((await stored(b)).persons).toHaveLength(1);
});

test('Review Focus 3: leaving the play screen mid-session brings you back', async ({ page }) => {
  await addPerson(page, 'Pat', ['p1']);
  await startSession(page, /Pat/);
  await page.evaluate(() => (location.hash = '#/people'));
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('AC48 (media): media session metadata is the app name only', async ({ page }) => {
  await addPerson(page, 'Kevin', ['p1']);
  await startSession(page, /Kevin/);
  const meta = await page.evaluate(() => {
    const m = navigator.mediaSession.metadata;
    return m && { title: m.title, artist: m.artist, album: m.album, artwork: m.artwork.length };
  });
  expect(meta).toEqual({ title: 'Haterz', artist: '', album: '', artwork: 0 });
  expect(await page.title()).toBe('Haterz');
  expect(page.url()).not.toContain('Kevin');
});

test('AC18 and history labels: deleted group, everyone, person', async ({ page }) => {
  const s = validState();
  s.sessions[1] = { ...s.sessions[1], target_type: 'group', group_id: null };
  await seed(page, s, '#/history');
  await expect(page.getByRole('listitem').filter({ hasText: 'Deleted group' })).toHaveCount(1);
  await expect(page.getByRole('listitem').filter({ hasText: 'Kevin' }).first()).toBeVisible();
});
