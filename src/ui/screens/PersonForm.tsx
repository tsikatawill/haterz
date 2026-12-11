import { useState } from 'preact/hooks';
import { EMOJI } from '../../domain/emoji';
import { createPerson, editPerson } from '../../domain/ops';
import { COLOURS, type Colour, type Person } from '../../domain/types';
import { opCtx, useApp } from '../AppContext';
import { ErrorText, TextInput } from '../fields';
import { useAction, useBase } from '../hooks';

/** F2: add or edit a person's label, emoji and colour (R8, R9). */
export function PersonForm(p: { person?: Person; onDone: (id: string) => void; onCancel: () => void }) {
  const { store } = useApp();
  const [base] = useBase(store);
  const [label, setLabel] = useState(p.person?.label ?? '');
  const [emoji, setEmoji] = useState<string | null>(p.person?.emoji ?? null);
  const [colour, setColour] = useState<Colour>(p.person?.colour ?? 'grey');
  const { run, pending, error } = useAction();
  const bad = (f: string) => !!error?.fields.includes(f);

  const save = () =>
    run(async () => {
      const input = { label, emoji, colour };
      if (p.person) {
        const id = p.person.id;
        await store.edit(base, (s) => editPerson(s, opCtx(), id, input));
        p.onDone(id);
      } else {
        const id = await store.edit(base, (s) => createPerson(s, opCtx(), input));
        p.onDone(id!);
      }
    });

  return (
    <div class="card">
      <TextInput label="Label" value={label} onInput={setLabel} invalid={bad('label')} onEnter={save} />
      <div class="field">
        <span>Emoji</span>
        <div class="emoji-grid" role="group" aria-label="Emoji">
          <button type="button" aria-pressed={emoji === null} onClick={() => setEmoji(null)}>
            None
          </button>
          {EMOJI.map((e) => (
            <button type="button" key={e} class="emoji-btn" aria-pressed={emoji === e} onClick={() => setEmoji(e)}>
              {e}
            </button>
          ))}
        </div>
      </div>
      <label class="field">
        <span>Colour</span>
        <select value={colour} aria-invalid={bad('colour') ? 'true' : undefined} onChange={(e) => setColour(e.currentTarget.value as Colour)}>
          {COLOURS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <ErrorText error={error} />
      <div class="row">
        <button class="primary" disabled={pending} onClick={save}>
          Save
        </button>
        <button onClick={p.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
