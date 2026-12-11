import { useState } from 'preact/hooks';
import { clearHistory } from '../../domain/ops';
import { localDate } from '../../domain/time';
import type { SessionRecord, State } from '../../domain/types';
import { computeStats, historyOrder } from '../../stats';
import { useApp } from '../AppContext';
import { Confirm } from '../Confirm';
import { mmss } from '../download';
import { ErrorText } from '../fields';
import { useAction, useBase, useStoreState } from '../hooks';
import { href } from '../router';

function targetText(s: State, r: SessionRecord): string {
  if (r.target_type === 'everyone') return 'Everyone';
  if (r.target_type === 'group') return s.groups.find((g) => g.id === r.group_id)?.name ?? 'Deleted group';
  return s.persons.find((p) => p.id === r.person_ids[0])?.label ?? '';
}

export function History() {
  const { store } = useApp();
  const s = useStoreState(store);
  const [confirm, setConfirm] = useState(false);
  const stats = computeStats(s, localDate());
  const records = historyOrder(s);
  return (
    <section>
      <h2>History</h2>
      <ul class="stats">
        <li>Total sessions: {stats.total}</li>
        <li>Total minutes: {stats.minutes}</li>
        <li>Current streak: {stats.currentStreak}</li>
        <li>Longest streak: {stats.longestStreak}</li>
      </ul>
      {s.persons.some((p) => stats.perPerson[p.id]) && (
        <>
          <h3>Sessions per person</h3>
          <ul class="stats">
            {s.persons
              .filter((p) => stats.perPerson[p.id])
              .map((p) => (
                <li key={p.id} class="user-text">
                  {p.label}: {stats.perPerson[p.id]}
                </li>
              ))}
          </ul>
        </>
      )}
      <h3>Sessions</h3>
      {records.length === 0 ? (
        <>
          <p class="muted">No sessions yet.</p>
          {s.persons.length === 0 && <a href={href({ screen: 'people' })}>Add someone</a>}
        </>
      ) : (
        <>
          <ul class="list">
            {records.map((r) => (
              <li key={r.id}>
                <span class="user-text">
                  {r.local_date} · {targetText(s, r)} · {mmss(r.elapsed_seconds)} · {r.outcome === 'completed' ? 'Completed' : 'Ended early'}
                </span>
              </li>
            ))}
          </ul>
          <button class="danger" onClick={() => setConfirm(true)}>
            Clear history
          </button>
        </>
      )}
      {confirm && <ClearHistory onClose={() => setConfirm(false)} />}
    </section>
  );
}

function ClearHistory({ onClose }: { onClose: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const { run, pending, error } = useAction();
  return (
    <Confirm
      title="Clear all history?"
      body={
        <>
          <p>People, points and groups are kept.</p>
          <ErrorText error={error} />
        </>
      }
      confirmLabel="Clear history"
      busy={pending}
      onCancel={onClose}
      onConfirm={() =>
        run(async () => {
          await store.edit(base, clearHistory);
          onClose();
        })
      }
    />
  );
}
