import { test, expect, vi } from 'vitest';
import { checkGuards, storageBannerNeeded, swScriptURL, rawBackupDownload, registerServiceWorker } from '../../../src/boot/guards';
import { DATA_KEY, emptyState } from '../../../src/domain/types';
import { MemoryKV } from '../fakes';
import { validState } from '../fixtures';

function win(kv: MemoryKV | 'throw-getter' | 'throw-get', locks: unknown = {}) {
  const w: any = { navigator: { locks } };
  Object.defineProperty(w, 'localStorage', {
    get() {
      if (kv === 'throw-getter') throw new DOMException('denied', 'SecurityError');
      if (kv === 'throw-get') return { getItem: () => { throw new Error('nope'); } };
      return kv;
    },
  });
  return w;
}

const kvWith = (v?: string) => {
  const kv = new MemoryKV();
  if (v !== undefined) kv.setItem(DATA_KEY, v);
  kv.setCalls = 0;
  return kv;
};

test('no data and valid data pass', () => {
  expect(checkGuards(win(kvWith()))).toBeNull();
  expect(checkGuards(win(kvWith(JSON.stringify(validState()))))).toBeNull();
});

test('AC59: storage unavailable, then Web Locks missing; nothing written', () => {
  expect(checkGuards(win('throw-getter'))).toEqual({ kind: 'storage-unavailable' });
  expect(checkGuards(win('throw-get'))).toEqual({ kind: 'storage-unavailable' });
  const kv = kvWith(JSON.stringify(validState()));
  expect(checkGuards(win(kv, null))).toEqual({ kind: 'unsupported' });
  expect(kv.setCalls).toBe(0);
});

test('AC60: unreadable data keeps the raw string', () => {
  expect(checkGuards(win(kvWith('{bad')))).toEqual({ kind: 'unreadable', raw: '{bad' });
  expect(checkGuards(win(kvWith(JSON.stringify({ ...validState(), rev: 0 }))))).toMatchObject({ kind: 'unreadable' });
});

test('AC61: newer schema_version', () => {
  expect(checkGuards(win(kvWith(JSON.stringify({ ...validState(), schema_version: 2 }))))).toEqual({ kind: 'newer' });
});

test('AC60: raw export is byte-for-byte', async () => {
  const out = rawBackupDownload('{bad', '2026-12-11');
  expect(out.filename).toBe('backup-raw-2026-12-11.txt');
  expect(await out.blob.text()).toBe('{bad');
});

test('AC6: persistence banner logic', async () => {
  const s = emptyState();
  const dismissed = { ...s, settings: { ...s.settings, storage_banner_dismissed: true } };
  const nav = (v: boolean | undefined) => (v === undefined ? {} : { storage: { persist: async () => v } });
  expect(await storageBannerNeeded(nav(false), s)).toBe(true);
  expect(await storageBannerNeeded(nav(false), dismissed)).toBe(false);
  expect(await storageBannerNeeded(nav(true), s)).toBe(false);
  expect(await storageBannerNeeded(nav(undefined), s)).toBe(true);
  expect(await storageBannerNeeded({ storage: { persist: async () => { throw new Error('x'); } } }, s)).toBe(true);
});

test('R34: the Trusted Types policy allows only /sw.js', () => {
  expect(swScriptURL('/sw.js')).toBe('/sw.js');
  expect(() => swScriptURL('/x.js')).toThrow();
  expect(() => swScriptURL('https://evil.example/sw.js')).toThrow();
});

test('registerServiceWorker goes through the haterz policy when Trusted Types exist', async () => {
  const register = vi.fn(async () => ({}));
  const createPolicy = vi.fn((name: string, rules: { createScriptURL: (s: string) => string }) => ({ createScriptURL: (s: string) => ({ tt: rules.createScriptURL(s) }) }));
  await registerServiceWorker({ navigator: { serviceWorker: { register } }, trustedTypes: { createPolicy } } as any);
  expect(createPolicy).toHaveBeenCalledWith('haterz', expect.anything());
  expect(register).toHaveBeenCalledWith({ tt: '/sw.js' });

  const plain = vi.fn(async () => ({}));
  await registerServiceWorker({ navigator: { serviceWorker: { register: plain } } } as any);
  expect(plain).toHaveBeenCalledWith('/sw.js');
  await expect(registerServiceWorker({ navigator: {} } as any)).resolves.toBeUndefined();
});
