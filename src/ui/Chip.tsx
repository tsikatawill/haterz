import type { Person } from '../domain/types';

export function Chip({ p }: { p: Pick<Person, 'label' | 'emoji' | 'colour'> }) {
  return (
    <span class={`chip c-${p.colour}`}>
      {p.emoji && (
        <span class="emoji" aria-hidden="true">
          {p.emoji}
        </span>
      )}
      <span class="label">{p.label}</span>
    </span>
  );
}
