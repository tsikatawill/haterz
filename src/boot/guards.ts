import { validateState } from '../domain/schema';
import { DATA_KEY, type State } from '../domain/types';

export type Guard =
  | { kind: 'storage-unavailable' }
  | { kind: 'unsupported' }
  | { kind: 'newer' }
  | { kind: 'unreadable'; raw: string };

interface GuardWindow {
  readonly localStorage: { getItem(k: string): string | null };
  navigator: { locks?: unknown };
}

/** R40: the first matching launch guard, or null. Writes nothing. */
export function checkGuards(win: GuardWindow): Guard | null {
  let raw: string | null;
  try {
    raw = win.localStorage.getItem(DATA_KEY);
  } catch {
    return { kind: 'storage-unavailable' };
  }
  if (!win.navigator.locks) return { kind: 'unsupported' };
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'unreadable', raw };
  }
  const v = (parsed as { schema_version?: unknown } | null)?.schema_version;
  if (typeof v === 'number' && v > 1) return { kind: 'newer' };
  try {
    validateState(parsed);
  } catch {
    return { kind: 'unreadable', raw };
  }
  return null;
}

/** R6: true when the "may delete this data" banner should show. */
export async function storageBannerNeeded(nav: { storage?: { persist?: () => Promise<boolean> } }, s: State): Promise<boolean> {
  let persisted = false;
  try {
    persisted = (await nav.storage?.persist?.()) === true;
  } catch {
    persisted = false;
  }
  return !persisted && !s.settings.storage_banner_dismissed;
}

/** R34: the only Trusted Types rule — script URLs must be exactly /sw.js. */
export function swScriptURL(input: string): string {
  if (input !== '/sw.js') throw new TypeError(`Blocked script URL: ${input}`);
  return input;
}

interface TTPolicy {
  createScriptURL(s: string): unknown;
}

let policy: TTPolicy | null = null;

/** Registers /sw.js through the `haterz` Trusted Types policy where supported. */
export async function registerServiceWorker(win: {
  navigator: { serviceWorker?: { register(url: unknown): Promise<unknown> } };
  trustedTypes?: { createPolicy(name: string, rules: { createScriptURL: (s: string) => string }): TTPolicy };
}): Promise<void> {
  const sw = win.navigator.serviceWorker;
  if (!sw) return;
  let url: unknown = '/sw.js';
  if (win.trustedTypes) {
    policy ??= win.trustedTypes.createPolicy('haterz', { createScriptURL: swScriptURL });
    url = policy.createScriptURL('/sw.js');
  }
  await sw.register(url);
}

/** R40 step 4: the stored string, unchanged. */
export function rawBackupDownload(raw: string, localDate: string): { filename: string; blob: Blob } {
  return { filename: `backup-raw-${localDate}.txt`, blob: new Blob([raw], { type: 'text/plain' }) };
}
