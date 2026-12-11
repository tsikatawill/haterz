import type { SessionRecord, State } from './domain/types';

export interface Stats {
  total: number;
  minutes: number;
  perPerson: Record<string, number>;
  currentStreak: number;
  longestStreak: number;
}

/** YYYY-MM-DD ± days, computed on the date parts in UTC so DST never shifts it. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** R30 stats from `sessions`, with `today` as the device-local date. */
export function computeStats(s: State, today: string): Stats {
  const perPerson: Record<string, number> = {};
  let seconds = 0;
  const days = new Set<string>();
  for (const r of s.sessions) {
    seconds += r.elapsed_seconds;
    days.add(r.local_date);
    for (const id of r.person_ids) perPerson[id] = (perPerson[id] ?? 0) + 1;
  }

  let currentStreak = 0;
  let cursor = days.has(today) ? today : addDays(today, -1);
  while (days.has(cursor)) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let longestStreak = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue;
    let run = 1;
    while (days.has(addDays(d, run))) run++;
    longestStreak = Math.max(longestStreak, run);
  }

  return { total: s.sessions.length, minutes: Math.floor(seconds / 60), perPerson, currentStreak, longestStreak };
}

/** R30: history order, newest (highest seq) first. */
export function historyOrder(s: State): SessionRecord[] {
  return [...s.sessions].sort((a, b) => b.seq - a.seq);
}
