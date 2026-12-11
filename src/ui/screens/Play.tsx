import { useLayoutEffect, useReducer, useState } from 'preact/hooks';
import { AppError, messageFor } from '../../domain/errors';
import { localDate } from '../../domain/time';
import type { ActiveSession } from '../../session/runner';
import type { Store } from '../../store/store';
import { computeStats } from '../../stats';
import { useApp } from '../AppContext';
import { mmss } from '../download';
import { go, href } from '../router';

type Result = 'recorded' | 'skipped' | 'failed';

export function Play() {
  const { session, setSession, store } = useApp();
  const [, force] = useReducer((x: number) => x + 1, 0);
  useLayoutEffect(() => {
    if (!session) return;
    const off = session.subscribe(() => force(0));
    force(0);
    return off;
  }, [session]);
  useLayoutEffect(() => {
    if (!session) return;
    // R24: a hidden page pauses; Resume needs a visible page.
    const onVis = () => {
      if (document.visibilityState === 'hidden') session.engine.pause(performance.now());
      force(0);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [session]);

  if (!session) {
    return (
      <section>
        <p>No session running.</p>
        <a href={href({ screen: 'session' })}>Start a session</a>
      </section>
    );
  }

  const e = session.engine;
  if (e.status === 'completed' || e.status === 'ended_early') {
    return (
      <Summary
        session={session}
        store={store}
        onDone={() => {
          setSession(null);
          go({ screen: 'session' });
        }}
      />
    );
  }

  return (
    <section class="play">
      <div class="banners">
        {session.recovery === 'failed' && <div class="banner">A previous session could not be saved to history.</div>}
        {e.banner === 'text-only' && <div class="banner">Voice unavailable: text only</div>}
        {session.checkpointBanner && <div class="banner">Progress can't be saved</div>}
      </div>
      <p class="remaining" aria-label="Time left">
        {e.remainingLabel()}
      </p>
      <p class="now user-text" aria-live="polite">
        {e.currentText}
      </p>
      {e.status === 'paused' && <p class="muted">Paused</p>}
      <div class="row">
        {e.status === 'running' ? (
          <button onClick={() => e.pause(performance.now())}>Pause</button>
        ) : (
          <button class="primary" disabled={document.visibilityState !== 'visible'} onClick={() => e.resume(performance.now())}>
            Resume
          </button>
        )}
        <button class="danger" onClick={() => e.end(performance.now())}>
          End
        </button>
      </div>
    </section>
  );
}

function Summary({ session, store, onDone }: { session: ActiveSession; store: Store; onDone: () => void }) {
  const [result, setResult] = useState<Result | null>(null);
  useLayoutEffect(() => {
    void session.done.then(setResult);
  }, [session]);
  const f = session.final!;
  const seconds = Math.min(session.engine.plannedSeconds, Math.floor(f.elapsedMs / 1000));
  return (
    <section class="play">
      <h2>{f.outcome === 'completed' ? 'Session complete' : 'Session ended early'}</h2>
      <p>
        Time: <span class="summary-elapsed">{mmss(seconds)}</span>
      </p>
      {result === 'recorded' && <p>Current streak: {computeStats(store.state, localDate()).currentStreak} days</p>}
      {result === 'skipped' && <p class="muted">Sessions under 10 seconds are not saved to history.</p>}
      {result === 'failed' && (
        <div role="alert" data-error="STORAGE_FULL">
          <p class="error">{messageFor(new AppError('STORAGE_FULL'))}</p>
          <p class="error">This session was not saved to history.</p>
        </div>
      )}
      <button class="primary" disabled={result === null} onClick={onDone}>
        Done
      </button>
    </section>
  );
}
