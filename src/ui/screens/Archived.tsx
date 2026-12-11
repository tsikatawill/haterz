import { useState } from 'preact/hooks';
import { deletePerson, restorePerson } from '../../domain/ops';
import type { Person } from '../../domain/types';
import { opCtx, useApp } from '../AppContext';
import { Chip } from '../Chip';
import { Confirm } from '../Confirm';
import { ErrorText } from '../fields';
import { useAction, useBase, useStoreState } from '../hooks';
import { href } from '../router';
import { byLabel } from './People';

export function Archived() {
  const { store } = useApp();
  const s = useStoreState(store);
  const oneTap = useAction();
  const [deleting, setDeleting] = useState<Person | null>(null);
  const archived = s.persons.filter((p) => p.status === 'archived').sort(byLabel);
  return (
    <section>
      <h2>Archived</h2>
      {archived.length === 0 && <p class="muted">No archived people.</p>}
      <ul class="list">
        {archived.map((p) => (
          <li key={p.id}>
            <a href={href({ screen: 'person', id: p.id })}>
              <Chip p={p} />
            </a>
            <span class="row">
              <button disabled={oneTap.pending} onClick={() => oneTap.run(() => store.edit(store.base(), (st) => restorePerson(st, opCtx(), p.id)))}>
                Restore
              </button>
              <button class="danger" onClick={() => setDeleting(p)}>
                Delete
              </button>
            </span>
          </li>
        ))}
      </ul>
      <ErrorText error={oneTap.error} />
      {deleting && <ConfirmDelete person={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}

function ConfirmDelete({ person, onClose }: { person: Person; onClose: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const { run, pending, error } = useAction();
  return (
    <Confirm
      title="Delete this person?"
      body={
        <>
          <p class="user-text">{person.label}</p>
          <ErrorText error={error} />
        </>
      }
      confirmLabel="Delete"
      busy={pending}
      onCancel={onClose}
      onConfirm={() =>
        run(async () => {
          await store.edit(base, (s) => deletePerson(s, opCtx(), person.id));
          onClose();
        })
      }
    />
  );
}
