import { useEffect, useState } from 'preact/hooks';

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

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
