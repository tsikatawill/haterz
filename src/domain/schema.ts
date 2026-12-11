import { EMOJI } from './emoji';
import { cpLen, key, normText } from './text';
import {
  COLOURS,
  DEFAULT_SETTINGS,
  LIMITS,
  type Group,
  type Person,
  type Point,
  type SessionRecord,
  type Settings,
  type State,
} from './types';

/** A strict-schema failure at a JSON path (R32 step 3/4). */
export class SchemaError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`${path} is invalid`);
    this.name = 'SchemaError';
    this.path = path;
  }
}

/** The data was written by a newer app version (schema_version > 1). */
export class NewerVersionError extends Error {
  constructor() {
    super('newer schema_version');
    this.name = 'NewerVersionError';
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Obj = Record<string, unknown>;

function fail(path: string): never {
  throw new SchemaError(path);
}

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Checks `raw` is a plain object whose own keys are all in `known`. */
function object(raw: unknown, path: string, known: readonly string[]): Obj {
  if (!isObj(raw)) fail(path || '(root)');
  for (const k of Object.keys(raw)) {
    if (!known.includes(k)) fail(path ? `${path}.${k}` : k);
  }
  return raw;
}

const at = (path: string, k: string) => (path ? `${path}.${k}` : k);

function int(o: Obj, k: string, path: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const v = o[k];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) fail(at(path, k));
  return v;
}

function bool(o: Obj, k: string, path: string): boolean {
  const v = o[k];
  if (typeof v !== 'boolean') fail(at(path, k));
  return v;
}

function uuid(o: Obj, k: string, path: string): string {
  const v = o[k];
  if (typeof v !== 'string' || !UUID_RE.test(v)) fail(at(path, k));
  return v;
}

function uuidOrNull(o: Obj, k: string, path: string): string | null {
  if (o[k] === null) return null;
  return uuid(o, k, path);
}

function iso(o: Obj, k: string, path: string): string {
  const v = o[k];
  if (typeof v !== 'string' || !ISO_RE.test(v) || Number.isNaN(Date.parse(v))) fail(at(path, k));
  return v;
}

function text(o: Obj, k: string, path: string, max: number): string {
  const v = o[k];
  if (typeof v !== 'string') fail(at(path, k));
  const t = normText(v);
  const n = cpLen(t);
  if (n < 1 || n > max) fail(at(path, k));
  return t;
}

function oneOf<T extends string>(o: Obj, k: string, path: string, values: readonly T[]): T {
  const v = o[k];
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) fail(at(path, k));
  return v as T;
}

function uuidList(o: Obj, k: string, path: string, min: number, max: number): string[] {
  const v = o[k];
  if (!Array.isArray(v) || v.length < min || v.length > max) fail(at(path, k));
  const out: string[] = [];
  v.forEach((id) => {
    if (typeof id !== 'string' || !UUID_RE.test(id) || out.includes(id)) fail(at(path, k));
    out.push(id);
  });
  return out;
}

function array(o: Obj, k: string): unknown[] {
  const v = o[k];
  if (!Array.isArray(v)) fail(k);
  return v;
}

function timestamps(o: Obj, path: string): { created_at: string; updated_at: string } {
  const created_at = iso(o, 'created_at', path);
  const updated_at = iso(o, 'updated_at', path);
  if (updated_at < created_at) fail(at(path, 'updated_at'));
  return { created_at, updated_at };
}

const PERSON_KEYS = ['id', 'label', 'emoji', 'colour', 'status', 'archived_at', 'created_at', 'updated_at'] as const;
const POINT_KEYS = ['id', 'person_id', 'text', 'seq', 'created_at', 'updated_at'] as const;
const GROUP_KEYS = ['id', 'name', 'person_ids', 'created_at', 'updated_at'] as const;
const RECORD_KEYS = [
  'id', 'seq', 'started_at', 'local_date', 'target_type', 'group_id',
  'person_ids', 'planned_seconds', 'elapsed_seconds', 'outcome',
] as const;
const SETTINGS_KEYS = ['ambient_sound', 'last_duration_seconds', 'storage_banner_dismissed'] as const;
const STATE_KEYS = [
  'schema_version', 'state_id', 'rev', 'next_seq', 'persons', 'points', 'groups', 'sessions', 'settings',
] as const;

function person(raw: unknown, path: string): Person {
  const o = object(raw, path, PERSON_KEYS);
  const id = uuid(o, 'id', path);
  const label = text(o, 'label', path, LIMITS.labelMax);
  let emoji: string | null = null;
  if (o.emoji !== null) {
    if (typeof o.emoji !== 'string' || !EMOJI.includes(o.emoji)) fail(at(path, 'emoji'));
    emoji = o.emoji;
  }
  const colour = oneOf(o, 'colour', path, COLOURS);
  const status = oneOf(o, 'status', path, ['active', 'archived'] as const);
  const archived_at = o.archived_at === null ? null : iso(o, 'archived_at', path);
  if ((status === 'archived') !== (archived_at !== null)) fail(at(path, 'archived_at'));
  return { id, label, emoji, colour, status, archived_at, ...timestamps(o, path) };
}

function point(raw: unknown, path: string): Point {
  const o = object(raw, path, POINT_KEYS);
  const id = uuid(o, 'id', path);
  const person_id = uuid(o, 'person_id', path);
  const t = text(o, 'text', path, LIMITS.pointMax);
  const seq = int(o, 'seq', path, 1);
  return { id, person_id, text: t, seq, ...timestamps(o, path) };
}

function group(raw: unknown, path: string): Group {
  const o = object(raw, path, GROUP_KEYS);
  const id = uuid(o, 'id', path);
  const name = text(o, 'name', path, LIMITS.nameMax);
  const person_ids = uuidList(o, 'person_ids', path, 0, LIMITS.groupMembers);
  return { id, name, person_ids, ...timestamps(o, path) };
}

function record(raw: unknown, path: string): SessionRecord {
  const o = object(raw, path, RECORD_KEYS);
  const id = uuid(o, 'id', path);
  const seq = int(o, 'seq', path, 1);
  const started_at = iso(o, 'started_at', path);
  const local_date = o.local_date;
  if (typeof local_date !== 'string' || !DATE_RE.test(local_date)) fail(at(path, 'local_date'));
  const target_type = oneOf(o, 'target_type', path, ['person', 'group', 'everyone'] as const);
  const group_id = uuidOrNull(o, 'group_id', path);
  if (target_type !== 'group' && group_id !== null) fail(at(path, 'group_id'));
  const person_ids = uuidList(o, 'person_ids', path, 1, LIMITS.persons);
  if (target_type === 'person' && person_ids.length !== 1) fail(at(path, 'person_ids'));
  const planned_seconds = int(o, 'planned_seconds', path, 60, 3600);
  if (planned_seconds % 60 !== 0) fail(at(path, 'planned_seconds'));
  const elapsed_seconds = int(o, 'elapsed_seconds', path, 10, planned_seconds);
  const outcome = oneOf(o, 'outcome', path, ['completed', 'ended_early'] as const);
  if ((outcome === 'completed') !== (elapsed_seconds === planned_seconds)) fail(at(path, 'outcome'));
  return {
    id, seq, started_at, local_date, target_type, group_id,
    person_ids, planned_seconds, elapsed_seconds, outcome,
  };
}

function settings(raw: unknown): Settings {
  const o = object(raw, 'settings', SETTINGS_KEYS);
  const out: Settings = { ...DEFAULT_SETTINGS };
  if ('ambient_sound' in o) out.ambient_sound = bool(o, 'ambient_sound', 'settings');
  if ('last_duration_seconds' in o) {
    out.last_duration_seconds = int(o, 'last_duration_seconds', 'settings', 60, 3600);
    if (out.last_duration_seconds % 60 !== 0) fail('settings.last_duration_seconds');
  }
  if ('storage_banner_dismissed' in o) out.storage_banner_dismissed = bool(o, 'storage_banner_dismissed', 'settings');
  return out;
}

/** Cross-entity checks: uniqueness, references, seq, limits (§4, R8–R14, R29). */
function crossCheck(s: State): void {
  if (s.persons.length > LIMITS.persons) fail('persons');
  const personIds = new Set<string>();
  const labelKeys = new Set<string>();
  s.persons.forEach((p, i) => {
    if (personIds.has(p.id)) fail(`persons[${i}].id`);
    personIds.add(p.id);
    const k = key(p.label);
    if (labelKeys.has(k)) fail(`persons[${i}].label`);
    labelKeys.add(k);
  });

  const pointIds = new Set<string>();
  const pointSeqs = new Set<number>();
  const perPerson = new Map<string, number>();
  s.points.forEach((p, i) => {
    if (pointIds.has(p.id)) fail(`points[${i}].id`);
    pointIds.add(p.id);
    if (!personIds.has(p.person_id)) fail(`points[${i}].person_id`);
    if (pointSeqs.has(p.seq) || p.seq >= s.next_seq) fail(`points[${i}].seq`);
    pointSeqs.add(p.seq);
    const n = (perPerson.get(p.person_id) ?? 0) + 1;
    if (n > LIMITS.pointsPerPerson) fail(`points[${i}]`);
    perPerson.set(p.person_id, n);
  });

  if (s.groups.length > LIMITS.groups) fail('groups');
  const groupIds = new Set<string>();
  const nameKeys = new Set<string>();
  s.groups.forEach((g, i) => {
    if (groupIds.has(g.id)) fail(`groups[${i}].id`);
    groupIds.add(g.id);
    const k = key(g.name);
    if (nameKeys.has(k)) fail(`groups[${i}].name`);
    nameKeys.add(k);
    if (g.person_ids.some((id) => !personIds.has(id))) fail(`groups[${i}].person_ids`);
  });

  if (s.sessions.length > LIMITS.sessions) fail('sessions');
  const recordIds = new Set<string>();
  const recordSeqs = new Set<number>();
  s.sessions.forEach((r, i) => {
    if (recordIds.has(r.id)) fail(`sessions[${i}].id`);
    recordIds.add(r.id);
    if (recordSeqs.has(r.seq) || r.seq >= s.next_seq) fail(`sessions[${i}].seq`);
    recordSeqs.add(r.seq);
    if (r.group_id !== null && !groupIds.has(r.group_id)) fail(`sessions[${i}].group_id`);
    if (r.person_ids.some((id) => !personIds.has(id))) fail(`sessions[${i}].person_ids`);
  });
}

/**
 * Strictly validates stored or imported data and returns a fresh State built
 * only from known fields, with all user text NFC-normalised and trimmed.
 * Throws NewerVersionError for schema_version > 1, SchemaError otherwise.
 */
export function validateState(raw: unknown): State {
  if (isObj(raw) && typeof raw.schema_version === 'number' && raw.schema_version > 1) {
    throw new NewerVersionError();
  }
  const o = object(raw, '', STATE_KEYS);
  if (o.schema_version !== 1) fail('schema_version');
  const state_id = uuid(o, 'state_id', '');
  const rev = int(o, 'rev', '', 1);
  const next_seq = int(o, 'next_seq', '', 1);
  const persons = array(o, 'persons').map((p, i) => person(p, `persons[${i}]`));
  const points = array(o, 'points').map((p, i) => point(p, `points[${i}]`));
  const groups = array(o, 'groups').map((g, i) => group(g, `groups[${i}]`));
  const sessions = array(o, 'sessions').map((r, i) => record(r, `sessions[${i}]`));
  const st = settings(o.settings);
  const state: State = { schema_version: 1, state_id, rev, next_seq, persons, points, groups, sessions, settings: st };
  crossCheck(state);
  return state;
}
