import { test, expect } from '@playwright/test';
import { addPerson } from './helpers';

test('AC48 (fields and URLs): every text field is locked down; nothing user-written reaches URLs or titles', async ({ page }) => {
  const seen: string[] = [];
  page.on('framenavigated', (f) => seen.push(f.url()));
  await addPerson(page, 'Kevin', ['he is late']);
  await page.getByRole('listitem').filter({ hasText: 'he is late' }).getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Edit person' }).click();
  for (const hash of ['#/people', '#/groups']) {
    await page.goto('/' + hash);
    if (hash === '#/people') await page.getByRole('button', { name: 'Add someone' }).click();
    await checkFields(page);
  }
  await page.goto(seen.at(-1)!);
  const snap = await page.evaluate(() => ({ href: location.href, state: JSON.stringify(history.state), title: document.title }));
  for (const v of [...seen, snap.href, snap.state, snap.title]) {
    expect(v).not.toContain('Kevin');
    expect(v).not.toContain('late');
  }
  expect(snap.title).toBe('Haterz');
});

async function checkFields(page: import('@playwright/test').Page) {
  const fields = await page.locator('input:not([type=file]):not([type=checkbox]):not([type=radio]), textarea').evaluateAll((els) =>
    els.map((e) => ({
      autocomplete: e.getAttribute('autocomplete'),
      spellcheck: e.getAttribute('spellcheck'),
      autocorrect: e.getAttribute('autocorrect'),
      autocapitalize: e.getAttribute('autocapitalize'),
      name: e.getAttribute('name'),
      inForm: !!e.closest('form'),
    })),
  );
  expect(fields.length).toBeGreaterThan(0);
  for (const f of fields) {
    expect(f).toEqual({ autocomplete: 'off', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', name: null, inForm: false });
  }
}
