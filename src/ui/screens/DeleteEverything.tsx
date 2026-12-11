import { useState } from 'preact/hooks';
import { ErrorText, TextInput } from '../fields';
import { useAction } from '../hooks';

/** R33: enabled only once the owner types DELETE exactly. */
export function DeleteEverything({ onDelete }: { onDelete: () => Promise<void> }) {
  const [typed, setTyped] = useState('');
  const { run, pending, error } = useAction();
  return (
    <>
      <p>Removes every person, point, group, session and setting from this device. This cannot be undone.</p>
      <TextInput label="Type DELETE to confirm" value={typed} onInput={setTyped} />
      <ErrorText error={error} />
      <button class="danger" disabled={pending || typed !== 'DELETE'} onClick={() => run(onDelete)}>
        Delete everything
      </button>
    </>
  );
}
