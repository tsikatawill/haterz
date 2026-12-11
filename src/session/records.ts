import { LIMITS, type SessionRecord, type State, type TargetType } from '../domain/types';
import type { KV } from '../store/kv';
import { StorageFailure, type Store } from '../store/store';
import { removeCheckpoint } from './checkpoint';

/** What a session knows when it ends (live) or what its Checkpoint says (recovery). */
export interface RecordDraft {
  id: string;
  started_at: string;
  local_date: string;
  target_type: TargetType;
  group_id: string | null;
  person_ids: string[];
  planned_seconds: number;
  elapsed_ms: number;
}

/** R27: the record to write, or null when none is due. */
export function draftRecord(s: State, d: RecordDraft): Omit<SessionRecord, 'seq'> | null {
  const elapsed_seconds = Math.min(d.planned_seconds, Math.floor(d.elapsed_ms / 1000));
  if (elapsed_seconds < 10) return null;
  if (s.sessions.some((r) => r.id === d.id)) return null;
  const existing = new Set(s.persons.map((p) => p.id));
  const person_ids = d.person_ids.filter((id) => existing.has(id));
  if (person_ids.length === 0) return null;
  const group_id = d.group_id !== null && s.groups.some((g) => g.id === d.group_id) ? d.group_id : null;
  return {
    id: d.id,
    started_at: d.started_at,
    local_date: d.local_date,
    target_type: d.target_type,
    group_id,
    person_ids,
    planned_seconds: d.planned_seconds,
    elapsed_seconds,
    outcome: elapsed_seconds === d.planned_seconds ? 'completed' : 'ended_early',
  };
}

/** Inserts with seq = next_seq; at the R29 cap the lowest-seq record goes first. */
export function insertRecord(s: State, rec: Omit<SessionRecord, 'seq'>): State {
  let sessions = s.sessions;
  if (sessions.length >= LIMITS.sessions) {
    const lowest = sessions.reduce((a, b) => (b.seq < a.seq ? b : a));
    sessions = sessions.filter((r) => r !== lowest);
  }
  return { ...s, sessions: [...sessions, { ...rec, seq: s.next_seq }], next_seq: s.next_seq + 1 };
}

/**
 * R27 + R5: writes the record (insert-if-absent, evicting for R38) and removes the Checkpoint.
 * On a storage failure a live session keeps its Checkpoint; recovery removes it.
 */
export async function finalizeSession(
  store: Store,
  kv: KV,
  d: RecordDraft,
  mode: 'live' | 'recovery',
): Promise<'recorded' | 'skipped' | 'failed'> {
  try {
    const wrote = await store.system(
      (s) => {
        const rec = draftRecord(s, d);
        return rec ? insertRecord(s, rec) : null;
      },
      { evictFor: d.id },
    );
    removeCheckpoint(kv);
    return wrote ? 'recorded' : 'skipped';
  } catch (e) {
    if (!(e instanceof StorageFailure)) throw e;
    if (mode === 'recovery') removeCheckpoint(kv);
    return 'failed';
  }
}
