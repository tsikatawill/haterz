/** The subset of localStorage the app uses. */
export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/** The subset of the Web Locks API the app uses. */
export interface Locks {
  request<T>(name: string, opts: { ifAvailable?: boolean }, cb: (lock: object | null) => T | Promise<T>): Promise<T>;
}

export function browserKV(): KV {
  const ls = window.localStorage;
  return {
    getItem: (k) => ls.getItem(k),
    setItem: (k, v) => ls.setItem(k, v),
    removeItem: (k) => ls.removeItem(k),
  };
}

export function browserLocks(): Locks {
  const lm = navigator.locks;
  return {
    request: (name, opts, cb) =>
      lm.request(name, { ifAvailable: !!opts.ifAvailable }, (lock) => cb(lock)) as Promise<never>,
  };
}
