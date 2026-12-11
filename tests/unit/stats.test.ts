import { test, expect } from 'vitest';
import { computeStats, historyOrder } from '../../src/stats';
import type { SessionRecord, State } from '../../src/domain/types';
import { validState, u } from './fixtures';

let n = 0;
function rec(local_date: string, elapsed: number, person_ids = [u(1)], seq = ++n, started_at = '2026-12-01T10:00:00.000Z'): SessionRecord {
  return { id: u(50_000 + seq), seq, started_at, local_date, target_type: person_ids.length > 1 ? 'everyone' : 'person', group_id: null, person_ids, planned_seconds: 60, elapsed_seconds: elapsed, outcome: elapsed === 60 ? 'completed' : 'ended_early' };
}
const withSessions = (sessions: SessionRecord[]): State => ({ ...validState(), sessions, next_seq: 100_000 });

test('AC37', () => {
  const s = withSessions([rec('2026-12-08', 59), rec('2026-12-09', 30), rec('2026-12-11', 60)]);
  expect(computeStats(s, '2026-12-11')).toMatchObject({ total: 3, minutes: 2, currentStreak: 1, longestStreak: 2 });
});

test('AC38: streak may end yesterday', () => {
  const s = withSessions([rec('2026-12-09', 60), rec('2026-12-10', 60)]);
  expect(computeStats(s, '2026-12-11').currentStreak).toBe(2);
  expect(computeStats(s, '2026-12-12').currentStreak).toBe(0);
});

test('streaks cross month and year boundaries', () => {
  const s = withSessions([rec('2026-12-31', 60), rec('2027-01-01', 60), rec('2027-01-01', 60), rec('2027-01-02', 60)]);
  expect(computeStats(s, '2027-01-02')).toMatchObject({ currentStreak: 3, longestStreak: 3, total: 4 });
});

test('AC67: sessions per person', () => {
  const s = withSessions([rec('2026-12-01', 60, [u(1)]), rec('2026-12-01', 60, [u(1), u(2)]), rec('2026-12-01', 60, [u(2)])]);
  expect(computeStats(s, '2026-12-11').perPerson).toEqual({ [u(1)]: 2, [u(2)]: 2 });
});

test('empty history', () => {
  expect(computeStats(withSessions([]), '2026-12-11')).toEqual({ total: 0, minutes: 0, perPerson: {}, currentStreak: 0, longestStreak: 0 });
});

test('AC68: history lists by seq descending regardless of started_at', () => {
  const s = withSessions([rec('2026-12-01', 60, [u(1)], 10, '2026-12-01T12:00:00.000Z'), rec('2026-12-01', 60, [u(1)], 11, '2026-12-01T11:00:00.000Z')]);
  expect(historyOrder(s).map((r) => r.seq)).toEqual([11, 10]);
});
