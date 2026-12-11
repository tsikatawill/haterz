import { expect, type Page } from '@playwright/test';

export async function open(page: Page, hash = '#/people') {
  await page.goto('/' + hash);
  await expect(page.getByRole('heading', { level: 1, name: 'Haterz' })).toBeVisible();
}

export async function addPerson(page: Page, label: string, points: string[] = []) {
  await page.goto('/#/people');
  await page.getByRole('button', { name: 'Add someone' }).click();
  await page.getByLabel('Label').fill(label);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { level: 2, name: label })).toBeVisible();
  for (const p of points) {
    await page.getByLabel('New point').fill(p);
    await page.getByRole('button', { name: 'Add point' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: p }).first()).toBeVisible();
  }
}

export async function stored(page: Page): Promise<any> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('haterz:data') ?? 'null'));
}

/** Deterministic text-only speech (no voices) and a controllable clock. Call before the first goto. */
export async function fakeTime(page: Page) {
  await page.addInitScript(() => {
    if ('speechSynthesis' in window) speechSynthesis.getVoices = () => [];
  });
  await page.clock.install({ time: new Date('2026-12-11T12:00:00') });
}

/** Writes a whole State into storage and reloads the app on `hash`. */
export async function seed(page: Page, state: unknown, hash = '#/people') {
  await page.goto('/#/people');
  await page.evaluate((s) => localStorage.setItem('haterz:data', JSON.stringify(s)), state);
  await page.goto('/' + hash);
  await page.reload();
}

/** Picks a target and duration on the setup screen and starts; waits out the 2 s voice probe. */
export async function startSession(page: Page, target: string | RegExp, preset = '1 min') {
  await page.goto('/#/session');
  await page.getByRole('button', { name: target }).click();
  await page.getByRole('button', { name: preset, exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(2100);
  await expect(page.getByRole('button', { name: 'End' })).toBeVisible();
}
