import { test, expect } from 'vitest';
import { Store, evictToFit, serializedLength, readStoredState, UnreadableStateError } from '../../../src/store/store';
import * as ops from '../../../src/domain/ops';
import { CHECKPOINT_KEY, DATA_KEY, emptyState, LIMITS, type SessionRecord } from '../../../src/domain/types';
import { MemoryKV, MemoryLocks, fixedCtx, stateOfLength, padPersonId } from '../fakes';
import { expectAppErrorAsync } from '../helpers';
import { validState, u } from '../fixtures';

function tabs(initial = validState()) {
  const kv = new MemoryKV();
  kv.setItem(DATA_KEY, JSON.stringify(initial));
  const locks = new MemoryLocks();
  let n = 0;
  const mk = () => new Store(kv, locks, () => u(500_000 + n++));
  return { kv, locks, A: mk(), B: mk() };
}

const stored = (kv: MemoryKV) => JSON.parse(kv.getItem(DATA_KEY)!);

test('stateOfLength is exact', () => {
  expect(serializedLength(stateOfLength(2_399_900))).toBe(2_399_900);
});

test('first write on an absent key creates state_id and rev 1', async () => {
  const kv = new MemoryKV();
  const store = new Store(kv, new MemoryLocks(), () => u(42));
  expect(store.base()).toEqual({ state_id: null, rev: 0 });
  await store.edit(store.base(), (s) => ops.createPerson(s, fixedCtx(), { label: 'A', emoji: null, colour: 'grey' }));
  expect(stored(kv)).toMatchObject({ state_id: u(42), rev: 1 });
  expect(store.state.persons).toHaveLength(1);
});

test('edit returns the change result', async () => {
  const { A } = tabs();
  const id = await A.edit(A.base(), (s) => ops.createPerson(s, fixedCtx(), { label: 'New', emoji: null, colour: 'grey' }));
  expect(A.state.persons.some((p) => p.id === id)).toBe(true);
});

test('AC4: stale base gets STALE_DATA and the other edit survives', async () => {
  const { kv, A, B } = tabs();
  const bBase = B.base();
  await A.edit(A.base(), (s) => ops.editPoint(s, fixedCtx(), u(10), 'A text'));
  expect(stored(kv).rev).toBe(6);
  B.reload();
  await expectAppErrorAsync(B.edit(bBase, (s) => ops.editPoint(s, fixedCtx(), u(10), 'B text')), 'STALE_DATA');
  expect(stored(kv).points[0].text).toBe('A text');
  expect(stored(kv).rev).toBe(6);
});

test('AC49: a changed state_id defeats a coinciding rev', async () => {
  const { kv, A, B } = tabs({ ...validState(), rev: 3 });
  const frozen = B.base();
  await A.deleteEverything();
  for (const label of ['x', 'y', 'z']) await A.edit(A.base(), (s) => ops.createPerson(s, fixedCtx(), { label, emoji: null, colour: 'grey' }));
  expect(stored(kv).rev).toBe(3);
  expect(stored(kv).state_id).not.toBe(frozen.state_id);
  await expectAppErrorAsync(B.edit(frozen, (s) => s), 'STALE_DATA');
  expect(B.state.persons.map((p) => p.label)).toEqual(['x', 'y', 'z']);
  expect(kv.getItem(DATA_KEY)).not.toContain('Kevin');
});

test('AC50: system writes merge into the latest State and never get STALE_DATA', async () => {
  const { kv, A, B } = tabs();
  await B.edit(B.base(), (s) => ops.editPerson(s, fixedCtx(), u(1), { label: 'Kev', emoji: null, colour: 'grey' }));
  const wrote = await A.system((s) => ops.setLastDuration(s, 1200));
  expect(wrote).toBe(true);
  expect(stored(kv).persons[0].label).toBe('Kev');
  expect(stored(kv).settings.last_duration_seconds).toBe(1200);
  expect(await A.system(() => null)).toBe(false);
});

test('AC5: setItem throwing → STORAGE_FULL; memory restored from storage; storage unchanged', async () => {
  const { kv, A } = tabs();
  const before = kv.getItem(DATA_KEY);
  kv.failOn(DATA_KEY);
  await expectAppErrorAsync(A.edit(A.base(), (s) => ops.addPoint(s, fixedCtx(), u(1), 'new')), 'STORAGE_FULL');
  expect(kv.getItem(DATA_KEY)).toBe(before);
  expect(A.state.points).toHaveLength(3);
});

test('system write failure throws StorageFailure', async () => {
  const { kv, A } = tabs();
  kv.failOn(DATA_KEY);
  await expect(A.system((s) => ops.setLastDuration(s, 60))).rejects.toThrow('StorageFailure');
});

test('AC54: budget check before setItem', async () => {
  const kv = new MemoryKV();
  kv.setItem(DATA_KEY, JSON.stringify(stateOfLength(2_399_900)));
  const store = new Store(kv, new MemoryLocks());
  const calls = kv.setCalls;
  await expectAppErrorAsync(store.edit(store.base(), (s) => ops.addPoint(s, fixedCtx(), padPersonId(99), 'y'.repeat(500))), 'STORAGE_FULL');
  expect(kv.setCalls).toBe(calls);
});

test('AC43: deleteEverything removes both keys and resets memory', async () => {
  const { kv, A } = tabs();
  kv.setItem(CHECKPOINT_KEY, '{}');
  await A.deleteEverything();
  expect(kv.getItem(DATA_KEY)).toBeNull();
  expect(kv.getItem(CHECKPOINT_KEY)).toBeNull();
  expect(A.state).toEqual(emptyState());
});

test('AC42: deleteEverything and replaceAll while haterz:session is held → SESSION_ACTIVE', async () => {
  const { kv, locks, A } = tabs();
  let release!: () => void;
  const held = locks.request('haterz:session', {}, () => new Promise<void>((r) => (release = r)));
  await Promise.resolve();
  await expectAppErrorAsync(A.deleteEverything(), 'SESSION_ACTIVE');
  await expectAppErrorAsync(A.replaceAll(A.base(), validState()), 'SESSION_ACTIVE');
  expect(kv.getItem(DATA_KEY)).not.toBeNull();
  release();
  await held;
});

test('AC41: replaceAll gets a new state_id and rev = current + 1', async () => {
  const { kv, A } = tabs({ ...validState(), rev: 12 });
  const file = { ...validState(), state_id: u(4242), rev: 99, persons: validState().persons.slice(0, 1), points: [], groups: [], sessions: [] };
  await A.replaceAll(A.base(), file);
  const s = stored(kv);
  expect(s.state_id).not.toBe(u(4242));
  expect(s.state_id).not.toBe(validState().state_id);
  expect(s.rev).toBe(13);
  expect(s.persons).toEqual(file.persons);
  expect(A.state).toEqual(s);
});

test('replaceAll checks the base', async () => {
  const { A, B } = tabs();
  const base = B.base();
  await A.edit(A.base(), (s) => ops.clearHistory(s));
  await expectAppErrorAsync(B.replaceAll(base, validState()), 'STALE_DATA');
});

function rec(seq: number, id = u(60_000 + seq)): SessionRecord {
  return { id, seq, started_at: '2026-12-01T10:00:00.000Z', local_date: '2026-12-01', target_type: 'person', group_id: null, person_ids: [padPersonId(0)], planned_seconds: 60, elapsed_seconds: 60, outcome: 'completed' };
}

test('evictToFit removes lowest seq first and never keepId; null when impossible', () => {
  const records = [rec(3), rec(1), rec(2)];
  const s = stateOfLength(LIMITS.budget - 50, records);
  const out = evictToFit({ ...s, sessions: [...s.sessions, rec(999_999, u(1))] }, u(1))!;
  expect(serializedLength(out)).toBeLessThanOrEqual(LIMITS.budget);
  expect(out.sessions.map((r) => r.seq)).toContain(999_999);
  expect(out.sessions.map((r) => r.seq)).not.toContain(1);
  const tooBig = stateOfLength(LIMITS.budget + 10);
  expect(evictToFit(tooBig, u(1))).toBeNull();
});

test('readStoredState: absent → empty; garbage → UnreadableStateError', () => {
  const kv = new MemoryKV();
  expect(readStoredState(kv)).toEqual(emptyState());
  kv.setItem(DATA_KEY, '{bad');
  expect(() => readStoredState(kv)).toThrow(UnreadableStateError);
});

test('subscribers are notified on writes and reloads', async () => {
  const { A } = tabs();
  let calls = 0;
  const off = A.subscribe(() => calls++);
  await A.system((s) => ops.setAmbient(s, true));
  A.reload();
  off();
  await A.system((s) => ops.setAmbient(s, false));
  expect(calls).toBe(2);
});

test('review C1: the Store refuses to write a State that fails validation; storage unchanged', async () => {
  const { kv, A } = tabs();
  const before = kv.getItem(DATA_KEY);
  await expectAppErrorAsync(
    A.edit(A.base(), (s) => ({ ...s, persons: s.persons.map((p, i) => (i === 0 ? { ...p, updated_at: '2000-01-01T00:00:00.000Z' } : p)) })),
    'INVALID_STATE',
  );
  expect(kv.getItem(DATA_KEY)).toBe(before);
  await expect(A.system((s) => ({ ...s, next_seq: -1 }))).rejects.toThrow();
  expect(kv.getItem(DATA_KEY)).toBe(before);
});

test("review I2: a base made stale only by this tab's own writes is accepted", async () => {
  const { kv, A } = tabs();
  const base = A.base();
  await A.edit(base, (s) => ops.editPoint(s, fixedCtx(), u(10), 'first'));
  await A.system((s) => s);
  await A.edit(base, (s) => ops.editPoint(s, fixedCtx(), u(11), 'second'));
  expect(stored(kv).points.map((p: { text: string }) => p.text)).toEqual(expect.arrayContaining(['first', 'second']));
});

test("review I2: first-run base {null, 0} survives this tab's own first system write", async () => {
  const kv = new MemoryKV();
  const A = new Store(kv, new MemoryLocks(), () => u(77));
  const base = A.base();
  await A.system((s) => ops.dismissStorageBanner(s));
  await A.edit(base, (s) => ops.createPerson(s, fixedCtx(), { label: 'A', emoji: null, colour: 'grey' }));
  expect(stored(kv).persons).toHaveLength(1);
});

test('review I2: a write by another tab in between still gives STALE_DATA', async () => {
  const { A, B } = tabs();
  const base = A.base();
  await A.edit(base, (s) => ops.editPoint(s, fixedCtx(), u(10), 'a'));
  B.reload();
  await B.edit(B.base(), (s) => ops.editPoint(s, fixedCtx(), u(10), 'b'));
  await A.edit(A.base(), (s) => s).catch(() => {});
  A.reload();
  await expectAppErrorAsync(A.edit(base, (s) => ops.editPoint(s, fixedCtx(), u(11), 'x')), 'STALE_DATA');
});

test('review I2: a base from before this tab imported or deleted everything is stale', async () => {
  const { A } = tabs();
  const base = A.base();
  await A.replaceAll(base, validState());
  await expectAppErrorAsync(A.edit(base, (s) => s), 'STALE_DATA');
  await A.deleteEverything();
  const fresh = A.base();
  await A.edit(fresh, (s) => ops.createPerson(s, fixedCtx(), { label: 'A', emoji: null, colour: 'grey' }));
  await expectAppErrorAsync(A.edit(base, (s) => s), 'STALE_DATA');
});
