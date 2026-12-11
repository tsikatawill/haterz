import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { PREVIEW_HEADERS } from '../../vite.config';
import { addPerson, fakeTime } from './helpers';
import { staticServer } from './static-server';

const R34 = Object.fromEntries(Object.entries(PREVIEW_HEADERS).map(([k, v]) => [k.toLowerCase(), v]));
const pick = (h: Record<string, string>) => Object.fromEntries(Object.keys(R34).map((k) => [k, h[k]]));

async function swReady(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Wait for the SW to control the page (first load is uncontrolled; a reload is).
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test('AC44: R34 headers online and offline; register("/x.js") is a Trusted Types error', async ({ page, context }) => {
  const online = await page.goto('/');
  expect(pick(online!.headers())).toEqual(R34);
  await swReady(page);
  await context.setOffline(true);
  const offline = await page.reload();
  expect(pick(offline!.headers())).toEqual(R34);
  await expect(page.getByRole('heading', { name: 'Haterz' })).toBeVisible();
  const err = await page.evaluate(() =>
    navigator.serviceWorker.register('/x.js').then(
      () => 'registered',
      (e: Error) => e.name,
    ).catch((e: Error) => e.name),
  ).catch((e: Error) => e.message);
  expect(err).toContain('TypeError');
  await context.setOffline(false);
});

test('AC46 (cache): one cache holding exactly the app shell and the ambient loop', async ({ page }) => {
  await page.goto('/');
  await swReady(page);
  const { keys, paths } = await page.evaluate(async () => {
    const keys = await caches.keys();
    const c = await caches.open(keys[0]);
    return { keys, paths: (await c.keys()).map((r) => new URL(r.url).pathname).sort() };
  });
  expect(keys).toHaveLength(1);
  expect(keys[0]).toMatch(/^[0-9a-f]{12}$/);
  expect(paths).toContain('/');
  expect(paths).toContain('/ambient.m4a');
  expect(paths).toContain('/manifest.webmanifest');
  expect(paths).not.toContain('/sw.js');
  for (const p of paths) expect(p).toMatch(/^\/(|index\.html|assets\/[\w.-]+\.(js|css)|[\w.-]+\.(png|svg|m4a|webmanifest|txt))$/);
});

test('AC31: /LICENSES.txt lists the ambient loop and its licence', async ({ request }) => {
  const txt = await (await request.get('/LICENSES.txt')).text();
  expect(txt).toContain('ambient.m4a');
  expect(txt).toContain('CC0');
  expect(txt).toContain('Preact');
});

test('manifest: name, start_url and scope', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m).toMatchObject({ name: 'Haterz', short_name: 'Haterz', start_url: '/', scope: '/', display: 'standalone' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
});

test('AC3: a run of the flows makes only same-origin GETs of static paths, none with user text', async ({ page }) => {
  const seen: { method: string; url: string }[] = [];
  page.on('request', (r) => seen.push({ method: r.method(), url: r.url() }));
  await fakeTime(page);
  await addPerson(page, 'Zorblax', ['snorkelwhistle']);
  await page.goto('/#/groups');
  await page.getByLabel('Group name').fill('Quuxgroup');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByRole('heading', { name: 'Quuxgroup' })).toBeVisible();
  await page.goto('/#/session');
  await page.getByRole('button', { name: /Zorblax/ }).click();
  await page.getByRole('button', { name: '1 min', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(15_000);
  await page.getByRole('button', { name: 'End' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/#/history');
  await page.goto('/#/settings');
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  expect(seen.length).toBeGreaterThan(0);
  for (const r of seen) {
    expect(r.url).not.toMatch(/Zorblax|snorkelwhistle|Quuxgroup/);
    if (r.url.startsWith('blob:') || r.url.startsWith('data:')) continue;
    const u = new URL(r.url);
    expect(r.method).toBe('GET');
    expect(u.origin).toBe('http://localhost:4173');
    expect(u.search).toBe('');
    expect(u.pathname).toMatch(/^\/[\w./-]*$/);
  }
});

test.describe('AC46 (update)', () => {
  test.setTimeout(180_000);
  test('a new version waits until every tab is closed', async ({ context }) => {
    const build = (id: string) =>
      execSync(`npx vite build --outDir dist-e2e-${id} --emptyOutDir`, { env: { ...process.env, VITE_BUILD_ID: id }, stdio: 'pipe' });
    build('1');
    build('2');
    let root = 'dist-e2e-1';
    const server = await staticServer(() => root, 4180);
    try {
      const url = 'http://localhost:4180/';
      const buildOf = (p: Page) => p.evaluate(() => document.documentElement.dataset.build);
      const a = await context.newPage();
      await a.goto(url);
      await swReady(a);
      const b = await context.newPage();
      await b.goto(url);
      expect(await buildOf(a)).toBe('1');
      expect(await buildOf(b)).toBe('1');

      root = 'dist-e2e-2';
      await b.reload();
      expect(await buildOf(b)).toBe('1');
      await b.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg!.update();
      });
      await b.reload();
      expect(await buildOf(b)).toBe('1');

      await a.close();
      await b.close();
      await expect
        .poll(
          async () => {
            const c = await context.newPage();
            await c.goto(url);
            const v = await buildOf(c);
            await c.close();
            return v;
          },
          { timeout: 15_000 },
        )
        .toBe('2');
    } finally {
      server.close();
    }
  });
});

test('icons and apple-touch-icon are served', async ({ request }) => {
  const want: Record<string, string> = {
    '/icon-192.png': 'image/png',
    '/icon-512.png': 'image/png',
    '/apple-touch-icon.png': 'image/png',
    '/icon.svg': 'image/svg+xml',
    '/ambient.m4a': 'audio/mp4',
  };
  for (const [p, type] of Object.entries(want)) {
    const r = await request.get(p);
    expect(r.status(), p).toBe(200);
    expect(r.headers()['content-type'], p).toContain(type);
  }
});
