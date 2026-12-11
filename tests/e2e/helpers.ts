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
