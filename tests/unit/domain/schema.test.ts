import { test, expect } from 'vitest';
import { validateState, SchemaError, NewerVersionError } from '../../../src/domain/schema';
import { validState, u } from '../fixtures';

const clone = (o: unknown): any => JSON.parse(JSON.stringify(o));

function pathOf(raw: unknown): string {
  try {
    validateState(raw);
  } catch (e) {
    expect(e).toBeInstanceOf(SchemaError);
    expect((e as SchemaError).message).toBe(`${(e as SchemaError).path} is invalid`);
    return (e as SchemaError).path;
  }
  throw new Error('expected SchemaError');
}

test('accepts validState and returns fresh, equal objects', () => {
  const raw = clone(validState());
  const out = validateState(raw);
  expect(out).toEqual(validState());
  expect(out.persons[0]).not.toBe(raw.persons[0]);
  expect(out.settings).not.toBe(raw.settings);
});

test('AC52: __proto__ key in a Person is rejected without pollution', () => {
  const text = JSON.stringify(validState()).replace('"label":"Kevin"', '"__proto__":{"x":1},"label":"Kevin"');
  expect(pathOf(JSON.parse(text))).toBe('persons[0].__proto__');
  expect(({} as any).x).toBeUndefined();
});

test('AC52: unknown key nickname', () => {
  const s = clone(validState());
  s.persons[0].nickname = 'K';
  expect(pathOf(s)).toBe('persons[0].nickname');
});

test('AC52: labels "Kevin" and "kevin " collide after normalisation', () => {
  const s = clone(validState());
  s.persons[1].label = 'kevin ';
  expect(pathOf(s)).toBe('persons[1].label');
});

test('AC52: record with elapsed_seconds 5', () => {
  const s = clone(validState());
  s.sessions[1].elapsed_seconds = 5;
  expect(pathOf(s)).toBe('sessions[1].elapsed_seconds');
});

test('AC52: person record with 2 person_ids', () => {
  const s = clone(validState());
  s.sessions[0].person_ids = [u(1), u(2)];
  expect(pathOf(s)).toBe('sessions[0].person_ids');
});

test('AC9: colour pink and emoji outside the list', () => {
  const a = clone(validState());
  a.persons[0].colour = 'pink';
  expect(pathOf(a)).toBe('persons[0].colour');
  const b = clone(validState());
  b.persons[0].emoji = '🦄x';
  expect(pathOf(b)).toBe('persons[0].emoji');
});

test('schema_version 2 → NewerVersionError; 0 → schema_version invalid', () => {
  const s = clone(validState());
  s.schema_version = 2;
  expect(() => validateState(s)).toThrow(NewerVersionError);
  s.schema_version = 0;
  expect(pathOf(s)).toBe('schema_version');
});

test('missing settings fields take defaults; an extra settings key is invalid', () => {
  const s = clone(validState());
  s.settings = { ambient_sound: true };
  expect(validateState(s).settings).toEqual({ ambient_sound: true, last_duration_seconds: 300, storage_banner_dismissed: false });
  s.settings.theme = 'x';
  expect(pathOf(s)).toBe('settings.theme');
});

test('top-level non-object → (root)', () => {
  expect(pathOf([])).toBe('(root)');
  expect(pathOf(null)).toBe('(root)');
});

test('text is normalised before checks and stored NFC', () => {
  const s = clone(validState());
  s.persons[0].label = '  Renée ';
  expect(validateState(s).persons[0].label).toBe('Renée');
});

test('references, seq and invariants', () => {
  const dangling = clone(validState());
  dangling.points[0].person_id = u(77);
  expect(pathOf(dangling)).toBe('points[0].person_id');

  const seqDup = clone(validState());
  seqDup.points[1].seq = 1;
  expect(pathOf(seqDup)).toBe('points[1].seq');

  const seqHigh = clone(validState());
  seqHigh.next_seq = 3;
  expect(pathOf(seqHigh)).toBe('points[2].seq');

  const outcome = clone(validState());
  outcome.sessions[1].outcome = 'completed';
  expect(pathOf(outcome)).toBe('sessions[1].outcome');

  const time = clone(validState());
  time.persons[1].updated_at = '2026-11-01T10:00:00.000Z';
  expect(pathOf(time)).toBe('persons[1].updated_at');

  const archived = clone(validState());
  archived.persons[0].status = 'archived';
  expect(pathOf(archived)).toBe('persons[0].archived_at');

  const badId = clone(validState());
  badId.persons[0].id = 'not-a-uuid';
  expect(pathOf(badId)).toBe('persons[0].id');

  const everyoneGroup = clone(validState());
  everyoneGroup.sessions[1].group_id = u(20);
  expect(pathOf(everyoneGroup)).toBe('sessions[1].group_id');
});

test('limits: 51st point of one person', () => {
  const s = clone(validState());
  for (let i = 0; i < 49; i++) {
    s.points.push({ id: u(1000 + i), person_id: u(1), text: 'x', seq: 100 + i, created_at: s.points[0].created_at, updated_at: s.points[0].updated_at });
  }
  s.next_seq = 1000;
  expect(pathOf(s)).toBe('points[51]');
});

test('stored state needs a uuid state_id and rev ≥ 1', () => {
  const s = clone(validState());
  s.state_id = null;
  expect(pathOf(s)).toBe('state_id');
  const r = clone(validState());
  r.rev = 0;
  expect(pathOf(r)).toBe('rev');
});
