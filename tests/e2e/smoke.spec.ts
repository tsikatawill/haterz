import { test, expect } from '@playwright/test';
import { CSP, watchViolations } from './csp';

test('app loads under R34 headers with no CSP violations', async ({ page }) => {
  const violations = watchViolations(page);
  const resp = await page.goto('/');
  const h = resp!.headers();
  expect(h['content-security-policy']).toBe(CSP);
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['permissions-policy']).toBe('camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  await expect(page).toHaveTitle('Haterz');
  await expect(page.getByRole('heading', { name: 'Haterz' })).toBeVisible();
  expect(violations).toEqual([]);
});
