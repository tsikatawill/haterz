import { CHECKPOINT_KEY, type Checkpoint } from '../domain/types';
import type { KV } from '../store/kv';

const KEYS = [
  'session_id', 'started_at', 'local_date', 'target_type', 'group_id',
  'person_ids', 'planned_seconds', 'elapsed_ms', 'status', 'updated_at',
];

function isCheckpoint(v: unknown): v is Checkpoint {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    Object.keys(o).length === KEYS.length &&
    KEYS.every((k) => k in o) &&
    typeof o.session_id === 'string' &&
    typeof o.started_at === 'string' &&
    typeof o.local_date === 'string' &&
    ['person', 'group', 'everyone'].includes(o.target_type as string) &&
    (o.group_id === null || typeof o.group_id === 'string') &&
    Array.isArray(o.person_ids) &&
    o.person_ids.every((x) => typeof x === 'string') &&
    Number.isInteger(o.planned_seconds) &&
    Number.isInteger(o.elapsed_ms) &&
    (o.elapsed_ms as number) >= 0 &&
    (o.status === 'running' || o.status === 'paused') &&
    typeof o.updated_at === 'string'
  );
}

/** The Checkpoint of the session in progress, or null. Unreadable data is removed. */
export function readCheckpoint(kv: KV): Checkpoint | null {
  const raw = kv.getItem(CHECKPOINT_KEY);
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw);
    if (isCheckpoint(v)) return v;
  } catch {
    // fall through
  }
  kv.removeItem(CHECKPOINT_KEY);
  return null;
}

/** Writes the Checkpoint; false if storage refused it (R5). Touches no other key and no lock (R4). */
export function writeCheckpoint(kv: KV, cp: Checkpoint): boolean {
  try {
    kv.setItem(CHECKPOINT_KEY, JSON.stringify(cp));
    return true;
  } catch {
    return false;
  }
}

export function removeCheckpoint(kv: KV): void {
  kv.removeItem(CHECKPOINT_KEY);
}
