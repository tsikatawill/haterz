import { test, expect, type Page } from '@playwright/test';
import { addPerson, fakeTime, open, startSession, stored } from './helpers';

async function countCancels(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __cancels: number }).__cancels = 0;
    if ('speechSynthesis' in window) {
      const orig = speechSynthesis.cancel.bind(speechSynthesis);
      speechSynthesis.cancel = () => {
        (window as unknown as { __cancels: number }).__cancels++;
        orig();
      };
    }
  });
}
const cancels = (p: Page) => p.evaluate(() => (window as unknown as { __cancels: number }).__cancels);

test('review I1: opening a second tab, or tapping Start there, never cancels speech during a session', async ({ context }) => {
  const a = await context.newPage();
  await fakeTime(a);
  await addPerson(a, 'Pat', ['p1']);
  await startSession(a, /Pat/);
  const b = await context.newPage();
  await countCancels(b);
  await fakeTime(b);
  await open(b, '#/session');
  await b.getByRole('button', { name: /Pat/ }).click();
  await b.getByRole('button', { name: 'Start' }).click();
  await expect(b.locator('[data-error="SESSION_ACTIVE"]')).toBeVisible();
  expect(await cancels(b)).toBe(0);
  await expect(a.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('review I1: with no session anywhere, boot cancels leftover speech', async ({ page }) => {
  await countCancels(page);
  await open(page);
  await expect.poll(() => cancels(page)).toBe(1);
});

test("review I2: two point editors saved one after the other: no false 'changed in another tab'", async ({ page }) => {
  await addPerson(page, 'Pat', ['one', 'two']);
  const items = page.locator('.points li');
  await items.nth(0).getByRole('button', { name: 'Edit' }).click();
  await items.nth(1).getByRole('button', { name: 'Edit' }).click();
  const editors = page.getByLabel('Edit point');
  await editors.nth(0).fill('one!');
  await editors.nth(1).fill('two!');
  await page.getByRole('button', { name: 'Save point' }).first().click();
  await expect(page.getByLabel('Edit point')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save point' }).click();
  await expect(page.locator('[data-error]')).toHaveCount(0);
  await expect(page.getByLabel('Edit point')).toHaveCount(0);
  expect((await stored(page)).points.map((p: { text: string }) => p.text).sort()).toEqual(['one!', 'two!']);
});

test('review: a double tap on Pause leaves the session paused (real time, 150 ms between taps)', async ({ page }) => {
  await page.addInitScript(() => {
    if ('speechSynthesis' in window) speechSynthesis.getVoices = () => [];
  });
  await addPerson(page, 'Pat', ['p1']);
  await page.goto('/#/session');
  await page.getByRole('button', { name: /Pat/ }).click();
  await page.getByRole('button', { name: '5 min', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 5000 });
  const box = (await page.getByRole('button', { name: 'Pause' }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(500);
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
});
