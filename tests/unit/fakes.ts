import type { KV, Locks } from '../../src/store/kv';
import type { Ctx } from '../../src/domain/ops';
import { emptyState, type SessionRecord, type State } from '../../src/domain/types';
import { u } from './fixtures';

/** In-memory localStorage. `failOn(key)` makes setItem throw QuotaExceededError for that key. */
export class MemoryKV implements KV {
  map = new Map<string, string>();
  private failing: string | null = null;
  setCalls = 0;
  failOn(k: string | null): void {
    this.failing = k;
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.setCalls++;
    if (this.failing === k) {
      const e = new Error('quota');
      e.name = 'QuotaExceededError';
      throw e;
    }
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

/** Web Locks semantics in-process: exclusive, FIFO, ifAvailable → cb(null) when held. Share one instance between "tabs". */
export class MemoryLocks implements Locks {
  private held = new Set<string>();
  private queues = new Map<string, Array<() => void>>();
  isHeld(name: string): boolean {
    return this.held.has(name);
  }
  async request<T>(name: string, opts: { ifAvailable?: boolean }, cb: (lock: object | null) => T | Promise<T>): Promise<T> {
    if (this.held.has(name)) {
      if (opts.ifAvailable) return cb(null);
      await new Promise<void>((resolve) => {
        const q = this.queues.get(name) ?? [];
        q.push(resolve);
        this.queues.set(name, q);
      });
    }
    this.held.add(name);
    try {
      return await cb({ name });
    } finally {
      const next = this.queues.get(name)?.shift();
      if (next) next();
      else this.held.delete(name);
    }
  }
}

let ids = 900_000;
export function fixedCtx(now = '2026-12-11T12:00:00.000Z'): Ctx {
  return { now, uuid: () => u(ids++) };
}

export const padPersonId = (i: number) => u(100_000 + i);

/**
 * A valid State whose JSON length is exactly `n` UTF-16 units. 100 persons, points padded with 'x'.
 * `sessions` are included as-is (their person_ids should use padPersonId).
 */
export function stateOfLength(n: number, sessions: SessionRecord[] = []): State {
  const T = '2026-12-01T10:00:00.000Z';
  const s: State = { ...emptyState(), state_id: u(777), rev: 1, next_seq: 1_000_000, sessions };
  for (let i = 0; i < 100; i++) {
    s.persons.push({ id: padPersonId(i), label: `pad${i}`, emoji: null, colour: 'grey', status: 'active', archived_at: null, created_at: T, updated_at: T });
  }
  let len = JSON.stringify(s).length;
  if (len > n) throw new Error(`base state already ${len} > ${n}`);
  let seq = 1;
  let i = 0;
  const point = (text: string) => ({ id: u(200_000 + i), person_id: padPersonId(Math.floor(i / 50)), text, seq, created_at: T, updated_at: T });
  while (len < n) {
    const sep = s.points.length ? 1 : 0;
    const empty = JSON.stringify(point('')).length + sep;
    const need = n - len - empty;
    if (need < 1) throw new Error('cannot hit exact length');
    const text = 'x'.repeat(need <= 500 ? need : need < 600 ? 250 : 500);
    s.points.push(point(text));
    len += empty + text.length;
    seq++;
    i++;
  }
  const real = JSON.stringify(s).length;
  if (real !== n) throw new Error(`stateOfLength drift ${real} vs ${n}`);
  return s;
}

// ---- Speech ----
import type { SynthLike, UtteranceLike, VoiceLike } from '../../src/session/speech';

export class FakeUtterance implements UtteranceLike {
  voice: VoiceLike | null = null;
  rate = 0;
  pitch = 0;
  volume = 0;
  lang = '';
  onstart: ((e: unknown) => void) | null = null;
  onend: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

export const voice = (lang: string, localService: boolean, isDefault = false, name = `${lang}-${localService}`): VoiceLike => ({
  lang, localService, default: isDefault, name,
});

/** A controllable speechSynthesis. */
export class FakeSynth implements SynthLike {
  spoken: FakeUtterance[] = [];
  cancels = 0;
  voices: VoiceLike[] = [];
  private listeners: Array<() => void> = [];
  log: string[] = [];
  speak(u: UtteranceLike): void {
    this.spoken.push(u as FakeUtterance);
    this.log.push(`speak:${u.text}`);
  }
  cancel(): void {
    this.cancels++;
    this.log.push('cancel');
  }
  getVoices(): VoiceLike[] {
    return this.voices;
  }
  addEventListener(_t: 'voiceschanged', fn: () => void): void {
    this.listeners.push(fn);
  }
  removeEventListener(_t: 'voiceschanged', fn: () => void): void {
    this.listeners = this.listeners.filter((f) => f !== fn);
  }
  loadVoices(v: VoiceLike[]): void {
    this.voices = v;
    for (const fn of [...this.listeners]) fn();
  }
  get last(): FakeUtterance {
    return this.spoken[this.spoken.length - 1];
  }
}
