import { localDate, nowIso } from '../domain/time';
import { createAmbient, browserWakeLock, setMediaSession } from '../session/ports';
import { cryptoRandInt } from '../session/queue';
import type { AmbientPort, RunnerEnv } from '../session/runner';
import type { SynthLike, UtteranceLike } from '../session/speech';
import type { KV, Locks } from '../store/kv';
import type { Store } from '../store/store';

let ambient: AmbientPort | null = null;

export function browserRunnerEnv(store: Store, kv: KV, locks: Locks): RunnerEnv {
  ambient ??= createAmbient();
  const synth = 'speechSynthesis' in window ? (window.speechSynthesis as unknown as SynthLike) : null;
  return {
    kv,
    locks,
    store,
    synth,
    makeUtterance: (t) => new SpeechSynthesisUtterance(t) as unknown as UtteranceLike,
    ports: { wakeLock: browserWakeLock(), ambient, mediaSession: setMediaSession },
    now: () => performance.now(),
    nowIso,
    localDate: () => localDate(),
    uuid: () => crypto.randomUUID(),
    randInt: cryptoRandInt,
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (h) => window.clearInterval(h as number),
  };
}
