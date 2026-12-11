import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import type { Booted } from '../boot/boot';
import type { ActiveSession } from '../session/runner';
import { AppContext, type AppCtx } from './AppContext';
import { Banners } from './Banners';
import { useRoute, type Route } from './router';
import { Archived } from './screens/Archived';
import { GroupDetail } from './screens/GroupDetail';
import { Groups } from './screens/Groups';
import { GuardScreen } from './screens/GuardScreen';
import { History } from './screens/History';
import { People } from './screens/People';
import { PersonDetail } from './screens/PersonDetail';
import { Play } from './screens/Play';
import { SessionSetup } from './screens/SessionSetup';
import { Settings } from './screens/Settings';

export function App({ boot }: { boot: Booted }) {
  if (boot.kind === 'guard') {
    return (
      <main>
        <h1>Haterz</h1>
        <GuardScreen guard={boot.guard} />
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
  // Review Focus 3: while this tab has a session (until its summary is dismissed) only Play is shown.
  const locked = session !== null;
  useLayoutEffect(() => {
    if (locked && route.screen !== 'play') history.replaceState(null, '', '#/play');
  }, [locked, route]);

  return (
    <AppContext.Provider value={ctx}>
      <header>
        <h1>Haterz</h1>
        {!locked && (
          <nav>
            <a href="#/people">People</a>
            <a href="#/groups">Groups</a>
            <a href="#/session">Session</a>
            <a href="#/history">History</a>
            <a href="#/settings">Settings</a>
          </nav>
        )}
      </header>
      <Banners storageBanner={boot.storageBanner} recoveryFailed={boot.recoveryFailed} />
      <main>{locked ? <Play /> : <Screen route={route} />}</main>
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
    case 'session':
      return <SessionSetup />;
    case 'play':
      return <Play />;
    case 'history':
      return <History />;
    case 'settings':
      return <Settings />;
  }
}
