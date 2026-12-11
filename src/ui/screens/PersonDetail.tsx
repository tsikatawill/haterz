import { useState } from 'preact/hooks';
import { addPoint, archivePerson, deletePerson, deletePoint, editPoint, restorePerson } from '../../domain/ops';
import { LIMITS, type Point } from '../../domain/types';
import { opCtx, useApp } from '../AppContext';
import { Chip } from '../Chip';
import { Confirm } from '../Confirm';
import { ErrorText, TextArea } from '../fields';
import { useAction, useBase, useStoreState } from '../hooks';
import { go, href } from '../router';
import { PersonForm } from './PersonForm';

export function PersonDetail({ id }: { id: string }) {
  const { store } = useApp();
  const s = useStoreState(store);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const oneTap = useAction();
  const p = s.persons.find((x) => x.id === id);
  if (!p) {
    return (
      <section>
        <p>This person no longer exists.</p>
        <a href={href({ screen: 'people' })}>Back to people</a>
      </section>
    );
  }
  const points = s.points.filter((x) => x.person_id === id).sort((a, b) => a.seq - b.seq);
  const archived = p.status === 'archived';

  return (
    <section>
      <h2>
        <Chip p={p} />
      </h2>
      {archived && <p class="badge">Archived</p>}
      {editing && !archived ? (
        <PersonForm person={p} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
      ) : (
        <div class="row">
          {archived ? (
            <button disabled={oneTap.pending} onClick={() => oneTap.run(() => store.edit(store.base(), (st) => restorePerson(st, opCtx(), id)))}>
              Restore
            </button>
          ) : (
            <>
              <button onClick={() => setEditing(true)}>Edit person</button>
              <button disabled={oneTap.pending} onClick={() => oneTap.run(() => store.edit(store.base(), (st) => archivePerson(st, opCtx(), id)))}>
                Archive
              </button>
            </>
          )}
          <button class="danger" onClick={() => setConfirmDelete(true)}>
            Delete person
          </button>
        </div>
      )}
      <ErrorText error={oneTap.error} />

      <h3>
        Points <span class="muted">{points.length} / {LIMITS.pointsPerPerson}</span>
      </h3>
      {points.length === 0 && <p class="muted">No points yet.</p>}
      <ul class="list points">
        {points.map((pt) => (
          <PointItem key={pt.id} point={pt} readOnly={archived} />
        ))}
      </ul>
      {!archived && <AddPoint personId={id} />}

      {confirmDelete && <DeletePerson id={id} label={p.label} onClose={() => setConfirmDelete(false)} />}
    </section>
  );
}

function DeletePerson({ id, label, onClose }: { id: string; label: string; onClose: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const { run, pending, error } = useAction();
  return (
    <Confirm
      title="Delete this person?"
      body={
        <>
          <p class="user-text">{label}</p>
          <p>Their points are deleted and they are removed from groups and history. This cannot be undone.</p>
          <ErrorText error={error} />
        </>
      }
      confirmLabel="Delete"
      busy={pending}
      onCancel={onClose}
      onConfirm={() =>
        run(async () => {
          await store.edit(base, (s) => deletePerson(s, opCtx(), id));
          go({ screen: 'people' });
        })
      }
    />
  );
}

function PointItem({ point, readOnly }: { point: Point; readOnly: boolean }) {
  const { store } = useApp();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <li>
      {editing ? (
        <PointEditor point={point} onClose={() => setEditing(false)} />
      ) : (
        <>
          <span class="user-text">{point.text}</span>
          {!readOnly && (
            <span class="row">
              <button onClick={() => setEditing(true)}>Edit</button>
              <button class="danger" onClick={() => setConfirm(true)}>
                Delete
              </button>
            </span>
          )}
        </>
      )}
      {confirm && <DeletePoint point={point} onClose={() => setConfirm(false)} store={store} />}
    </li>
  );
}

function DeletePoint({ point, onClose, store }: { point: Point; onClose: () => void; store: ReturnType<typeof useApp>['store'] }) {
  const [base] = useBase(store);
  const { run, pending, error } = useAction();
  return (
    <Confirm
      title="Delete this point?"
      body={
        <>
          <p class="user-text">{point.text}</p>
          <ErrorText error={error} />
        </>
      }
      confirmLabel="Delete"
      busy={pending}
      onCancel={onClose}
      onConfirm={() =>
        run(async () => {
          await store.edit(base, (s) => deletePoint(s, opCtx(), point.id));
          onClose();
        })
      }
    />
  );
}

function PointEditor({ point, onClose }: { point: Point; onClose: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const [text, setText] = useState(point.text);
  const { run, pending, error } = useAction();
  return (
    <div class="card">
      <TextArea label="Edit point" value={text} onInput={setText} invalid={!!error?.fields.includes('text')} />
      <ErrorText error={error} />
      <div class="row">
        <button
          class="primary"
          disabled={pending}
          onClick={() =>
            run(async () => {
              await store.edit(base, (s) => editPoint(s, opCtx(), point.id, text));
              onClose();
            })
          }
        >
          Save point
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

function AddPoint({ personId }: { personId: string }) {
  const { store } = useApp();
  const [base, recapture] = useBase(store);
  const [text, setText] = useState('');
  const { run, pending, error } = useAction();
  const add = () =>
    run(async () => {
      await store.edit(base, (s) => addPoint(s, opCtx(), personId, text));
      setText('');
      recapture();
    });
  return (
    <div class="card">
      <TextArea label="New point" value={text} onInput={setText} onFocus={() => text === '' && recapture()} invalid={!!error?.fields.includes('text')} />
      <ErrorText error={error} />
      <button class="primary" disabled={pending} onClick={add}>
        Add point
      </button>
    </div>
  );
}
