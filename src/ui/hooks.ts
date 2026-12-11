import { useCallback, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { AppError } from '../domain/errors';
import type { State } from '../domain/types';
import type { Base, Store } from '../store/store';

/** Re-renders on every store change (own writes and R7 reloads). */
/** Subscribes at commit and re-renders if the state changed between render and subscription. */
export function useStoreState(store: Store): State {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const rendered = store.state;
  useLayoutEffect(() => {
    const off = store.subscribe(() => force(0));
    if (store.state !== rendered) force(0);
    return off;
  }, [store]);
  return rendered;
}

/** R4: the base captured when a form or dialog opens; `recapture` after a successful submit. */
export function useBase(store: Store): [Base, () => void] {
  const [base, setBase] = useState(() => store.base());
  return [base, useCallback(() => setBase(store.base()), [store])];
}

/** Runs one action at a time (Review Focus 2) and keeps the AppError for inline display (R2). */
export function useAction() {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      if (e instanceof AppError) {
        setError(e);
        return false;
      }
      throw e;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);
  return { run, pending, error, setError };
}
