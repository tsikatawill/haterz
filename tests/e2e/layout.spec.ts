import { test, expect } from '@playwright/test';
import { fakeTime, seed, startSession } from './helpers';
import { validState } from '../unit/fixtures';

test('Review Focus 5: long unbroken text never scrolls sideways at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await fakeTime(page);
  const s = validState();
  s.persons[0].label = '😠'.repeat(40);
  s.points[0].text = 'x'.repeat(500);
  await seed(page, s, '#/people');
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= 320);
  await page.goto(`/#/person/${s.persons[0].id}`);
  await expect(page.getByText('x'.repeat(500))).toBeVisible();
  expect(await fits()).toBe(true);
  await page.goto('/#/history');
  expect(await fits()).toBe(true);
  await startSession(page, new RegExp('😠'.repeat(5)));
  await page.clock.runFor(11_250);
  await expect(page.locator('.now')).toHaveText('x'.repeat(500));
  expect(await fits()).toBe(true);
});
