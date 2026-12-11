import { AppError } from '../domain/errors';
import { parseDuration, setLastDuration } from '../domain/ops';
import { SESSION_LOCK, type Outcome } from '../domain/types';
import type { KV, Locks } from '../store/kv';
import { StorageFailure, type Store } from '../store/store';
import { writeCheckpoint } from './checkpoint';
import { SessionEngine } from './engine';
import { isEligible, snapshotQueue, type Target } from './queue';
import { finalizeSession } from './records';
import { recoverCheckpoint, type RecoveryResult } from './recovery';
import { Speaker, loadVoices, pickVoice, type SynthLike, type UtteranceLike } from './speech';

const TICK_MS = 250;
const CHECKPOINT_MS = 5000;

export interface AmbientPort {
  /** Must be called synchronously inside the Start tap (iOS). */
  unlock(): void;
  play(): void;
  pause(): void;
  fadeOut(ms: number): void;
}

export interface RunnerEnv {
  kv: KV;
  locks: Locks;
  store: Store;
  synth: SynthLike | null;
  makeUtterance: (text: string) => UtteranceLike;
  ports: {
    wakeLock: { acquire(): void; release(): void };
    ambient: AmbientPort;
    mediaSession: () => void;
  };
  now: () => number;
  nowIso: () => string;
  localDate: () => string;
  uuid: () => string;
  randInt: (n: number) => number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
}

export interface ActiveSession {
  id: string;
  engine: SessionEngine;
  subscribe(fn: () => void): () => void;
  /** "Progress can't be saved" (R5): set once per session when a Checkpoint write fails. */
  readonly checkpointBanner: boolean;
  /** Result of R28 recovery at Start ('failed' → banner "A previous session could not be saved to history."). */
  recovery: RecoveryResult;
  /** Set when the session reaches completed or ended_early. */
  readonly final: { outcome: Outcome; elapsedMs: number } | null;
  done: Promise<'recorded' | 'skipped' | 'failed'>;
}

/** F4: starts a session. Throws AppError (VALIDATION_FAILED, NO_POINTS, SESSION_ACTIVE). */
export async function startSession(env: RunnerEnv, target: Target, minutes: string | number): Promise<ActiveSession> {
  // Synchronous part: runs inside the tap handler (Review Focus 1). No cancel() here: in Chromium it is
  // origin-wide, so it would interrupt (and so pause, R24) a session running in another tab.
  const seconds = parseDuration(minutes);
  if (!isEligible(env.store.state, target)) throw new AppError('NO_POINTS');
  env.ports.ambient.unlock();
  env.synth?.speak(env.makeUtterance(''));

  // R18: hold haterz:session until the session ends.
  let release!: () => void;
  const ended = new Promise<void>((r) => (release = r));
  const granted = await new Promise<boolean>((resolveGranted) => {
    env.locks
      .request(SESSION_LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) return resolveGranted(false);
        resolveGranted(true);
        await ended;
      })
      .catch(() => resolveGranted(false));
  });
  if (!granted) throw new AppError('SESSION_ACTIVE');
  // Review Focus 4: no session runs anywhere now, so leftover speech is ours to cancel before the first say().
  env.synth?.cancel();

  try {
    const recovery = await recoverCheckpoint(env.store, env.kv);
    try {
      await env.store.system((s) => setLastDuration(s, seconds));
    } catch (e) {
      if (!(e instanceof StorageFailure)) throw e;
    }
    const queue = snapshotQueue(env.store.state, target);
    let speaker: Speaker | null = null;
    if (env.synth) {
      const v = pickVoice(await loadVoices(env.synth));
      if (v) speaker = new Speaker(env.synth, v, env.makeUtterance);
    }

    const id = env.uuid();
    const started_at = env.nowIso();
    const local_date = env.localDate();
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach((fn) => fn());
    let checkpointBanner = false;
    let final: { outcome: Outcome; elapsedMs: number } | null = null;
    let resolveDone!: (r: 'recorded' | 'skipped' | 'failed') => void;
    const done = new Promise<'recorded' | 'skipped' | 'failed'>((r) => (resolveDone = r));
    let tickTimer: unknown;
    let cpTimer: unknown;

    const saveCheckpoint = () => {
      const status = engine.status;
      if (status !== 'running' && status !== 'paused') return;
      const ok = writeCheckpoint(env.kv, {
        session_id: id, started_at, local_date,
        target_type: queue.target_type, group_id: queue.group_id, person_ids: queue.person_ids,
        planned_seconds: seconds, elapsed_ms: Math.floor(engine.elapsedMs), status, updated_at: env.nowIso(),
      });
      if (!ok && !checkpointBanner) {
        checkpointBanner = true;
        notify();
      }
    };

    const engine: SessionEngine = new SessionEngine({
      plannedSeconds: seconds,
      queue,
      randInt: env.randInt,
      ambient: env.store.state.settings.ambient_sound,
      ports: {
        speaker,
        wakeLock: env.ports.wakeLock,
        ambient: env.ports.ambient,
        onChange: () => {
          saveCheckpoint();
          notify();
        },
        onEnd: (outcome, elapsedMs) => {
          final = { outcome, elapsedMs };
          env.clearInterval(tickTimer);
          env.clearInterval(cpTimer);
          finalizeSession(
            env.store,
            env.kv,
            {
              id, started_at, local_date,
              target_type: queue.target_type, group_id: queue.group_id, person_ids: queue.person_ids,
              planned_seconds: seconds, elapsed_ms: elapsedMs,
            },
            'live',
          )
            .then(resolveDone, () => resolveDone('failed'))
            .finally(() => {
              release();
              notify();
            });
        },
      },
    });

    env.ports.mediaSession();
    saveCheckpoint();
    engine.start(env.now());
    tickTimer = env.setInterval(() => {
      engine.tick(env.now());
      notify();
    }, TICK_MS);
    cpTimer = env.setInterval(saveCheckpoint, CHECKPOINT_MS);

    return {
      id,
      engine,
      recovery,
      done,
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      get checkpointBanner() {
        return checkpointBanner;
      },
      get final() {
        return final;
      },
    };
  } catch (e) {
    release();
    throw e;
  }
}
