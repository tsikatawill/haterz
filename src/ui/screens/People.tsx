import { useState } from 'preact/hooks';
import { key } from '../../domain/text';
import type { Person, State } from '../../domain/types';
import { useApp } from '../AppContext';
import { Chip } from '../Chip';
import { useStoreState } from '../hooks';
import { go, href } from '../router';
import { PersonForm } from './PersonForm';

export const byLabel = (a: Person, b: Person) => (key(a.label) < key(b.label) ? -1 : key(a.label) > key(b.label) ? 1 : 0);
export const pointCount = (s: State, id: string) => s.points.filter((p) => p.person_id === id).length;

export function People() {
  const { store } = useApp();
  const s = useStoreState(store);
  const [adding, setAdding] = useState(false);
  const active = s.persons.filter((p) => p.status === 'active').sort(byLabel);
  const archived = s.persons.length - active.length;
  return (
    <section>
      <h2>People</h2>
      {active.length === 0 && !adding && <p class="muted">No one here yet.</p>}
      <ul class="list">
        {active.map((p) => (
          <li key={p.id}>
            <a href={href({ screen: 'person', id: p.id })}>
              <Chip p={p} />
            </a>
            <span class="muted"> {pointCount(s, p.id)} points</span>
          </li>
        ))}
      </ul>
      {adding ? (
        <PersonForm onDone={(id) => go({ screen: 'person', id })} onCancel={() => setAdding(false)} />
      ) : (
        <button class="primary" onClick={() => setAdding(true)}>
          Add someone
        </button>
      )}
      <p>
        <a href={href({ screen: 'archived' })}>Archived ({archived})</a>
      </p>
    </section>
  );
}
