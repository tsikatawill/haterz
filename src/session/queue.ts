import { AppError } from '../domain/errors';
import type { State, TargetType } from '../domain/types';

export const AFFIRMATION = 'You are better than everyone you hate.';

export type Target = { type: 'person'; personId: string } | { type: 'group'; groupId: string } | { type: 'everyone' };

export interface QueueItem {
  personId: string;
  label: string;
  text: string;
}

export interface Queue {
  target_type: TargetType;
  group_id: string | null;
  person_ids: string[];
  items: QueueItem[];
}

/** Persons a target draws from (before eligibility). Throws INVALID_STATE if the target is gone. */
function targetPersons(s: State, t: Target): string[] {
  switch (t.type) {
    case 'person':
      if (!s.persons.some((p) => p.id === t.personId)) throw new AppError('INVALID_STATE');
      return [t.personId];
    case 'group': {
      const g = s.groups.find((x) => x.id === t.groupId);
      if (!g) throw new AppError('INVALID_STATE');
      return g.person_ids;
    }
    case 'everyone':
      return s.persons.map((p) => p.id);
  }
}

/** R17 eligible points of a target, sorted by seq, with labels copied (R19). */
function eligibleItems(s: State, t: Target): QueueItem[] {
  const wanted = new Set(targetPersons(s, t));
  const active = new Map(s.persons.filter((p) => p.status === 'active' && wanted.has(p.id)).map((p) => [p.id, p.label]));
  return s.points
    .filter((pt) => active.has(pt.person_id))
    .sort((a, b) => a.seq - b.seq)
    .map((pt) => ({ personId: pt.person_id, label: active.get(pt.person_id)!, text: pt.text }));
}

export function isEligible(s: State, t: Target): boolean {
  try {
    return eligibleItems(s, t).length > 0;
  } catch {
    return false;
  }
}

/** R19: copies the eligible points' text and labels at start. NO_POINTS if the target is ineligible. */
export function snapshotQueue(s: State, t: Target): Queue {
  const items = eligibleItems(s, t);
  if (items.length === 0) throw new AppError('NO_POINTS');
  const person_ids: string[] = [];
  for (const i of items) if (!person_ids.includes(i.personId)) person_ids.push(i.personId);
  return {
    target_type: t.type,
    group_id: t.type === 'group' ? t.groupId : null,
    person_ids,
    items,
  };
}

/** R21: one cycle. Person targets play in seq order; groups and everyone are shuffled and prefixed. */
export function buildCycle(q: Queue, randInt: (n: number) => number): string[] {
  if (q.target_type === 'person') return q.items.map((i) => i.text);
  const a = [...q.items];
  for (let i = a.length - 1; i >= 1; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.map((i) => `${i.label}: ${i.text}`);
}

/** Uniform integer in [0, n) from crypto.getRandomValues, by rejection sampling. */
export function cryptoRandInt(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}
