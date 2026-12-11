import { useMemo, useState } from 'preact/hooks';
import type { Booted } from '../boot/boot';
import type { ActiveSession } from '../session/runner';
import { AppContext, type AppCtx } from './AppContext';
import { Banners } from './Banners';
import { useRoute, type Route } from './router';
import { Archived } from './screens/Archived';
import { GroupDetail } from './screens/GroupDetail';
import { Groups } from './screens/Groups';
import { People } from './screens/People';
import { PersonDetail } from './screens/PersonDetail';

export function App({ boot }: { boot: Booted }) {
  if (boot.kind === 'guard') {
    return (
      <main>
        <h1>Haterz</h1>
        <p>{boot.guard.kind}</p>
      </main>
    );
  }
  return <Ready boot={boot} />;
}

function Ready({ boot }: { boot: Extract<Booted, { kind: 'ready' }> }) {
  const [session, setSession] = useState<ActiveSession | null>(null);
  const ctx: AppCtx = useMemo(
    () => ({ store: boot.store, kv: boot.kv, locks: boot.locks, session, setSession }),
    [boot.store, boot.kv, boot.locks, session],
  );
  const route = useRoute();
  return (
    <AppContext.Provider value={ctx}>
      <header>
        <h1>Haterz</h1>
        <nav>
          <a href="#/people">People</a>
          <a href="#/groups">Groups</a>
          <a href="#/session">Session</a>
          <a href="#/history">History</a>
          <a href="#/settings">Settings</a>
        </nav>
      </header>
      <Banners storageBanner={boot.storageBanner} recoveryFailed={boot.recoveryFailed} />
      <main>
        <Screen route={route} />
      </main>
    </AppContext.Provider>
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.screen) {
    case 'people':
      return <People />;
    case 'person':
      return <PersonDetail key={route.id} id={route.id} />;
    case 'archived':
      return <Archived />;
    case 'groups':
      return <Groups />;
    case 'group':
      return <GroupDetail key={route.id} id={route.id} />;
    default:
      return <People />;
  }
}
