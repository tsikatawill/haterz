import { test, expect } from 'vitest';
import { isEligible, snapshotQueue, buildCycle, cryptoRandInt, AFFIRMATION } from '../../../src/session/queue';
import * as ops from '../../../src/domain/ops';
import { emptyState, type State } from '../../../src/domain/types';
import { fixedCtx } from '../fakes';
import { expectAppError } from '../helpers';

function build() {
  let s: State = emptyState();
  const add = (label: string) => {
    const r = ops.createPerson(s, fixedCtx(), { label, emoji: null, colour: 'grey' });
    s = r.state;
    return r.id;
  };
  const pat = add('Pat');
  const quinn = add('Quinn');
  const empty = add('Empty');
  const old = add('Old');
  for (const t of ['p1', 'p2', 'p3']) s = ops.addPoint(s, fixedCtx(), pat, t).state;
  for (const t of ['q1', 'q2']) s = ops.addPoint(s, fixedCtx(), quinn, t).state;
  s = ops.addPoint(s, fixedCtx(), old, 'o1').state;
  s = ops.archivePerson(s, fixedCtx(), old);
  const g = (name: string, members: string[]) => {
    const r = ops.createGroup(s, fixedCtx(), name);
    s = r.state;
    for (const m of members) s = ops.addMember(s, fixedCtx(), r.id, m);
    return r.id;
  };
  const both = g('Both', [pat, quinn, old]);
  const emptyOnly = g('EmptyOnly', [empty]);
  const archivedOnly = g('ArchivedOnly', [old]);
  const none = g('None', []);
  return { s: () => s, set: (n: State) => (s = n), pat, quinn, empty, old, both, emptyOnly, archivedOnly, none };
}

test('AFFIRMATION is verbatim', () => {
  expect(AFFIRMATION).toBe('You are better than everyone you hate.');
});

test('AC20: ineligible targets', () => {
  const f = build();
  const s = f.s();
  expect(isEligible(s, { type: 'person', personId: f.empty })).toBe(false);
  expect(isEligible(s, { type: 'person', personId: f.old })).toBe(false);
  expect(isEligible(s, { type: 'group', groupId: f.emptyOnly })).toBe(false);
  expect(isEligible(s, { type: 'group', groupId: f.archivedOnly })).toBe(false);
  expect(isEligible(s, { type: 'group', groupId: f.none })).toBe(false);
  expect(isEligible(s, { type: 'person', personId: f.pat })).toBe(true);
  expect(isEligible(s, { type: 'group', groupId: f.both })).toBe(true);
  expect(isEligible(s, { type: 'everyone' })).toBe(true);
  expect(isEligible(emptyState(), { type: 'everyone' })).toBe(false);
  expectAppError(() => snapshotQueue(s, { type: 'group', groupId: f.archivedOnly }), 'NO_POINTS');
  expectAppError(() => snapshotQueue(s, { type: 'person', personId: f.empty }), 'NO_POINTS');
});

test('group snapshot: active members only, items by seq, person_ids in item order', () => {
  const f = build();
  const q = snapshotQueue(f.s(), { type: 'group', groupId: f.both });
  expect(q.target_type).toBe('group');
  expect(q.group_id).toBe(f.both);
  expect(q.items.map((i) => i.text)).toEqual(['p1', 'p2', 'p3', 'q1', 'q2']);
  expect(q.person_ids).toEqual([f.pat, f.quinn]);
  const e = snapshotQueue(f.s(), { type: 'everyone' });
  expect(e.group_id).toBeNull();
  expect(e.person_ids).toEqual([f.pat, f.quinn]);
});

test('AC24: Fisher–Yates with a stubbed RNG; each item once as "{label}: {text}"', () => {
  const f = build();
  const q = snapshotQueue(f.s(), { type: 'group', groupId: f.both });
  const seq = [0, 3, 0, 1];
  const asked: number[] = [];
  const cycle = buildCycle(q, (n) => {
    asked.push(n);
    return seq.shift()!;
  });
  expect(asked).toEqual([5, 4, 3, 2]);
  expect(cycle).toEqual(['Pat: p3', 'Pat: p2', 'Quinn: q2', 'Quinn: q1', 'Pat: p1']);
});

test('AC15/AC68: person cycle follows seq, not timestamps', () => {
  const f = build();
  let s = ops.editPoint(f.s(), fixedCtx('2030-01-01T00:00:00.000Z'), f.s().points[1].id, 'p2 edited');
  s = { ...s, points: s.points.map((p, i) => (i === 0 ? { ...p, created_at: '2031-01-01T00:00:00.000Z', updated_at: '2031-01-01T00:00:00.000Z' } : p)) };
  const q = snapshotQueue(s, { type: 'person', personId: f.pat });
  expect(q.person_ids).toEqual([f.pat]);
  expect(buildCycle(q, () => 0)).toEqual(['p1', 'p2 edited', 'p3']);
});

test('AC22: the snapshot is unaffected by later edits', () => {
  const f = build();
  const q = snapshotQueue(f.s(), { type: 'person', personId: f.pat });
  ops.editPoint(f.s(), fixedCtx(), f.s().points[0].id, 'changed');
  const renamed = ops.editPerson(f.s(), fixedCtx(), f.pat, { label: 'Patricia', emoji: null, colour: 'grey' });
  expect(renamed.persons[0].label).toBe('Patricia');
  expect(q.items[0]).toEqual({ personId: f.pat, label: 'Pat', text: 'p1' });
});

test('AC16: a deleted point is not in the next queue', () => {
  const f = build();
  const s = ops.deletePoint(f.s(), fixedCtx(), f.s().points[0].id);
  expect(snapshotQueue(s, { type: 'person', personId: f.pat }).items.map((i) => i.text)).toEqual(['p2', 'p3']);
});

test('missing target → INVALID_STATE', () => {
  expectAppError(() => snapshotQueue(emptyState(), { type: 'group', groupId: 'nope' }), 'INVALID_STATE');
});

test('cryptoRandInt stays in range', () => {
  for (let i = 0; i < 500; i++) {
    const v = cryptoRandInt(7);
    expect(Number.isInteger(v) && v >= 0 && v < 7).toBe(true);
  }
  expect(cryptoRandInt(1)).toBe(0);
});
