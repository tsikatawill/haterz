import { AppError } from '../domain/errors';
import { cpLen } from '../domain/text';
import type { State } from '../domain/types';
import { encrypt } from './crypto';

/** R31: the full State as a local Blob, optionally encrypted (R42). No Checkpoint, no network. */
export async function exportBackup(
  s: State,
  passphrase: string,
  repeat: string,
  localDate: string,
): Promise<{ filename: string; blob: Blob; encrypted: boolean }> {
  const filename = `backup-${localDate}.json`;
  const plaintext = JSON.stringify(s);
  if (passphrase === '' && repeat === '') {
    return { filename, blob: new Blob([plaintext], { type: 'application/json' }), encrypted: false };
  }
  const n = cpLen(passphrase.normalize('NFC'));
  if (passphrase !== repeat || n < 8 || n > 128) throw new AppError('VALIDATION_FAILED', { fields: ['passphrase'] });
  const env = await encrypt(plaintext, passphrase);
  return { filename, blob: new Blob([JSON.stringify(env)], { type: 'application/json' }), encrypted: true };
}
