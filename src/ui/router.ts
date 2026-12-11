import { useLayoutEffect, useState } from 'preact/hooks';

export type SimpleScreen = 'people' | 'archived' | 'groups' | 'session' | 'play' | 'history' | 'settings';
export type Route = { screen: SimpleScreen } | { screen: 'person' | 'group'; id: string };

const SIMPLE: readonly string[] = ['people', 'archived', 'groups', 'session', 'play', 'history', 'settings'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** R37: routes carry only static screen names and UUIDs. */
export function parseHash(h: string): Route {
  const [a, b] = h.replace(/^#\/?/, '').split('/');
  if ((a === 'person' || a === 'group') && b && UUID_RE.test(b)) return { screen: a, id: b };
  if (SIMPLE.includes(a)) return { screen: a as SimpleScreen };
  return { screen: 'people' };
}

export function href(r: Route): string {
  return 'id' in r ? `#/${r.screen}/${r.id}` : `#/${r.screen}`;
}

export function go(r: Route): void {
  location.hash = href(r);
}

/**
 * Subscribes at commit (useLayoutEffect runs without timers, unlike useEffect) and re-reads the hash then,
 * so a hash change between first render and subscription is never lost.
 */
export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useLayoutEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    on();
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parseHash(hash);
}
