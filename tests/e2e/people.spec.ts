import { test, expect } from '@playwright/test';
import { addPerson, open, stored } from './helpers';
import { watchViolations } from './csp';

test('AC2: duplicate label keeps the form and the rev', async ({ page }) => {
  await addPerson(page, 'Kevin');
  const rev = (await stored(page)).rev;
  await page.goto('/#/people');
  await page.getByRole('button', { name: 'Add someone' }).click();
  await page.getByLabel('Label').fill('Kevin');
  await page.getByRole('button', { name: 'Save' }).click();
  const err = page.locator('[data-error="DUPLICATE_LABEL"]');
  await expect(err).toHaveText('You already have someone with this label.');
  await expect(page.getByLabel('Label')).toHaveValue('Kevin');
  expect((await stored(page)).rev).toBe(rev);
});

test('AC4: a stale edit in tab B gets STALE_DATA and keeps its input', async ({ context }) => {
  const a = await context.newPage();
  await addPerson(a, 'Kevin', ['original']);
  const url = a.url();
  const b = await context.newPage();
  await b.goto(url);
  const item = (p: typeof a) => p.getByRole('listitem').filter({ hasText: 'original' });
  await item(b).getByRole('button', { name: 'Edit' }).click();
  await b.getByLabel('Edit point').fill('B text');

  await item(a).getByRole('button', { name: 'Edit' }).click();
  await a.getByLabel('Edit point').fill('A text');
  await a.getByRole('button', { name: 'Save point' }).click();
  await expect(a.getByRole('listitem').filter({ hasText: 'A text' })).toBeVisible();

  await expect(b.getByLabel('Edit point')).toHaveValue('B text');
  await b.getByRole('button', { name: 'Save point' }).click();
  await expect(b.locator('[data-error="STALE_DATA"]')).toHaveText('This changed in another tab. Your edit was not saved; check and try again.');
  await expect(b.getByLabel('Edit point')).toHaveValue('B text');
  expect((await stored(b)).points[0].text).toBe('A text');
});

test('AC7: another tab sees a new person within 1 s', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await open(b);
  await addPerson(a, 'X');
  await expect(b.getByRole('link', { name: /X/ })).toBeVisible({ timeout: 1000 });
});

test('AC11 UI: archived person is read-only; restore brings editing back; membership still toggles', async ({ page }) => {
  await addPerson(page, 'Pat', ['p1']);
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived')).toBeVisible();
  await expect(page.getByLabel('New point')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);

  await page.goto('/#/groups');
  await page.getByLabel('Group name').fill('Work');
  await page.getByRole('button', { name: 'Create group' }).click();
  await page.getByRole('button', { name: /Pat/ }).click();
  await expect(page.getByRole('button', { name: /Pat/ })).toHaveAttribute('aria-pressed', 'true');
  expect((await stored(page)).groups[0].person_ids).toHaveLength(1);

  await page.goto('/#/archived');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('No archived people.')).toBeVisible();
  expect((await stored(page)).persons[0].status).toBe('active');
});

test('AC12/AC13: delete person asks first; cancel keeps everything', async ({ page }) => {
  await addPerson(page, 'Kevin', ['a', 'b', 'c']);
  await page.getByRole('button', { name: 'Delete person' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect((await stored(page)).persons).toHaveLength(1);
  await page.getByRole('button', { name: 'Delete person' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'People' })).toBeVisible();
  const s = await stored(page);
  expect(s.persons).toHaveLength(0);
  expect(s.points).toHaveLength(0);
});

test('points: edit, delete with confirmation, limits shown inline', async ({ page }) => {
  await addPerson(page, 'Kevin', ['first']);
  await page.getByLabel('New point').fill('x'.repeat(501));
  await page.getByRole('button', { name: 'Add point' }).click();
  await expect(page.locator('[data-error="VALIDATION_FAILED"]')).toHaveText('Check the highlighted field.');
  await expect(page.getByLabel('New point')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('listitem').filter({ hasText: 'first' }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'first' })).toHaveCount(0);
});

test('AC45: markup in a label is shown literally', async ({ page }) => {
  const violations = await watchViolations(page);
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss();
  });
  const evil = '<img src=x onerror=alert(1)>';
  await addPerson(page, evil, ['<b>bold</b>']);
  await page.goto('/#/people');
  await expect(page.getByRole('link', { name: evil })).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
  await page.goto('/#/groups');
  await page.getByLabel('Group name').fill('<script>alert(2)</script>');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByText('<script>alert(2)</script>').first()).toBeVisible();
  expect(dialogs).toBe(0);
  expect(await violations.list()).toEqual([]);
});

test('Review Focus 2: double-clicking Save stores one person and no error', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add someone' }).click();
  await page.getByLabel('Label').fill('Once');
  await page.getByRole('button', { name: 'Save' }).dblclick();
  await expect(page.getByRole('heading', { level: 2, name: 'Once' })).toBeVisible();
  await expect(page.locator('[data-error]')).toHaveCount(0);
  expect((await stored(page)).persons).toHaveLength(1);
});

test('groups: duplicate name, rename and delete with confirmation', async ({ page }) => {
  await open(page, '#/groups');
  await page.getByLabel('Group name').fill('Work');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Work' })).toBeVisible();
  await page.goto('/#/groups');
  await page.getByLabel('Group name').fill('work');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.locator('[data-error="DUPLICATE_NAME"]')).toBeVisible();
  await page.getByRole('link', { name: 'Work' }).click();
  await page.getByLabel('Rename group').fill('Office');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Office' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete group' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No groups yet.')).toBeVisible();
});
