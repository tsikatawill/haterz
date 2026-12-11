import { EMOJI } from './emoji';
import { AppError } from './errors';
import { cpLen, key, normText } from './text';
import { COLOURS, LIMITS, type Colour, type Group, type Person, type State } from './types';

/** Inputs every operation needs from the outside world. */
export interface Ctx {
  now: string;
  uuid: () => string;
}

export interface PersonInput {
  label: string;
  emoji: string | null;
  colour: Colour;
}

const invalid = () => new AppError('INVALID_STATE');

/**
 * A change time that never precedes the item's own timestamps (§4: updated_at ≥ created_at), even when
 * the device clock is behind them (clock moved back, or data imported from a device whose clock ran ahead).
 * ISO-8601 UTC strings of this fixed format order correctly as strings.
 */
function later(now: string, item: { created_at: string; updated_at: string }): string {
  return [now, item.created_at, item.updated_at].reduce((a, b) => (b > a ? b : a));
}
const archivedErr = () => new AppError('INVALID_STATE', { archived: true });

function findPerson(s: State, id: string): Person {
  const p = s.persons.find((x) => x.id === id);
  if (!p) throw invalid();
  return p;
}

function findGroup(s: State, id: string): Group {
  const g = s.groups.find((x) => x.id === id);
  if (!g) throw invalid();
  return g;
}

function activePerson(s: State, id: string): Person {
  const p = findPerson(s, id);
  if (p.status === 'archived') throw archivedErr();
  return p;
}

/** Validates a text field per R1; returns the normalised text or records the failing field. */
function cleanText(raw: unknown, max: number, field: string, fails: string[]): string {
  if (typeof raw !== 'string') {
    fails.push(field);
    return '';
  }
  const t = normText(raw);
  const n = cpLen(t);
  if (n < 1 || n > max) fails.push(field);
  return t;
}

function throwIfFailed(fails: string[]): void {
  if (fails.length) throw new AppError('VALIDATION_FAILED', { fields: fails });
}

function cleanPerson(input: PersonInput): PersonInput {
  const fails: string[] = [];
  const label = cleanText(input.label, LIMITS.labelMax, 'label', fails);
  if (input.emoji !== null && !EMOJI.includes(input.emoji)) fails.push('emoji');
  if (!(COLOURS as readonly string[]).includes(input.colour)) fails.push('colour');
  throwIfFailed(fails);
  return { label, emoji: input.emoji, colour: input.colour };
}

function assertUniqueLabel(s: State, label: string, exceptId: string | null): void {
  const k = key(label);
  if (s.persons.some((p) => p.id !== exceptId && key(p.label) === k)) throw new AppError('DUPLICATE_LABEL');
}

function assertUniqueName(s: State, name: string, exceptId: string | null): void {
  const k = key(name);
  if (s.groups.some((g) => g.id !== exceptId && key(g.name) === k)) throw new AppError('DUPLICATE_NAME');
}

function mapPerson(s: State, id: string, f: (p: Person) => Person): State {
  return { ...s, persons: s.persons.map((p) => (p.id === id ? f(p) : p)) };
}

function mapGroup(s: State, id: string, f: (g: Group) => Group): State {
  return { ...s, groups: s.groups.map((g) => (g.id === id ? f(g) : g)) };
}

// ---- Persons (R8–R11, §5) ----

export function createPerson(s: State, ctx: Ctx, input: PersonInput): { state: State; id: string } {
  const c = cleanPerson(input);
  assertUniqueLabel(s, c.label, null);
  if (s.persons.length >= LIMITS.persons) throw new AppError('LIMIT_REACHED', { limit: 'people' });
  const id = ctx.uuid();
  const person: Person = {
    id, label: c.label, emoji: c.emoji, colour: c.colour, status: 'active',
    archived_at: null, created_at: ctx.now, updated_at: ctx.now,
  };
  return { state: { ...s, persons: [...s.persons, person] }, id };
}

export function editPerson(s: State, ctx: Ctx, id: string, input: PersonInput): State {
  activePerson(s, id);
  const c = cleanPerson(input);
  assertUniqueLabel(s, c.label, id);
  return mapPerson(s, id, (p) => ({ ...p, ...c, updated_at: later(ctx.now, p) }));
}

export function archivePerson(s: State, ctx: Ctx, id: string): State {
  if (findPerson(s, id).status !== 'active') throw invalid();
  return mapPerson(s, id, (p) => ({ ...p, status: 'archived', archived_at: later(ctx.now, p), updated_at: later(ctx.now, p) }));
}

export function restorePerson(s: State, ctx: Ctx, id: string): State {
  if (findPerson(s, id).status !== 'archived') throw invalid();
  return mapPerson(s, id, (p) => ({ ...p, status: 'active', archived_at: null, updated_at: later(ctx.now, p) }));
}

/** R11: removes the person, its points, its group memberships and its history references in one State. */
export function deletePerson(s: State, ctx: Ctx, id: string): State {
  findPerson(s, id);
  return {
    ...s,
    persons: s.persons.filter((p) => p.id !== id),
    points: s.points.filter((p) => p.person_id !== id),
    groups: s.groups.map((g) =>
      g.person_ids.includes(id) ? { ...g, person_ids: g.person_ids.filter((x) => x !== id), updated_at: later(ctx.now, g) } : g,
    ),
    sessions: s.sessions
      .map((r) => (r.person_ids.includes(id) ? { ...r, person_ids: r.person_ids.filter((x) => x !== id) } : r))
      .filter((r) => r.person_ids.length > 0),
  };
}

// ---- Points (R12, R13) ----

function cleanPoint(text: string): string {
  const fails: string[] = [];
  const t = cleanText(text, LIMITS.pointMax, 'text', fails);
  throwIfFailed(fails);
  return t;
}

export function addPoint(s: State, ctx: Ctx, personId: string, text: string): { state: State; id: string } {
  activePerson(s, personId);
  const t = cleanPoint(text);
  if (s.points.filter((p) => p.person_id === personId).length >= LIMITS.pointsPerPerson) {
    throw new AppError('LIMIT_REACHED', { limit: 'points' });
  }
  const id = ctx.uuid();
  const point = { id, person_id: personId, text: t, seq: s.next_seq, created_at: ctx.now, updated_at: ctx.now };
  return { state: { ...s, points: [...s.points, point], next_seq: s.next_seq + 1 }, id };
}

function ownedPoint(s: State, pointId: string) {
  const pt = s.points.find((p) => p.id === pointId);
  if (!pt) throw invalid();
  activePerson(s, pt.person_id);
  return pt;
}

export function editPoint(s: State, ctx: Ctx, pointId: string, text: string): State {
  ownedPoint(s, pointId);
  const t = cleanPoint(text);
  return { ...s, points: s.points.map((p) => (p.id === pointId ? { ...p, text: t, updated_at: later(ctx.now, p) } : p)) };
}

export function deletePoint(s: State, _ctx: Ctx, pointId: string): State {
  ownedPoint(s, pointId);
  return { ...s, points: s.points.filter((p) => p.id !== pointId) };
}

// ---- Groups (R14, R15) ----

function cleanName(name: string): string {
  const fails: string[] = [];
  const t = cleanText(name, LIMITS.nameMax, 'name', fails);
  throwIfFailed(fails);
  return t;
}

export function createGroup(s: State, ctx: Ctx, name: string): { state: State; id: string } {
  const n = cleanName(name);
  assertUniqueName(s, n, null);
  if (s.groups.length >= LIMITS.groups) throw new AppError('LIMIT_REACHED', { limit: 'groups' });
  const id = ctx.uuid();
  const g: Group = { id, name: n, person_ids: [], created_at: ctx.now, updated_at: ctx.now };
  return { state: { ...s, groups: [...s.groups, g] }, id };
}

export function renameGroup(s: State, ctx: Ctx, id: string, name: string): State {
  findGroup(s, id);
  const n = cleanName(name);
  assertUniqueName(s, n, id);
  return mapGroup(s, id, (g) => ({ ...g, name: n, updated_at: later(ctx.now, g) }));
}

export function deleteGroup(s: State, _ctx: Ctx, id: string): State {
  findGroup(s, id);
  return {
    ...s,
    groups: s.groups.filter((g) => g.id !== id),
    sessions: s.sessions.map((r) => (r.group_id === id ? { ...r, group_id: null } : r)),
  };
}

export function addMember(s: State, ctx: Ctx, groupId: string, personId: string): State {
  const g = findGroup(s, groupId);
  findPerson(s, personId);
  if (g.person_ids.includes(personId)) return s;
  return mapGroup(s, groupId, (x) => ({ ...x, person_ids: [...x.person_ids, personId], updated_at: later(ctx.now, x) }));
}

export function removeMember(s: State, ctx: Ctx, groupId: string, personId: string): State {
  const g = findGroup(s, groupId);
  if (!g.person_ids.includes(personId)) return s;
  return mapGroup(s, groupId, (x) => ({ ...x, person_ids: x.person_ids.filter((p) => p !== personId), updated_at: later(ctx.now, x) }));
}

// ---- History and settings (R39, R6, R16, ambient) ----

export function clearHistory(s: State): State {
  return { ...s, sessions: [] };
}

export function setAmbient(s: State, on: boolean): State {
  return { ...s, settings: { ...s.settings, ambient_sound: on } };
}

export function setLastDuration(s: State, seconds: number): State {
  return { ...s, settings: { ...s.settings, last_duration_seconds: seconds } };
}

export function dismissStorageBanner(s: State): State {
  return { ...s, settings: { ...s.settings, storage_banner_dismissed: true } };
}

/** R16: a preset or custom whole number of minutes, 1–60. Returns seconds. */
export function parseDuration(minutes: string | number): number {
  const fail = () => new AppError('VALIDATION_FAILED', { fields: ['duration'] });
  let m: number;
  if (typeof minutes === 'number') m = minutes;
  else {
    const t = minutes.trim();
    if (!/^\d+$/.test(t)) throw fail();
    m = Number(t);
  }
  if (!Number.isInteger(m) || m < 1 || m > 60) throw fail();
  return m * 60;
}
