import { test, expect } from 'vitest';
import { startSession, type RunnerEnv } from '../../../src/session/runner';
import { writeCheckpoint, readCheckpoint } from '../../../src/session/checkpoint';
import { Store } from '../../../src/store/store';
import { CHECKPOINT_KEY, DATA_KEY, SESSION_LOCK } from '../../../src/domain/types';
import type { Locks } from '../../../src/store/kv';
import { MemoryKV, MemoryLocks, FakeSynth, FakeUtterance, voice } from '../fakes';
import { expectAppErrorAsync } from '../helpers';
import { validState, u } from '../fixtures';

class FakeClock {
  now = 0;
  private timers: Array<{ id: number; fn: () => void; ms: number; next: number }> = [];
  private ids = 0;
  setInterval = (fn: () => void, ms: number) => {
    const id = ++this.ids;
    this.timers.push({ id, fn, ms, next: this.now + ms });
    return id;
  };
  clearInterval = (id: unknown) => {
    this.timers = this.timers.filter((t) => t.id !== id);
  };
  async advance(ms: number) {
    const to = this.now + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.next <= to).sort((a, b) => a.next - b.next || a.id - b.id)[0];
      if (!due) break;
      this.now = due.next;
      due.next += due.ms;
      due.fn();
      await new Promise((r) => setTimeout(r, 0));
    }
    this.now = to;
  }
}

const P = { type: 'person' as const, personId: u(1) };
let n = 0;

function env(shared?: { kv: MemoryKV; locks: MemoryLocks }, withVoice = false) {
  const kv = shared?.kv ?? new MemoryKV();
  if (!shared) kv.setItem(DATA_KEY, JSON.stringify(validState()));
  const log: string[] = [];
  const baseLocks = shared?.locks ?? new MemoryLocks();
  const locks: Locks = {
    request: (name, opts, cb) => {
      log.push(`lock:${name}`);
      return baseLocks.request(name, opts, cb);
    },
  };
  const synth = new FakeSynth();
  if (withVoice) synth.voices = [voice('en-US', true, true)];
  const origCancel = synth.cancel.bind(synth);
  synth.cancel = () => {
    log.push('synth:cancel');
    origCancel();
  };
  const origSpeak = synth.speak.bind(synth);
  synth.speak = (ut) => {
    log.push(`synth:speak:${ut.text}`);
    origSpeak(ut);
  };
  const clock = new FakeClock();
  const store = new Store(kv, locks);
  const e: RunnerEnv = {
    kv, locks, store,
    synth: withVoice ? synth : null,
    makeUtterance: (t) => new FakeUtterance(t),
    ports: {
      wakeLock: { acquire: () => log.push('wake:acquire'), release: () => log.push('wake:release') },
      ambient: { unlock: () => log.push('amb:unlock'), play: () => log.push('amb:play'), pause: () => log.push('amb:pause'), fadeOut: () => log.push('amb:fade') },
      mediaSession: () => log.push('media'),
    },
    now: () => clock.now,
    nowIso: () => '2026-12-11T12:00:00.000Z',
    localDate: () => '2026-12-11',
    uuid: () => u(300_000 + n++),
    randInt: () => 0,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  };
  return { e, kv, locks: baseLocks, log, clock, store, synth };
}

test('AC21: a second session anywhere → SESSION_ACTIVE', async () => {
  const a = env();
  const b = env({ kv: a.kv, locks: a.locks }, true);
  const s = await startSession(a.e, P, 1);
  await expectAppErrorAsync(startSession(b.e, P, 1), 'SESSION_ACTIVE');
  // review I1: speechSynthesis.cancel() is origin-wide in Chromium; a rejected Start must not interrupt tab A.
  expect(b.log).not.toContain('synth:cancel');
  s.engine.end(a.clock.now);
  await s.done;
});

test('validation and eligibility fail before any lock', async () => {
  const a = env();
  await expectAppErrorAsync(() => startSession(a.e, P, '2.5'), 'VALIDATION_FAILED');
  await expectAppErrorAsync(() => startSession(a.e, { type: 'person', personId: u(404) }, 1), 'NO_POINTS');
  expect(a.log.filter((l) => l.startsWith('lock'))).toEqual([]);
});

test('Review Focus 1 and 4: audio unlocked before the first await; stale speech cancelled once the lock is ours', async () => {
  const a = env(undefined, true);
  const p = startSession(a.e, P, 1);
  expect(a.log.slice(0, 3)).toEqual(['amb:unlock', 'synth:speak:', `lock:${SESSION_LOCK}`]);
  const s = await p;
  const cancelAt = a.log.indexOf('synth:cancel');
  const firstReal = a.log.findIndex((l) => l.startsWith('synth:speak:') && l !== 'synth:speak:');
  expect(cancelAt).toBeGreaterThan(2);
  expect(firstReal).toBeGreaterThan(cancelAt);
  expect(a.synth.spoken.at(-1)!.text).toBe('You are better than everyone you hate.');
  s.engine.end(a.clock.now);
  await s.done;
});

test('AC51: an orphaned Checkpoint is recorded before the new session writes its own', async () => {
  const a = env();
  writeCheckpoint(a.kv, {
    session_id: u(77), started_at: '2026-12-11T11:00:00.000Z', local_date: '2026-12-11', target_type: 'person',
    group_id: null, person_ids: [u(1)], planned_seconds: 300, elapsed_ms: 45_000, status: 'running', updated_at: '2026-12-11T11:01:00.000Z',
  });
  const s = await startSession(a.e, P, 5);
  expect(a.store.state.sessions.find((r) => r.id === u(77))).toMatchObject({ outcome: 'ended_early', elapsed_seconds: 45 });
  expect(readCheckpoint(a.kv)!.session_id).toBe(s.id);
  s.engine.end(a.clock.now);
  await s.done;
});

test('Checkpoint every 5 s and on every state change', async () => {
  const a = env();
  const s = await startSession(a.e, P, 5);
  expect(readCheckpoint(a.kv)).toMatchObject({ session_id: s.id, status: 'running', elapsed_ms: 0, planned_seconds: 300, person_ids: [u(1)], target_type: 'person' });
  await a.clock.advance(5000);
  expect(readCheckpoint(a.kv)!.elapsed_ms).toBe(5000);
  await a.clock.advance(1000);
  s.engine.pause(a.clock.now);
  expect(readCheckpoint(a.kv)).toMatchObject({ status: 'paused', elapsed_ms: 6000 });
  s.engine.end(a.clock.now);
  await s.done;
});

test('AC57: Checkpoint writes failing → session runs, banner raised once', async () => {
  const a = env();
  a.kv.failOn(CHECKPOINT_KEY);
  const s = await startSession(a.e, P, 5);
  let changes = 0;
  s.subscribe(() => changes++);
  await a.clock.advance(30_000);
  expect(s.engine.status).toBe('running');
  expect(s.checkpointBanner).toBe(true);
  expect(changes).toBeGreaterThan(0);
  s.engine.end(a.clock.now);
  await s.done;
});

test('AC57: the last-duration write failing does not stop the start', async () => {
  const a = env();
  a.kv.failOn(DATA_KEY);
  const s = await startSession(a.e, P, 5);
  expect(s.engine.status).toBe('running');
  expect(a.store.state.settings.last_duration_seconds).toBe(300);
  await a.clock.advance(15_000);
  s.engine.end(a.clock.now);
  expect(await s.done).toBe('failed');
});

test('AC19: the chosen duration is saved', async () => {
  const a = env();
  const s = await startSession(a.e, P, 20);
  expect(a.store.state.settings.last_duration_seconds).toBe(1200);
  s.engine.end(a.clock.now);
  await s.done;
});

test('end → record written, Checkpoint removed, lock released, intervals stopped', async () => {
  const a = env();
  const s = await startSession(a.e, P, 1);
  await a.clock.advance(60_000);
  expect(s.engine.status).toBe('completed');
  expect(s.final).toEqual({ outcome: 'completed', elapsedMs: 60_000 });
  expect(await s.done).toBe('recorded');
  expect(a.store.state.sessions.at(-1)).toMatchObject({ id: s.id, outcome: 'completed', elapsed_seconds: 60, local_date: '2026-12-11' });
  expect(a.kv.getItem(CHECKPOINT_KEY)).toBeNull();
  expect(a.locks.isHeld(SESSION_LOCK)).toBe(false);
  await a.clock.advance(10_000);
  expect(a.kv.getItem(CHECKPOINT_KEY)).toBeNull();
  const again = await startSession(a.e, P, 1);
  again.engine.end(a.clock.now);
  await again.done;
});

test('media session set once; ambient follows the setting at Start', async () => {
  const a = env();
  const s = await startSession(a.e, P, 1);
  expect(a.log.filter((l) => l === 'media')).toHaveLength(1);
  expect(a.log).not.toContain('amb:play');
  s.engine.end(a.clock.now);
  await s.done;
  await a.store.system((st) => ({ ...st, settings: { ...st.settings, ambient_sound: true } }));
  const t = await startSession(a.e, P, 1);
  expect(a.log).toContain('amb:play');
  t.engine.end(a.clock.now);
  await t.done;
});

test('no voice → text-only engine', async () => {
  const a = env();
  const s = await startSession(a.e, P, 1);
  expect(s.final).toBeNull();
  expect(s.engine.textOnly).toBe(true);
  s.engine.end(a.clock.now);
  await s.done;
});
