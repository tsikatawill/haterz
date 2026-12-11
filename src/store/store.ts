import { AppError } from '../domain/errors';
import { validateState } from '../domain/schema';
import { CHECKPOINT_KEY, DATA_KEY, LIMITS, SESSION_LOCK, STATE_LOCK, emptyState, type State } from '../domain/types';
import type { KV, Locks } from './kv';

/** The (state_id, rev) pair an Owner edit is based on (R4). */
export interface Base {
  state_id: string | null;
  rev: number;
}

/** A system write could not be stored (budget or setItem failure, R5). */
export class StorageFailure extends Error {
  constructor() {
    super('StorageFailure');
    this.name = 'StorageFailure';
  }
}

/** Stored data failed to parse or validate, or is from a newer version: the UI runs R40 guards. */
export class UnreadableStateError extends Error {
  constructor(cause?: unknown) {
    super('UnreadableState', { cause });
    this.name = 'UnreadableStateError';
  }
}

export function serializedLength(s: State): number {
  return JSON.stringify(s).length;
}

export function readStoredState(kv: KV): State {
  const raw = kv.getItem(DATA_KEY);
  if (raw === null) return emptyState();
  try {
    return validateState(JSON.parse(raw));
  } catch (e) {
    throw new UnreadableStateError(e);
  }
}

/** R38: removes SessionRecords by ascending seq (never `keepId`) until the State fits; null if it cannot. */
export function evictToFit(s: State, keepId: string): State | null {
  let len = serializedLength(s);
  if (len <= LIMITS.budget) return s;
  const order = s.sessions.filter((r) => r.id !== keepId).sort((a, b) => a.seq - b.seq);
  const removed = new Set<string>();
  for (const r of order) {
    removed.add(r.id);
    const next = { ...s, sessions: s.sessions.filter((x) => !removed.has(x.id)) };
    len = serializedLength(next);
    if (len <= LIMITS.budget) return next;
  }
  return null;
}

/** An Owner change: a new State, or a create op's `{ state, id }`. */
export type Change = (s: State) => State | { state: State; id: string };

class WriteFailed extends Error {}
class InvalidNext extends Error {}

function unwrap(r: State | { state: State; id: string }): { state: State; id: string | undefined } {
  return 'id' in r && 'state' in r && !('schema_version' in r) ? r : { state: r as State, id: undefined };
}

/** Locked, versioned access to `haterz:data` (R4, R5, R33, R38). */
export class Store {
  private current: State;
  private listeners = new Set<(s: State) => void>();

  constructor(
    private kv: KV,
    private locks: Locks,
    private uuid: () => string = () => crypto.randomUUID(),
  ) {
    this.current = readStoredState(kv);
  }

  get state(): State {
    return this.current;
  }

  base(): Base {
    return { state_id: this.current.state_id, rev: this.current.rev };
  }

  subscribe(fn: (s: State) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(s: State): void {
    this.current = s;
    for (const fn of this.listeners) fn(s);
  }

  /** R7: re-read from storage. Throws UnreadableStateError. */
  reload(): void {
    this.set(readStoredState(this.kv));
  }

  /**
   * Shared write path, run under the haterz:state lock. `prepare` receives the stored State and
   * returns the next State (without rev/state_id handling) or null for "nothing to write".
   */
  private async write(prepare: (stored: State) => State | null, opts: { newStateId?: boolean; evictFor?: string } = {}): Promise<boolean> {
    return this.locks.request(STATE_LOCK, {}, () => {
      const stored = readStoredState(this.kv);
      let next = prepare(stored);
      if (next === null) {
        this.set(stored);
        return false;
      }
      next = {
        ...next,
        rev: stored.rev + 1,
        state_id: opts.newStateId || stored.state_id === null ? this.uuid() : stored.state_id,
      };
      if (opts.evictFor !== undefined) {
        const fitted = evictToFit(next, opts.evictFor);
        if (!fitted) return this.fail(stored);
        next = fitted;
      }
      if (serializedLength(next) > LIMITS.budget) return this.fail(stored);
      try {
        // Never store what the next load would reject as unreadable (R40): an op bug fails this write instead.
        validateState(next);
      } catch {
        this.set(stored);
        throw new InvalidNext();
      }
      try {
        this.kv.setItem(DATA_KEY, JSON.stringify(next));
      } catch {
        return this.fail(stored);
      }
      if (opts.newStateId) {
        this.own.clear();
        this.born.clear();
      } else if (stored.state_id === null) {
        this.born.add(next.state_id!);
      }
      this.own.add(`${next.state_id}:${next.rev}`);
      this.set(next);
      return true;
    });
  }

  /** (state_id:rev) of every write this tab made since its last import or Delete everything. */
  private own = new Set<string>();
  /** state_ids this tab created by writing to an absent key. */
  private born = new Set<string>();

  private ownRange(stateId: string, from: number, to: number): boolean {
    for (let r = from; r <= to; r++) if (!this.own.has(`${stateId}:${r}`)) return false;
    return true;
  }

  private fail(stored: State): never {
    this.set(stored);
    throw new WriteFailed();
  }

  /**
   * R4. A base is current if it matches storage, or if every write since it was this tab's own: the change
   * is applied to the freshly read State anyway, so only another tab's write makes the Owner's view stale.
   */
  private checkBase(stored: State, base: Base): void {
    const same = stored.state_id === base.state_id && stored.rev === base.rev;
    const ownSince =
      stored.state_id !== null &&
      stored.rev > base.rev &&
      ((base.state_id === stored.state_id && this.ownRange(stored.state_id, base.rev + 1, stored.rev)) ||
        (base.state_id === null && base.rev === 0 && this.born.has(stored.state_id) && this.ownRange(stored.state_id, 1, stored.rev)));
    if (!same && !ownSince) {
      this.set(stored);
      throw new AppError('STALE_DATA');
    }
  }

  /** Owner edit (R4): STALE_DATA on a base mismatch, STORAGE_FULL on any storage failure. Returns a created id, if any. */
  async edit(base: Base, change: Change): Promise<string | undefined> {
    let result: string | undefined;
    try {
      await this.write((stored) => {
        this.checkBase(stored, base);
        const r = unwrap(change(stored));
        result = r.id;
        return r.state;
      });
    } catch (e) {
      if (e instanceof WriteFailed) throw new AppError('STORAGE_FULL');
      if (e instanceof InvalidNext) throw new AppError('INVALID_STATE');
      throw e;
    }
    return result;
  }

  /** System write (R4): merges into the latest State; never STALE_DATA. Returns false if `change` returned null. */
  async system(change: (s: State) => State | null, opts: { evictFor?: string } = {}): Promise<boolean> {
    try {
      return await this.write(change, opts);
    } catch (e) {
      if (e instanceof WriteFailed || e instanceof InvalidNext) throw new StorageFailure();
      throw e;
    }
  }

  /** Import write (R32 steps 5–6): blocks while a session runs; new state_id; rev = current + 1. */
  async replaceAll(base: Base, next: State): Promise<void> {
    await this.locks.request(SESSION_LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock) throw new AppError('SESSION_ACTIVE');
      try {
        await this.write(
          (stored) => {
            this.checkBase(stored, base);
            return next;
          },
          { newStateId: true },
        );
      } catch (e) {
        if (e instanceof WriteFailed) throw new AppError('STORAGE_FULL');
        if (e instanceof InvalidNext) throw new AppError('INVALID_STATE');
        throw e;
      }
    });
  }

  /** R33: removes both keys, returning to the first-launch empty state. */
  async deleteEverything(): Promise<void> {
    await deleteAllData(this.kv, this.locks);
    this.own.clear();
    this.born.clear();
    this.set(emptyState());
  }
}

/** R33 without a Store (also used by the R40 unreadable-data screen). SESSION_ACTIVE while a session runs. */
export async function deleteAllData(kv: KV, locks: Locks): Promise<void> {
  await locks.request(SESSION_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new AppError('SESSION_ACTIVE');
    await locks.request(STATE_LOCK, {}, () => {
      kv.removeItem(DATA_KEY);
      kv.removeItem(CHECKPOINT_KEY);
    });
  });
}
