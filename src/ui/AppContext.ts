import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Ctx } from '../domain/ops';
import { nowIso } from '../domain/time';
import type { ActiveSession } from '../session/runner';
import type { KV, Locks } from '../store/kv';
import type { Store } from '../store/store';

export interface AppCtx {
  store: Store;
  kv: KV;
  locks: Locks;
  session: ActiveSession | null;
  setSession: (s: ActiveSession | null) => void;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error('AppContext missing');
  return c;
}

export function opCtx(): Ctx {
  return { now: nowIso(), uuid: () => crypto.randomUUID() };
}
