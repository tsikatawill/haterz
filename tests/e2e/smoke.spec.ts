import { test, expect } from '@playwright/test';
import { CSP, watchViolations } from './csp';

test('app loads under R34 headers with no CSP violations', async ({ page }) => {
  const violations = await watchViolations(page);
  const resp = await page.goto('/');
  const h = resp!.headers();
  expect(h['content-security-policy']).toBe(CSP);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['permissions-policy']).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  await expect(page).toHaveTitle('Haterz');
  await expect(page.getByRole('heading', { name: 'Haterz' })).toBeVisible();
  expect(await violations.list()).toEqual([]);
});

test('the violation watcher catches a real Trusted Types violation (guards the other assertions)', async ({ page }) => {
  const violations = await watchViolations(page);
  await page.goto('/');
  await page.evaluate(() => {
    try {
      document.body.appendChild(document.createElement('div')).innerHTML = '<b>x</b>';
    } catch {
      /* blocked by Trusted Types */
    }
  });
  await expect.poll(async () => (await violations.list()).join()).toContain('require-trusted-types-for');
});
