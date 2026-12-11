import type { Booted } from '../boot/boot';

export function App({ boot }: { boot: Booted }) {
  return (
    <main>
      <h1>Haterz</h1>
      {boot.kind === 'guard' && <p>{boot.guard.kind}</p>}
    </main>
  );
}
