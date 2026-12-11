import { test, expect, vi, afterEach } from 'vitest';
import { exportBackup } from '../../../src/backup/export';
import { readBackupFile, unlockBackup, parseBackupText } from '../../../src/backup/import';
import { ITERATIONS, ENVELOPE_FORMAT } from '../../../src/backup/crypto';
import { expectAppError, expectAppErrorAsync } from '../helpers';
import { validState } from '../fixtures';

afterEach(() => vi.restoreAllMocks());

test('AC39: blank passphrase → plaintext file named by local date, no network', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const out = await exportBackup(validState(), '', '', '2026-12-11');
  expect(out.filename).toBe('backup-2026-12-11.json');
  expect(out.encrypted).toBe(false);
  expect(JSON.parse(await out.blob.text())).toEqual(validState());
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('AC40: an 11 MB file is rejected without being read', async () => {
  const text = vi.fn(() => { throw new Error('read'); });
  const arrayBuffer = vi.fn(() => { throw new Error('read'); });
  const big = { size: 11_000_000, text, arrayBuffer, stream: arrayBuffer, slice: arrayBuffer } as unknown as Blob;
  await expectAppErrorAsync(readBackupFile(big), 'IMPORT_INVALID', { reason: 'File is larger than 10 MB' });
  expect(text).not.toHaveBeenCalled();
  expect(arrayBuffer).not.toHaveBeenCalled();
});

test('AC40: invalid UTF-8, a non-object top level and a newer version', async () => {
  await expectAppErrorAsync(readBackupFile(new Blob([new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])])), 'IMPORT_INVALID');
  await expectAppErrorAsync(readBackupFile(new Blob(['[]'])), 'IMPORT_INVALID', { reason: '(root) is invalid' });
  await expectAppErrorAsync(readBackupFile(new Blob(['{nope'])), 'IMPORT_INVALID', { reason: '(root) is invalid' });
  await expectAppErrorAsync(readBackupFile(new Blob([JSON.stringify({ ...validState(), schema_version: 2 })])), 'IMPORT_INVALID', { reason: 'Backup is from a newer version' });
});

test('a valid plaintext file with a BOM is ready', async () => {
  const step = await readBackupFile(new Blob(['﻿' + JSON.stringify(validState())]));
  expect(step).toEqual({ kind: 'ready', state: validState() });
});

test('exactly 10 MiB is allowed through the size check', async () => {
  const big = { size: 10_485_760, arrayBuffer: async () => new TextEncoder().encode(JSON.stringify(validState())).buffer } as unknown as Blob;
  expect((await readBackupFile(big)).kind).toBe('ready');
});

test('AC52 via file: __proto__ names the JSON path', async () => {
  const text = JSON.stringify(validState()).replace('"label":"Kevin"', '"__proto__":{"x":1},"label":"Kevin"');
  await expectAppErrorAsync(readBackupFile(new Blob([text])), 'IMPORT_INVALID', { reason: 'persons[0].__proto__ is invalid' });
  expect(({} as any).x).toBeUndefined();
});

test('parseBackupText maps errors to reasons', () => {
  expectAppError(() => parseBackupText('{"schema_version":1}'), 'IMPORT_INVALID', { reason: 'state_id is invalid' });
});

test('AC53: encrypted round trip, wrong passphrase, hostile iterations, passphrase rules', async () => {
  const out = await exportBackup(validState(), 'correct horse', 'correct horse', '2026-12-11');
  expect(out.encrypted).toBe(true);
  expect(out.filename).toBe('backup-2026-12-11.json');
  const env = JSON.parse(await out.blob.text());
  expect(Object.keys(env).sort()).toEqual(['ciphertext', 'format', 'iterations', 'iv', 'salt']);
  expect(env.format).toBe(ENVELOPE_FORMAT);
  expect(env.iterations).toBe(ITERATIONS);
  expect(atob(env.salt)).toHaveLength(16);
  expect(atob(env.iv)).toHaveLength(12);
  expect(await out.blob.text()).not.toContain('Kevin');

  const step = await readBackupFile(out.blob);
  expect(step.kind).toBe('needs-passphrase');
  if (step.kind !== 'needs-passphrase') throw new Error();
  expect(await unlockBackup(step.envelope, 'correct horse')).toEqual(validState());
  await expectAppErrorAsync(unlockBackup(step.envelope, 'wrong horse'), 'IMPORT_INVALID', { reason: 'Wrong passphrase or damaged file' });

  const derive = vi.spyOn(crypto.subtle, 'deriveKey');
  const deriveBits = vi.spyOn(crypto.subtle, 'deriveBits');
  await expectAppErrorAsync(readBackupFile(new Blob([JSON.stringify({ ...env, iterations: 10_000_000 })])), 'IMPORT_INVALID');
  await expectAppErrorAsync(readBackupFile(new Blob([JSON.stringify({ ...env, extra: 1 })])), 'IMPORT_INVALID');
  expect(derive).not.toHaveBeenCalled();
  expect(deriveBits).not.toHaveBeenCalled();

  await expectAppErrorAsync(exportBackup(validState(), 'seven77', 'seven77', '2026-12-11'), 'VALIDATION_FAILED', { fields: ['passphrase'] });
  await expectAppErrorAsync(exportBackup(validState(), 'long enough', 'long enougH', '2026-12-11'), 'VALIDATION_FAILED', { fields: ['passphrase'] });
  await expectAppErrorAsync(exportBackup(validState(), 'x'.repeat(129), 'x'.repeat(129), '2026-12-11'), 'VALIDATION_FAILED', { fields: ['passphrase'] });
});

test('each export uses a fresh salt and iv', async () => {
  const a = JSON.parse(await (await exportBackup(validState(), 'correct horse', 'correct horse', 'd')).blob.text());
  const b = JSON.parse(await (await exportBackup(validState(), 'correct horse', 'correct horse', 'd')).blob.text());
  expect(a.salt).not.toBe(b.salt);
  expect(a.iv).not.toBe(b.iv);
});
