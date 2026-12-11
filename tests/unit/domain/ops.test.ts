import { test, expect } from 'vitest';
import * as ops from '../../../src/domain/ops';
import { emptyState, type State } from '../../../src/domain/types';
import { validateState } from '../../../src/domain/schema';
import { expectAppError } from '../helpers';
import { validState, u } from '../fixtures';

let n = 5000;
const ctx = (now = '2026-12-11T12:00:00.000Z'): ops.Ctx => ({ now, uuid: () => u(n++) });
const P = u(1), Q = u(2), G = u(20);
const person = (label: string) => ({ label, emoji: null, colour: 'grey' as const });

function withPersons(count: number, archived = 0): State {
  let s = emptyState();
  for (let i = 0; i < count; i++) {
    const r = ops.createPerson(s, ctx(), person(`p${i}`));
    s = i < archived ? ops.archivePerson(r.state, ctx(), r.id) : r.state;
  }
  return s;
}

test('AC1: blank and 41-code-point labels rejected; 40 accepted', () => {
  expectAppError(() => ops.createPerson(emptyState(), ctx(), person('   ')), 'VALIDATION_FAILED', { fields: ['label'] });
  expectAppError(() => ops.createPerson(emptyState(), ctx(), person('x'.repeat(41))), 'VALIDATION_FAILED', { fields: ['label'] });
  expect(ops.createPerson(emptyState(), ctx(), person('x'.repeat(40))).state.persons).toHaveLength(1);
  expect(ops.createPerson(emptyState(), ctx(), person('😀'.repeat(40))).state.persons).toHaveLength(1);
});

test('createPerson fills §4 fields and does not mutate input', () => {
  const s0 = emptyState();
  const { state, id } = ops.createPerson(s0, ctx(), { label: ' Kev ', emoji: '😠', colour: 'red' });
  expect(state.persons[0]).toEqual({
    id, label: 'Kev', emoji: '😠', colour: 'red', status: 'active', archived_at: null,
    created_at: '2026-12-11T12:00:00.000Z', updated_at: '2026-12-11T12:00:00.000Z',
  });
  expect(s0.persons).toHaveLength(0);
});

test('AC8: duplicates by key(); renaming to own different case is allowed', () => {
  let s = validState();
  expectAppError(() => ops.createPerson(s, ctx(), person('kevin ')), 'DUPLICATE_LABEL');
  s = ops.createPerson(s, ctx(), person('Straße')).state;
  expectAppError(() => ops.createPerson(s, ctx(), person('STRASSE')), 'DUPLICATE_LABEL');
  s = ops.editPerson(s, ctx(), P, person('KEVIN'));
  expect(s.persons.find((p) => p.id === P)!.label).toBe('KEVIN');
  expectAppError(() => ops.editPerson(s, ctx(), P, person('dana')), 'DUPLICATE_LABEL');
});

test('AC65: decomposed vs precomposed é collide; stored NFC', () => {
  const s = ops.createPerson(emptyState(), ctx(), person('Renée')).state;
  expect(s.persons[0].label).toBe('Renée');
  expectAppError(() => ops.createPerson(s, ctx(), person('Renée')), 'DUPLICATE_LABEL');
});

test('AC9: colour pink and emoji outside list', () => {
  expectAppError(() => ops.createPerson(emptyState(), ctx(), { label: 'A', emoji: null, colour: 'pink' as any }), 'VALIDATION_FAILED', { fields: ['colour'] });
  expectAppError(() => ops.createPerson(emptyState(), ctx(), { label: 'A', emoji: '🦄x', colour: 'grey' }), 'VALIDATION_FAILED', { fields: ['emoji'] });
});

test('AC10: 101st person (60 active + 40 archived) → LIMIT_REACHED people', () => {
  const s = withPersons(100, 40);
  expect(s.persons.filter((p) => p.status === 'archived')).toHaveLength(40);
  expectAppError(() => ops.createPerson(s, ctx(), person('new')), 'LIMIT_REACHED', { limit: 'people' });
});

test('AC11: archived person is read-only except group membership', () => {
  const s = ops.archivePerson(validState(), ctx(), P);
  const x = u(10);
  expectAppError(() => ops.addPoint(s, ctx(), P, 'new'), 'INVALID_STATE', { archived: true });
  expectAppError(() => ops.editPoint(s, ctx(), x, 'edit'), 'INVALID_STATE', { archived: true });
  expectAppError(() => ops.deletePoint(s, ctx(), x), 'INVALID_STATE', { archived: true });
  expectAppError(() => ops.editPerson(s, ctx(), P, person('K2')), 'INVALID_STATE', { archived: true });
  const removed = ops.removeMember(s, ctx(), G, P);
  expect(removed.groups[0].person_ids).toEqual([Q]);
  expect(ops.addMember(removed, ctx(), G, P).groups[0].person_ids).toEqual([Q, P]);
});

test('AC12: deletePerson cascades in one State', () => {
  const s = ops.deletePerson(validState(), ctx(), P);
  expect(s.persons.map((p) => p.id)).toEqual([Q]);
  expect(s.points.map((p) => p.person_id)).toEqual([Q]);
  expect(s.groups[0].person_ids).toEqual([Q]);
  expect(s.sessions.map((r) => r.id)).toEqual([u(31)]);
  expect(s.sessions[0].person_ids).toEqual([Q]);
  expect(() => validateState(s)).not.toThrow();
});

test('AC14: 51st point and 501-code-point text rejected', () => {
  let s = ops.createPerson(emptyState(), ctx(), person('A')).state;
  const id = s.persons[0].id;
  for (let i = 0; i < 50; i++) s = ops.addPoint(s, ctx(), id, `p${i}`).state;
  expectAppError(() => ops.addPoint(s, ctx(), id, 'one more'), 'LIMIT_REACHED', { limit: 'points' });
  expectAppError(() => ops.addPoint(validState(), ctx(), Q, 'x'.repeat(501)), 'VALIDATION_FAILED', { fields: ['text'] });
  expectAppError(() => ops.addPoint(validState(), ctx(), Q, '  '), 'VALIDATION_FAILED', { fields: ['text'] });
});

test('R12: new point takes next_seq; edit keeps seq and updates updated_at', () => {
  const r = ops.addPoint(validState(), ctx(), Q, 'd');
  const added = r.state.points.find((p) => p.id === r.id)!;
  expect(added.seq).toBe(6);
  expect(r.state.next_seq).toBe(7);
  const e = ops.editPoint(r.state, ctx('2026-12-12T00:00:00.000Z'), u(11), 'b2');
  const b = e.points.find((p) => p.id === u(11))!;
  expect(b).toMatchObject({ text: 'b2', seq: 2, updated_at: '2026-12-12T00:00:00.000Z' });
});

test('AC16: deletePoint removes it permanently', () => {
  const s = ops.deletePoint(validState(), ctx(), u(10));
  expect(s.points.map((p) => p.id)).toEqual([u(11), u(12)]);
});

test('AC17: group name duplicate, 21st group, member added once', () => {
  let s = validState();
  expectAppError(() => ops.createGroup(s, ctx(), 'work'), 'DUPLICATE_NAME');
  for (let i = 0; i < 19; i++) s = ops.createGroup(s, ctx(), `g${i}`).state;
  expect(s.groups).toHaveLength(20);
  expectAppError(() => ops.createGroup(s, ctx(), 'one more'), 'LIMIT_REACHED', { limit: 'groups' });
  const once = ops.addMember(ops.addMember(validState(), ctx(), G, P), ctx(), G, P);
  expect(once.groups[0].person_ids).toEqual([P, Q]);
  expectAppError(() => ops.createGroup(emptyState(), ctx(), 'x'.repeat(41)), 'VALIDATION_FAILED', { fields: ['name'] });
  expectAppError(() => ops.renameGroup(ops.createGroup(validState(), ctx(), 'Home').state, ctx(), G, 'home'), 'DUPLICATE_NAME');
});

test('AC18: deleteGroup nulls group_id on its records, keeps persons and points', () => {
  const s0 = validState();
  s0.sessions[1] = { ...s0.sessions[1], target_type: 'group', group_id: G };
  const s = ops.deleteGroup(s0, ctx(), G);
  expect(s.groups).toHaveLength(0);
  expect(s.sessions[1].group_id).toBeNull();
  expect(s.persons).toHaveLength(2);
  expect(s.points).toHaveLength(3);
});

test('AC47: archive → restore → restore again is INVALID_STATE', () => {
  const a = ops.archivePerson(validState(), ctx('2026-12-11T13:00:00.000Z'), P);
  expect(a.persons[0]).toMatchObject({ status: 'archived', archived_at: '2026-12-11T13:00:00.000Z' });
  const r = ops.restorePerson(a, ctx(), P);
  expect(r.persons[0]).toMatchObject({ status: 'active', archived_at: null });
  expectAppError(() => ops.restorePerson(r, ctx(), P), 'INVALID_STATE', { archived: undefined });
  expectAppError(() => ops.archivePerson(a, ctx(), P), 'INVALID_STATE');
});

test('missing ids are INVALID_STATE', () => {
  expectAppError(() => ops.deletePerson(validState(), ctx(), u(404)), 'INVALID_STATE');
  expectAppError(() => ops.addPoint(validState(), ctx(), u(404), 'x'), 'INVALID_STATE');
  expectAppError(() => ops.addMember(validState(), ctx(), G, u(404)), 'INVALID_STATE');
});

test('R39: clearHistory empties sessions and keeps the rest', () => {
  const s = ops.clearHistory(validState());
  expect(s.sessions).toEqual([]);
  expect(s.next_seq).toBe(6);
  expect(s.persons).toHaveLength(2);
  expect(s.points).toHaveLength(3);
  expect(s.groups).toHaveLength(1);
});

test('settings ops', () => {
  expect(ops.setAmbient(validState(), true).settings.ambient_sound).toBe(true);
  expect(ops.setLastDuration(validState(), 1200).settings.last_duration_seconds).toBe(1200);
  expect(ops.dismissStorageBanner(validState()).settings.storage_banner_dismissed).toBe(true);
});

test('R16 / AC19: parseDuration', () => {
  for (const bad of ['0', '61', '2.5', '', 'abc', 0, 61, 2.5, -1]) {
    expectAppError(() => ops.parseDuration(bad), 'VALIDATION_FAILED', { fields: ['duration'] });
  }
  expect(ops.parseDuration(20)).toBe(1200);
  expect(ops.parseDuration(' 7 ')).toBe(420);
  expect(ops.parseDuration('60')).toBe(3600);
});

test('every op result is still valid per the strict validator', () => {
  let s = validState();
  s = ops.createPerson(s, ctx(), person('Z')).state;
  s = ops.addPoint(s, ctx(), Q, 'z').state;
  s = ops.createGroup(s, ctx(), 'Gym').state;
  s = ops.archivePerson(s, ctx(), P);
  expect(() => validateState(s)).not.toThrow();
});

test('review C1: edits with the device clock behind created_at keep updated_at ≥ created_at (§8 clock change)', () => {
  const future = '2030-01-01T00:00:00.000Z';
  const base = validState();
  const s: State = {
    ...base,
    persons: base.persons.map((p) => ({ ...p, created_at: future, updated_at: future })),
    points: base.points.map((p) => ({ ...p, created_at: future, updated_at: future })),
    groups: base.groups.map((g) => ({ ...g, created_at: future, updated_at: future })),
  };
  validateState(s);
  const ctx = { now: '2026-12-11T12:00:00.000Z', uuid: () => u(900) };
  const P = s.persons[0].id;
  const G = s.groups[0].id;
  const steps: ((x: State) => State)[] = [
    (x) => ops.editPerson(x, ctx, P, { label: 'Renamed', emoji: null, colour: 'blue' }),
    (x) => ops.editPoint(x, ctx, x.points[0].id, 'edited'),
    (x) => ops.renameGroup(x, ctx, G, 'Renamed group'),
    (x) => ops.removeMember(x, ctx, G, x.groups[0].person_ids[0]),
    (x) => ops.addMember(x, ctx, G, P),
    (x) => ops.archivePerson(x, ctx, P),
    (x) => ops.restorePerson(x, ctx, P),
    (x) => ops.deletePerson(x, ctx, x.persons[1].id),
  ];
  let cur = s;
  for (const step of steps) {
    cur = step(cur);
    expect(() => validateState(JSON.parse(JSON.stringify(cur)))).not.toThrow();
  }
});
