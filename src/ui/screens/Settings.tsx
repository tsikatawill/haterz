import { useState } from 'preact/hooks';
import type { Envelope } from '../../backup/crypto';
import { exportBackup } from '../../backup/export';
import { readBackupFile, unlockBackup } from '../../backup/import';
import { AppError } from '../../domain/errors';
import { setAmbient } from '../../domain/ops';
import { localDate } from '../../domain/time';
import { SESSION_LOCK, type State } from '../../domain/types';
import type { Base } from '../../store/store';
import { useApp } from '../AppContext';
import { Confirm } from '../Confirm';
import { download } from '../download';
import { ErrorText, TextInput } from '../fields';
import { useAction, useStoreState } from '../hooks';
import { go } from '../router';
import { DeleteEverything } from './DeleteEverything';

export function Settings() {
  const { store } = useApp();
  const s = useStoreState(store);
  const ambient = useAction();
  return (
    <section>
      <h2>Settings</h2>
      <div class="card">
        <button
          aria-pressed={s.settings.ambient_sound}
          disabled={ambient.pending}
          onClick={() => ambient.run(() => store.edit(store.base(), (st) => setAmbient(st, !st.settings.ambient_sound)))}
        >
          Ambient sound
        </button>
        <p class="muted">Plays a quiet loop during sessions. Applies from the next session.</p>
        <ErrorText error={ambient.error} />
      </div>
      <Export />
      <Import />
      <div class="card">
        <h3>Delete everything</h3>
        <DeleteEverything
          onDelete={async () => {
            await store.deleteEverything();
            go({ screen: 'people' });
          }}
        />
      </div>
    </section>
  );
}

function Export() {
  const { store } = useApp();
  const [pass, setPass] = useState('');
  const [repeat, setRepeat] = useState('');
  const { run, pending, error } = useAction();
  return (
    <div class="card">
      <h3>Export a backup</h3>
      <TextInput label="Passphrase (optional)" type="password" value={pass} onInput={setPass} invalid={!!error} />
      <TextInput label="Repeat passphrase" type="password" value={repeat} onInput={setRepeat} invalid={!!error} />
      {pass === '' && repeat === '' && <p class="muted">This file is not encrypted.</p>}
      <ErrorText error={error} />
      <button
        disabled={pending}
        onClick={() =>
          run(async () => {
            const out = await exportBackup(store.state, pass, repeat, localDate());
            download(out.filename, out.blob);
            setPass('');
            setRepeat('');
          })
        }
      >
        Export
      </button>
    </div>
  );
}

function Import() {
  const { store, locks } = useApp();
  const [envelope, setEnvelope] = useState<Envelope | null>(null);
  const [pass, setPass] = useState('');
  const [ready, setReady] = useState<{ state: State; base: Base } | null>(null);
  const [done, setDone] = useState(false);
  const { run, pending, error } = useAction();

  const assertNoSession = () =>
    locks.request(SESSION_LOCK, { ifAvailable: true }, (lock) => {
      if (!lock) throw new AppError('SESSION_ACTIVE');
    });

  return (
    <div class="card">
      <h3>Import a backup</h3>
      <label class="field">
        <span>Backup file</span>
        <input
          type="file"
          accept="application/json,.json"
          disabled={pending}
          onChange={(ev) => {
            const input = ev.currentTarget;
            const file = input.files?.[0];
            input.value = '';
            if (!file) return;
            setDone(false);
            setEnvelope(null);
            void run(async () => {
              await assertNoSession();
              const step = await readBackupFile(file);
              if (step.kind === 'needs-passphrase') setEnvelope(step.envelope);
              else setReady({ state: step.state, base: store.base() });
            });
          }}
        />
      </label>
      {envelope && (
        <>
          <TextInput label="Backup passphrase" type="password" value={pass} onInput={setPass} />
          <button
            disabled={pending}
            onClick={() =>
              run(async () => {
                const state = await unlockBackup(envelope, pass);
                setPass('');
                setEnvelope(null);
                setReady({ state, base: store.base() });
              })
            }
          >
            Unlock
          </button>
        </>
      )}
      <ErrorText error={error} />
      {done && <p role="status">Backup imported.</p>}
      {ready && (
        <Confirm
          title="Replace all current data?"
          body={<p>Everything on this device is replaced by the backup.</p>}
          confirmLabel="Replace"
          busy={pending}
          onCancel={() => setReady(null)}
          onConfirm={() =>
            run(async () => {
              const r = ready;
              setReady(null);
              await store.replaceAll(r.base, r.state);
              setDone(true);
            })
          }
        />
      )}
    </div>
  );
}
