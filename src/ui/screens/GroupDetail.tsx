import { useState } from 'preact/hooks';
import { addMember, deleteGroup, removeMember, renameGroup } from '../../domain/ops';
import { opCtx, useApp } from '../AppContext';
import { Chip } from '../Chip';
import { Confirm } from '../Confirm';
import { ErrorText, TextInput } from '../fields';
import { useAction, useBase, useStoreState } from '../hooks';
import { go, href } from '../router';
import { byLabel } from './People';

export function GroupDetail({ id }: { id: string }) {
  const { store } = useApp();
  const s = useStoreState(store);
  const g = s.groups.find((x) => x.id === id);
  const toggle = useAction();
  const [confirm, setConfirm] = useState(false);
  if (!g) {
    return (
      <section>
        <p>This group no longer exists.</p>
        <a href={href({ screen: 'groups' })}>Back to groups</a>
      </section>
    );
  }
  const people = [...s.persons].sort(byLabel);
  return (
    <section>
      <h2>
        <span class="user-text">{g.name}</span>
      </h2>
      <RenameGroup key={g.id} id={g.id} current={g.name} />
      <h3>Members</h3>
      {people.length === 0 && <p class="muted">Add people first.</p>}
      <div class="members">
        {people.map((p) => {
          const member = g.person_ids.includes(p.id);
          return (
            <button
              key={p.id}
              class={p.status === 'archived' ? 'member dimmed' : 'member'}
              aria-pressed={member}
              disabled={toggle.pending}
              onClick={() =>
                toggle.run(() =>
                  store.edit(store.base(), (st) => (member ? removeMember(st, opCtx(), id, p.id) : addMember(st, opCtx(), id, p.id))),
                )
              }
            >
              <Chip p={p} />
            </button>
          );
        })}
      </div>
      <ErrorText error={toggle.error} />
      <button class="danger" onClick={() => setConfirm(true)}>
        Delete group
      </button>
      {confirm && <DeleteGroup id={id} onClose={() => setConfirm(false)} />}
    </section>
  );
}

function RenameGroup({ id, current }: { id: string; current: string }) {
  const { store } = useApp();
  const [base, recapture] = useBase(store);
  const [value, setValue] = useState(current);
  const { run, pending, error } = useAction();
  const save = () =>
    run(async () => {
      await store.edit(base, (s) => renameGroup(s, opCtx(), id, value));
      recapture();
    });
  return (
    <div class="card">
      <TextInput label="Rename group" value={value} onInput={setValue} onFocus={recapture} onEnter={save} invalid={!!error?.fields.includes('name')} />
      <ErrorText error={error} />
      <button disabled={pending} onClick={save}>
        Rename
      </button>
    </div>
  );
}

function DeleteGroup({ id, onClose }: { id: string; onClose: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const { run, pending, error } = useAction();
  return (
    <Confirm
      title="Delete this group?"
      body={
        <>
          <p>People and their points are kept. History shows this group as "Deleted group".</p>
          <ErrorText error={error} />
        </>
      }
      confirmLabel="Delete"
      busy={pending}
      onCancel={onClose}
      onConfirm={() =>
        run(async () => {
          await store.edit(base, (s) => deleteGroup(s, opCtx(), id));
          go({ screen: 'groups' });
        })
      }
    />
  );
}
