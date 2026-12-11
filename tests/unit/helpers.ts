import { expect } from 'vitest';
import { AppError, type ErrorCode } from '../../src/domain/errors';

function check(e: unknown, code: ErrorCode, extra?: Partial<AppError>) {
  expect(e, 'expected an AppError').toBeInstanceOf(AppError);
  const err = e as AppError;
  expect(err.code).toBe(code);
  if (extra) for (const [k, v] of Object.entries(extra)) expect((err as any)[k], k).toEqual(v);
}

export function expectAppError(fn: () => unknown, code: ErrorCode, extra?: Partial<AppError>): void {
  let thrown: unknown = null;
  try {
    fn();
  } catch (e) {
    thrown = e;
  }
  check(thrown, code, extra);
}

export async function expectAppErrorAsync(p: Promise<unknown> | (() => Promise<unknown>), code: ErrorCode, extra?: Partial<AppError>): Promise<void> {
  let thrown: unknown = null;
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    thrown = e;
  }
  check(thrown, code, extra);
}
