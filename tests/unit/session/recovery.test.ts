import { test, expect } from 'vitest';
import { recoverCheckpoint, recoverIfFree } from '../../../src/session/recovery';
import { writeCheckpoint } from '../../../src/session/checkpoint';
import { Store } from '../../../src/store/store';
import { CHECKPOINT_KEY, DATA_KEY, SESSION_LOCK, type Checkpoint } from '../../../src/domain/types';
import { MemoryKV, MemoryLocks } from '../fakes';
import { validState, u } from '../fixtures';

const checkpoint = (elapsed_ms: number, id = u(71_000)): Checkpoint => ({
  session_id: id, started_at: '2026-12-11T12:00:00.000Z', local_date: '2026-12-11', target_type: 'person',
  group_id: null, person_ids: [u(1)], planned_seconds: 300, elapsed_ms, status: 'running', updated_at: '2026-12-11T12:01:00.000Z',
});

function setup() {
  const kv = new MemoryKV();
  kv.setItem(DATA_KEY, JSON.stringify(validState()));
  const locks = new MemoryLocks();
  return { kv, locks, store: new Store(kv, locks) };
}

test('no Checkpoint → none', async () => {
  const { kv, locks, store } = setup();
  expect(await recoverIfFree(store, kv, locks)).toBe('none');
});

test('AC33: Checkpoint at 45 000 ms → ended_early 45 and Checkpoint removed; lock released', async () => {
  const { kv, locks, store } = setup();
  writeCheckpoint(kv, checkpoint(45_000));
  expect(await recoverIfFree(store, kv, locks)).toBe('recorded');
  expect(store.state.sessions.at(-1)).toMatchObject({ id: u(71_000), outcome: 'ended_early', elapsed_seconds: 45 });
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  expect(locks.isHeld(SESSION_LOCK)).toBe(false);
});

test('recovery outcome is completed when elapsed_ms ≥ planned', async () => {
  const { kv, store } = setup();
  writeCheckpoint(kv, checkpoint(300_400));
  expect(await recoverCheckpoint(store, kv)).toBe('recorded');
  expect(store.state.sessions.at(-1)).toMatchObject({ outcome: 'completed', elapsed_seconds: 300 });
});

test('AC34: another tab holds haterz:session → busy, Checkpoint untouched, no record', async () => {
  const { kv, locks, store } = setup();
  writeCheckpoint(kv, checkpoint(45_000));
  let release!: () => void;
  const held = locks.request(SESSION_LOCK, {}, () => new Promise<void>((r) => (release = r)));
  expect(await recoverIfFree(store, kv, locks)).toBe('busy');
  expect(kv.getItem(CHECKPOINT_KEY)).not.toBeNull();
  expect(store.state.sessions).toHaveLength(2);
  release();
  await held;
});

test('AC35: an existing completed record is never downgraded by a stale Checkpoint', async () => {
  const { kv, store } = setup();
  const id = u(72_000);
  await store.system((s) => ({
    ...s,
    sessions: [...s.sessions, { id, seq: s.next_seq, started_at: '2026-12-11T12:00:00.000Z', local_date: '2026-12-11', target_type: 'person', group_id: null, person_ids: [u(1)], planned_seconds: 300, elapsed_seconds: 300, outcome: 'completed' }],
    next_seq: s.next_seq + 1,
  }));
  writeCheckpoint(kv, checkpoint(297_000, id));
  expect(await recoverCheckpoint(store, kv)).toBe('skipped');
  const matching = store.state.sessions.filter((r) => r.id === id);
  expect(matching).toHaveLength(1);
  expect(matching[0]).toMatchObject({ outcome: 'completed', elapsed_seconds: 300 });
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
});
