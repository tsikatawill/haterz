import { SESSION_LOCK } from '../domain/types';
import type { KV, Locks } from '../store/kv';
import type { Store } from '../store/store';
import { readCheckpoint } from './checkpoint';
import { finalizeSession } from './records';

export type RecoveryResult = 'none' | 'recorded' | 'skipped' | 'failed';

/** R28: turns an orphaned Checkpoint into a record. The caller must hold haterz:session. */
export async function recoverCheckpoint(store: Store, kv: KV): Promise<RecoveryResult> {
  const cp = readCheckpoint(kv);
  if (!cp) return 'none';
  return finalizeSession(
    store,
    kv,
    {
      id: cp.session_id,
      started_at: cp.started_at,
      local_date: cp.local_date,
      target_type: cp.target_type,
      group_id: cp.group_id,
      person_ids: cp.person_ids,
      planned_seconds: cp.planned_seconds,
      elapsed_ms: cp.elapsed_ms,
    },
    'recovery',
  );
}

/** R28 on launch / bfcache restore: recovers only if no tab holds the session lock. */
export async function recoverIfFree(store: Store, kv: KV, locks: Locks): Promise<RecoveryResult | 'busy'> {
  return locks.request(SESSION_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) return 'busy' as const;
    return recoverCheckpoint(store, kv);
  });
}
