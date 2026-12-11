import { useState } from 'preact/hooks';
import { AppError } from '../../domain/errors';
import { key } from '../../domain/text';
import { isEligible, type Target } from '../../session/queue';
import { startSession } from '../../session/runner';
import { useApp } from '../AppContext';
import { Chip } from '../Chip';
import { ErrorText, TextInput } from '../fields';
import { useAction, useStoreState } from '../hooks';
import { go, href } from '../router';
import { browserRunnerEnv } from '../runnerEnv';
import { byLabel } from './People';

const PRESETS = [1, 3, 5, 10, 20];

const sameTarget = (a: Target | null, b: Target) =>
  !!a && a.type === b.type && (a.type !== 'person' || a.personId === (b as typeof a).personId) && (a.type !== 'group' || a.groupId === (b as typeof a).groupId);

export function SessionSetup() {
  const { store, kv, locks, setSession } = useApp();
  const s = useStoreState(store);
  const last = Math.round(s.settings.last_duration_seconds / 60);
  const [target, setTarget] = useState<Target | null>(null);
  const [preset, setPreset] = useState<number | null>(PRESETS.includes(last) ? last : null);
  const [custom, setCustom] = useState(PRESETS.includes(last) ? '' : String(last));
  const { run, pending, error } = useAction();

  const persons = s.persons.filter((p) => p.status === 'active').sort(byLabel);
  const groups = [...s.groups].sort((a, b) => (key(a.name) < key(b.name) ? -1 : 1));
  const option = (t: Target, content: preact.ComponentChildren, k: string) => {
    const ok = isEligible(s, t);
    return (
      <button key={k} class="target" aria-pressed={sameTarget(target, t)} disabled={!ok} onClick={() => setTarget(t)}>
        {content}
      </button>
    );
  };

  // Start runs inside the click handler: startSession unlocks audio before its first await (Review Focus 1).
  const start = () =>
    run(async () => {
      if (!target) throw new AppError('NO_POINTS');
      const active = await startSession(browserRunnerEnv(store, kv, locks), target, preset ?? custom);
      setSession(active);
      go({ screen: 'play' });
    });

  if (s.persons.length === 0) {
    return (
      <section>
        <h2>Start a session</h2>
        <p class="muted">No one here yet.</p>
        <a href={href({ screen: 'people' })}>Add someone</a>
      </section>
    );
  }

  return (
    <section>
      <h2>Start a session</h2>
      <h3>Who</h3>
      <div class="targets">
        {persons.map((p) => option({ type: 'person', personId: p.id }, <Chip p={p} />, p.id))}
        {groups.map((g) => option({ type: 'group', groupId: g.id }, <span class="user-text">{g.name}</span>, g.id))}
        {option({ type: 'everyone' }, 'Everyone', 'everyone')}
      </div>
      <h3>How long</h3>
      <div class="row">
        {PRESETS.map((m) => (
          <button
            key={m}
            aria-pressed={preset === m}
            onClick={() => {
              setPreset(m);
              setCustom('');
            }}
          >
            {m} min
          </button>
        ))}
      </div>
      <TextInput
        label="Custom minutes"
        inputMode="numeric"
        value={custom}
        invalid={!!error?.fields.includes('duration')}
        onInput={(v) => {
          setCustom(v);
          setPreset(null);
        }}
      />
      <ErrorText error={error} />
      <button class="primary big" disabled={pending || !target} onClick={start}>
        Start
      </button>
    </section>
  );
}
