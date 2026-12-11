import { useState } from 'preact/hooks';
import { dismissStorageBanner } from '../domain/ops';
import { useApp } from './AppContext';

export function Banners(p: { storageBanner: boolean; recoveryFailed: boolean; extra?: string[] }) {
  const { store } = useApp();
  const [storageHidden, setStorageHidden] = useState(false);
  const [recoveryHidden, setRecoveryHidden] = useState(false);
  return (
    <div class="banners">
      {p.storageBanner && !storageHidden && (
        <div class="banner" role="status">
          <span>Your browser may delete this data. Install the app and export a backup.</span>
          <button
            onClick={() => {
              setStorageHidden(true);
              // R6 dismissal is a system write; on failure it stays hidden for this page load only (R5).
              store.system(dismissStorageBanner).catch(() => {});
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      {p.recoveryFailed && !recoveryHidden && (
        <div class="banner" role="status">
          <span>A previous session could not be saved to history.</span>
          <button onClick={() => setRecoveryHidden(true)}>Dismiss</button>
        </div>
      )}
      {p.extra?.map((t) => (
        <div class="banner" role="status" key={t}>
          <span>{t}</span>
        </div>
      ))}
    </div>
  );
}
