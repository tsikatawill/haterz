/** NFC-normalise, then trim (§4 conventions). */
export function normText(s: string): string {
  return s.normalize('NFC').trim();
}

/** Length in Unicode code points. */
export function cpLen(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** Uniqueness key for labels and group names (§4). */
export function key(s: string): string {
  return s.toUpperCase().toLowerCase().normalize('NFC');
}
