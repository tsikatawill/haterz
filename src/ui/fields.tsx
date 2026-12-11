import { AppError, messageFor } from '../domain/errors';

/**
 * R37: every text field carries these four attributes, has no name attribute and sits outside any form element.
 * Set as attributes via a ref: Chrome's boolean `autocorrect` property would turn "off" into "on".
 */
const LOCKED: Array<[string, string]> = [
  ['autocomplete', 'off'],
  ['spellcheck', 'false'],
  ['autocorrect', 'off'],
  ['autocapitalize', 'off'],
];

function lock(el: HTMLElement | null): void {
  if (el) for (const [k, v] of LOCKED) el.setAttribute(k, v);
}

interface FieldProps {
  label: string;
  value: string;
  onInput: (v: string) => void;
  invalid?: boolean;
  onFocus?: () => void;
  onEnter?: () => void;
}

export function TextInput(p: FieldProps & { type?: 'text' | 'password'; inputMode?: 'text' | 'numeric' }) {
  return (
    <label class="field">
      <span>{p.label}</span>
      <input
        ref={lock}
        type={(p.type ?? 'text') as 'text'}
        inputMode={p.inputMode}
        value={p.value}
        aria-invalid={p.invalid ? 'true' : undefined}
        onInput={(e) => p.onInput(e.currentTarget.value)}
        onFocus={p.onFocus}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && p.onEnter) {
            e.preventDefault();
            p.onEnter();
          }
        }}
      />
    </label>
  );
}

export function TextArea(p: FieldProps & { rows?: number }) {
  return (
    <label class="field">
      <span>{p.label}</span>
      <textarea
        ref={lock}
        rows={p.rows ?? 3}
        value={p.value}
        aria-invalid={p.invalid ? 'true' : undefined}
        onInput={(e) => p.onInput(e.currentTarget.value)}
        onFocus={p.onFocus}
      />
    </label>
  );
}

/** R2: the inline error with its code. */
export function ErrorText({ error }: { error: AppError | null }) {
  if (!error) return null;
  return (
    <p role="alert" class="error" data-error={error.code}>
      {messageFor(error)}
    </p>
  );
}
