import type { State } from '../../src/domain/types';

/** Deterministic UUID v4-shaped ids: u(1) → 00000000-0000-4000-8000-000000000001 */
export function u(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export const T0 = '2026-12-01T10:00:00.000Z';
export const T1 = '2026-12-02T10:00:00.000Z';

/** Small valid State: persons P (u1, "Kevin") and Q (u2, "Dana"); points a,b (P), c (Q); group G (u20) = [P,Q]; records S1 (person P) and S2 (everyone [P,Q]). */
export function validState(): State {
  return {
    schema_version: 1,
    state_id: u(999),
    rev: 5,
    next_seq: 6,
    persons: [
      { id: u(1), label: 'Kevin', emoji: null, colour: 'grey', status: 'active', archived_at: null, created_at: T0, updated_at: T0 },
      { id: u(2), label: 'Dana', emoji: '😠', colour: 'red', status: 'active', archived_at: null, created_at: T0, updated_at: T1 },
    ],
    points: [
      { id: u(10), person_id: u(1), text: 'a', seq: 1, created_at: T0, updated_at: T0 },
      { id: u(11), person_id: u(1), text: 'b', seq: 2, created_at: T0, updated_at: T0 },
      { id: u(12), person_id: u(2), text: 'c', seq: 3, created_at: T0, updated_at: T0 },
    ],
    groups: [{ id: u(20), name: 'Work', person_ids: [u(1), u(2)], created_at: T0, updated_at: T0 }],
    sessions: [
      { id: u(30), seq: 4, started_at: T0, local_date: '2026-12-01', target_type: 'person', group_id: null, person_ids: [u(1)], planned_seconds: 60, elapsed_seconds: 60, outcome: 'completed' },
      { id: u(31), seq: 5, started_at: T1, local_date: '2026-12-02', target_type: 'everyone', group_id: null, person_ids: [u(1), u(2)], planned_seconds: 300, elapsed_seconds: 125, outcome: 'ended_early' },
    ],
    settings: { ambient_sound: false, last_duration_seconds: 300, storage_banner_dismissed: false },
  };
}
