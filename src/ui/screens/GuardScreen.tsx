import type { Guard } from '../../boot/guards';
import { rawBackupDownload } from '../../boot/guards';
import { localDate } from '../../domain/time';
import { browserKV, browserLocks } from '../../store/kv';
import { deleteAllData } from '../../store/store';
import { download } from '../download';
import { DeleteEverything } from './DeleteEverything';

/** R40: replaces the whole UI; the only writes are this screen's own actions. */
export function GuardScreen({ guard }: { guard: Guard }) {
  switch (guard.kind) {
    case 'storage-unavailable':
      return <p>Storage is unavailable in this browser mode.</p>;
    case 'unsupported':
      return <p>Browser not supported.</p>;
    case 'newer':
      return (
        <>
          <p>A newer version of Haterz is open. Reload to update.</p>
          <button class="primary" onClick={() => location.reload()}>
            Reload
          </button>
        </>
      );
    case 'unreadable':
      return (
        <>
          <p>Stored data is unreadable.</p>
          <div class="card">
            <button
              onClick={() => {
                const out = rawBackupDownload(guard.raw, localDate());
                download(out.filename, out.blob);
              }}
            >
              Export raw data
            </button>
          </div>
          <div class="card">
            <DeleteEverything
              onDelete={async () => {
                await deleteAllData(browserKV(), browserLocks());
                location.reload();
              }}
            />
          </div>
        </>
      );
  }
}
