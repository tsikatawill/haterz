import { SESSION_LOCK } from '../domain/types';
import { DATA_KEY } from '../domain/types';
import { recoverIfFree, type RecoveryResult } from '../session/recovery';
import { browserKV, browserLocks, type KV, type Locks } from '../store/kv';
import { Store } from '../store/store';
import { checkGuards, registerServiceWorker, storageBannerNeeded, type Guard } from './guards';

export type Booted =
  | { kind: 'guard'; guard: Guard }
  | {
      kind: 'ready';
      store: Store;
      kv: KV;
      locks: Locks;
      storageBanner: boolean;
      /** Set when R28 recovery could not save a previous session (R5). */
      recoveryFailed: boolean;
    };

/**
 * F1 launch order: R40 guards → cancel leftover speech → Store → R28 recovery → R6 → service worker.
 * `onChange` receives a new Booted whenever a guard trips later or recovery fails on bfcache restore (R7, R28).
 */
export async function boot(onChange: (b: Booted) => void): Promise<Booted> {
  const guard = checkGuards(window);
  if (guard) return { kind: 'guard', guard };
  const kv = browserKV();
  const locks = browserLocks();
  // Leftover speech from an earlier page (Review Focus 4) — but only if no tab runs a session:
  // cancel() is origin-wide in Chromium and would interrupt, and so pause, that session (R24).
  await locks
    .request(SESSION_LOCK, { ifAvailable: true }, (lock) => {
      if (lock) window.speechSynthesis?.cancel();
    })
    .catch(() => {});
  const store = new Store(kv, locks);
  const recovery: RecoveryResult | 'busy' = await recoverIfFree(store, kv, locks).catch(() => 'busy' as const);
  let current: Booted = {
    kind: 'ready',
    store,
    kv,
    locks,
    storageBanner: await storageBannerNeeded(navigator, store.state),
    recoveryFailed: recovery === 'failed',
  };
  registerServiceWorker(window as never).catch(() => {});

  const recheck = (): boolean => {
    const g = checkGuards(window);
    if (g) {
      current = { kind: 'guard', guard: g };
      onChange(current);
      return false;
    }
    store.reload();
    return true;
  };
  window.addEventListener('storage', (e) => {
    if (e.key === DATA_KEY || e.key === null) recheck();
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !recheck()) return;
    void recoverIfFree(store, kv, locks).then((r) => {
      if (r === 'failed' && current.kind === 'ready') {
        current = { ...current, recoveryFailed: true };
        onChange(current);
      }
    });
  });
  return current;
}
