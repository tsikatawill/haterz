import { AppError } from '../domain/errors';
import { NewerVersionError, SchemaError, validateState } from '../domain/schema';
import type { State } from '../domain/types';
import { ENVELOPE_FORMAT, checkEnvelope, decrypt, type Envelope } from './crypto';

export const MAX_IMPORT_BYTES = 10_485_760;

export type ImportStep = { kind: 'needs-passphrase'; envelope: Envelope } | { kind: 'ready'; state: State };

const invalid = (reason: string) => new AppError('IMPORT_INVALID', { reason });

function parseObject(text: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw invalid('(root) is invalid');
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw invalid('(root) is invalid');
  return v as Record<string, unknown>;
}

function toState(o: unknown): State {
  try {
    return validateState(o);
  } catch (e) {
    if (e instanceof NewerVersionError) throw invalid('Backup is from a newer version');
    if (e instanceof SchemaError) throw invalid(e.message);
    throw e;
  }
}

/** R32 steps 2–4 on decrypted or plaintext JSON text. */
export function parseBackupText(text: string): State {
  return toState(parseObject(text));
}

/** R32 steps 1–4: size check before reading, strict UTF-8, envelope detection, strict schema. */
export async function readBackupFile(file: Blob): Promise<ImportStep> {
  if (file.size > MAX_IMPORT_BYTES) throw invalid('File is larger than 10 MB');
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw invalid('(root) is invalid');
  }
  const o = parseObject(text);
  if (o.format === ENVELOPE_FORMAT) return { kind: 'needs-passphrase', envelope: checkEnvelope(o) };
  return { kind: 'ready', state: toState(o) };
}

/** R42: decrypts, then R32 from step 2. */
export async function unlockBackup(env: Envelope, passphrase: string): Promise<State> {
  return parseBackupText(await decrypt(env, passphrase));
}
