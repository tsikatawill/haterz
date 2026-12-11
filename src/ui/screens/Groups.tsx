import { useState } from 'preact/hooks';
import { key } from '../../domain/text';
import { createGroup } from '../../domain/ops';
import { opCtx, useApp } from '../AppContext';
import { ErrorText, TextInput } from '../fields';
import { useAction, useBase, useStoreState } from '../hooks';
import { go, href } from '../router';

export function Groups() {
  const { store } = useApp();
  const s = useStoreState(store);
  const [base, recapture] = useBase(store);
  const [groupName, setGroupName] = useState('');
  const { run, pending, error } = useAction();
  const groups = [...s.groups].sort((a, b) => (key(a.name) < key(b.name) ? -1 : 1));
  const create = () =>
    run(async () => {
      const id = await store.edit(base, (st) => createGroup(st, opCtx(), groupName));
      go({ screen: 'group', id: id! });
    });
  return (
    <section>
      <h2>Groups</h2>
      {groups.length === 0 && <p class="muted">No groups yet.</p>}
      <ul class="list">
        {groups.map((g) => (
          <li key={g.id}>
            <a href={href({ screen: 'group', id: g.id })}>
              <span class="user-text">{g.name}</span>
            </a>
            <span class="muted"> {g.person_ids.length} people</span>
          </li>
        ))}
      </ul>
      <div class="card">
        <TextInput label="Group name" value={groupName} onInput={setGroupName} onFocus={() => groupName === '' && recapture()} onEnter={create} invalid={!!error?.fields.includes('name')} />
        <ErrorText error={error} />
        <button class="primary" disabled={pending} onClick={create}>
          Create group
        </button>
      </div>
    </section>
  );
}
