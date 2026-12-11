import { test, expect } from 'vitest';
import { draftRecord, insertRecord, finalizeSession, type RecordDraft } from '../../../src/session/records';
import { readCheckpoint, writeCheckpoint, removeCheckpoint } from '../../../src/session/checkpoint';
import { Store, serializedLength } from '../../../src/store/store';
import * as ops from '../../../src/domain/ops';
import { CHECKPOINT_KEY, DATA_KEY, LIMITS, type Checkpoint, type SessionRecord, type State } from '../../../src/domain/types';
import { MemoryKV, MemoryLocks, fixedCtx, stateOfLength, padPersonId } from '../fakes';
import { validState, u } from '../fixtures';

const SID = u(70_000);
const draft = (over: Partial<RecordDraft> = {}): RecordDraft => ({
  id: SID, started_at: '2026-12-11T12:00:00.000Z', local_date: '2026-12-11', target_type: 'person',
  group_id: null, person_ids: [u(1)], planned_seconds: 60, elapsed_ms: 60_000, ...over,
});

function setup(initial: State = validState()) {
  const kv = new MemoryKV();
  kv.setItem(DATA_KEY, JSON.stringify(initial));
  const locks = new MemoryLocks();
  return { kv, locks, store: new Store(kv, locks) };
}

const cp = (d: RecordDraft, status: 'running' | 'paused' = 'running'): Checkpoint => ({
  session_id: d.id, started_at: d.started_at, local_date: d.local_date, target_type: d.target_type,
  group_id: d.group_id, person_ids: d.person_ids, planned_seconds: d.planned_seconds,
  elapsed_ms: d.elapsed_ms, status, updated_at: '2026-12-11T12:01:00.000Z',
});

test('AC26: 60 000 ms of a 60 s plan → completed, 60', () => {
  expect(draftRecord(validState(), draft())).toMatchObject({ outcome: 'completed', elapsed_seconds: 60 });
});

test('AC32: 9 s → no record; 125.7 s → ended_early 125; only person deleted → no record', async () => {
  expect(draftRecord(validState(), draft({ planned_seconds: 300, elapsed_ms: 9_000 }))).toBeNull();
  expect(draftRecord(validState(), draft({ planned_seconds: 300, elapsed_ms: 125_700 }))).toMatchObject({ outcome: 'ended_early', elapsed_seconds: 125 });
  const gone = ops.deletePerson(validState(), fixedCtx(), u(1));
  expect(draftRecord(gone, draft())).toBeNull();

  const { kv, store } = setup();
  writeCheckpoint(kv, cp(draft({ elapsed_ms: 9_000 })));
  expect(await finalizeSession(store, kv, draft({ elapsed_ms: 9_000 }), 'live')).toBe('skipped');
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  expect(store.state.sessions).toHaveLength(2);
});

test('draftRecord filters deleted persons and a deleted group', () => {
  const r = draftRecord(validState(), draft({ target_type: 'group', group_id: u(404), person_ids: [u(1), u(3)] }))!;
  expect(r.person_ids).toEqual([u(1)]);
  expect(r.group_id).toBeNull();
});

test('draftRecord returns null when the id already exists', () => {
  expect(draftRecord(validState(), draft({ id: u(30) }))).toBeNull();
});

test('insertRecord assigns next_seq and increments it', () => {
  const s = insertRecord(validState(), draftRecord(validState(), draft())!);
  expect(s.sessions.at(-1)).toMatchObject({ id: SID, seq: 6 });
  expect(s.next_seq).toBe(7);
});

test('AC36: at 1000 records the lowest seq is removed first', () => {
  const s0 = validState();
  const many: SessionRecord[] = Array.from({ length: 1000 }, (_, i) => ({ ...s0.sessions[0], id: u(80_000 + i), seq: 1000 + i }));
  const s = insertRecord({ ...s0, sessions: many, next_seq: 5000 }, draftRecord(s0, draft())!);
  expect(s.sessions).toHaveLength(1000);
  expect(s.sessions.some((r) => r.seq === 1000)).toBe(false);
  expect(s.sessions.at(-1)!.id).toBe(SID);
});

test('live finalize writes the record and removes the Checkpoint', async () => {
  const { kv, store } = setup();
  writeCheckpoint(kv, cp(draft()));
  expect(await finalizeSession(store, kv, draft(), 'live')).toBe('recorded');
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  expect(store.state.sessions.at(-1)).toMatchObject({ id: SID, outcome: 'completed' });
});

function recs(n: number): SessionRecord[] {
  return Array.from({ length: n }, (_, i) => ({
    id: u(90_000 + i), seq: 10_000 + i, started_at: '2026-12-01T10:00:00.000Z', local_date: '2026-12-01',
    target_type: 'person' as const, group_id: null, person_ids: [padPersonId(0)], planned_seconds: 60, elapsed_seconds: 60, outcome: 'completed' as const,
  }));
}

test('AC55: 100 units under budget with 50 records → oldest evicted until the new record fits', async () => {
  const { kv, store } = setup(stateOfLength(LIMITS.budget - 100, recs(50)));
  const d = draft({ person_ids: [padPersonId(1)] });
  expect(await finalizeSession(store, kv, d, 'live')).toBe('recorded');
  const s = store.state;
  expect(serializedLength(s)).toBeLessThanOrEqual(LIMITS.budget);
  expect(s.sessions.at(-1)!.id).toBe(SID);
  expect(s.sessions.some((r) => r.seq === 10_000)).toBe(false);
  expect(s.sessions.some((r) => r.seq === 10_049)).toBe(true);
});

test('AC56: no room even without records → live keeps the Checkpoint; recovery removes it', async () => {
  const { kv, store } = setup(stateOfLength(2_399_990));
  const d = draft({ person_ids: [padPersonId(0)] });
  writeCheckpoint(kv, cp(d));
  expect(await finalizeSession(store, kv, d, 'live')).toBe('failed');
  expect(readCheckpoint(kv)?.session_id).toBe(SID);
  expect(await finalizeSession(store, kv, d, 'recovery')).toBe('failed');
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
});

test('checkpoint read/write/remove; invalid data reads as null and is removed', () => {
  const kv = new MemoryKV();
  expect(readCheckpoint(kv)).toBeNull();
  expect(writeCheckpoint(kv, cp(draft()))).toBe(true);
  expect(readCheckpoint(kv)).toEqual(cp(draft()));
  removeCheckpoint(kv);
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  kv.setItem(CHECKPOINT_KEY, '{nope');
  expect(readCheckpoint(kv)).toBeNull();
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  kv.failOn(CHECKPOINT_KEY);
  expect(writeCheckpoint(kv, cp(draft()))).toBe(false);
});
