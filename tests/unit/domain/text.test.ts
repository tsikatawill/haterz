import { test, expect } from 'vitest';
import { key, normText, cpLen } from '../../../src/domain/text';
import { EMOJI } from '../../../src/domain/emoji';
import { emptyState, LIMITS, COLOURS, DEFAULT_SETTINGS } from '../../../src/domain/types';
import { localDate } from '../../../src/domain/time';

test('key() folds case including ß → ss', () => {
  expect(key('Straße')).toBe(key('STRASSE'));
  expect(key('Kevin')).toBe(key('kevin'));
});

test('normText NFC-normalises then trims', () => {
  expect(normText('  Renée ')).toBe('Renée');
});

test('cpLen counts code points, not UTF-16 units', () => {
  expect(cpLen('😀'.repeat(40))).toBe(40);
  expect('😀'.repeat(40).length).toBe(80);
});

test('EMOJI has 64 distinct entries', () => {
  expect(EMOJI.length).toBe(64);
  expect(new Set(EMOJI).size).toBe(64);
});

test('emptyState matches §4 defaults', () => {
  expect(emptyState()).toEqual({
    schema_version: 1, state_id: null, rev: 0, next_seq: 1,
    persons: [], points: [], groups: [], sessions: [],
    settings: { ambient_sound: false, last_duration_seconds: 300, storage_banner_dismissed: false },
  });
  expect(emptyState().settings).not.toBe(DEFAULT_SETTINGS);
  expect(LIMITS.budget).toBe(2_400_000);
  expect(COLOURS).toEqual(['red', 'orange', 'amber', 'green', 'teal', 'blue', 'purple', 'grey']);
});

test('localDate is device-local YYYY-MM-DD', () => {
  expect(localDate(new Date(2026, 11, 11, 23, 59))).toBe('2026-12-11');
  expect(localDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
});
