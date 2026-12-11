import { AppError } from '../domain/errors';

export const ENVELOPE_FORMAT = 'haterz-enc-v1';
export const ITERATIONS = 600000;

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const ENVELOPE_KEYS = ['format', 'iterations', 'salt', 'iv', 'ciphertext'];

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** R42: AES-GCM-256 with a PBKDF2-SHA-256 key; fresh 16-byte salt and 12-byte IV. */
export async function encrypt(plaintext: string, passphrase: string): Promise<Envelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { format: ENVELOPE_FORMAT, iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(new Uint8Array(ct)) };
}

const bad = () => new AppError('IMPORT_INVALID', { reason: '(root) is invalid' });

/** R42: exact keys and iterations, checked before any key derivation. */
export function checkEnvelope(o: Record<string, unknown>): Envelope {
  const keys = Object.keys(o);
  if (keys.length !== ENVELOPE_KEYS.length || !ENVELOPE_KEYS.every((k) => keys.includes(k))) throw bad();
  if (o.format !== ENVELOPE_FORMAT || o.iterations !== ITERATIONS) throw bad();
  for (const k of ['salt', 'iv', 'ciphertext']) if (typeof o[k] !== 'string') throw bad();
  try {
    if (fromB64(o.salt as string).length !== 16 || fromB64(o.iv as string).length !== 12) throw bad();
    fromB64(o.ciphertext as string);
  } catch {
    throw bad();
  }
  return o as unknown as Envelope;
}

/** R42: decrypts; any failure is "Wrong passphrase or damaged file". The passphrase is never stored. */
export async function decrypt(env: Envelope, passphrase: string): Promise<string> {
  try {
    const key = await deriveAesKey(passphrase, fromB64(env.salt));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.ciphertext));
    return new TextDecoder('utf-8', { fatal: true }).decode(pt);
  } catch {
    throw new AppError('IMPORT_INVALID', { reason: 'Wrong passphrase or damaged file' });
  }
}
