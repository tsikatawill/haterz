export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'DUPLICATE_LABEL'
  | 'DUPLICATE_NAME'
  | 'LIMIT_REACHED'
  | 'INVALID_STATE'
  | 'STALE_DATA'
  | 'STORAGE_FULL'
  | 'NO_POINTS'
  | 'SESSION_ACTIVE'
  | 'IMPORT_INVALID';

export interface AppErrorOpts {
  fields?: string[];
  limit?: 'people' | 'points' | 'groups';
  archived?: boolean;
  reason?: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly fields: string[];
  readonly limit?: 'people' | 'points' | 'groups';
  readonly archived?: boolean;
  readonly reason?: string;

  constructor(code: ErrorCode, opts: AppErrorOpts = {}) {
    super(code);
    this.name = 'AppError';
    this.code = code;
    this.fields = opts.fields ?? [];
    this.limit = opts.limit;
    this.archived = opts.archived;
    this.reason = opts.reason;
  }
}

const LIMIT_TEXT = { people: '100 people', points: '50 points', groups: '20 groups' } as const;

/** The R2 message for an error, verbatim. */
export function messageFor(e: AppError): string {
  switch (e.code) {
    case 'VALIDATION_FAILED':
      return 'Check the highlighted field.';
    case 'DUPLICATE_LABEL':
      return 'You already have someone with this label.';
    case 'DUPLICATE_NAME':
      return 'You already have a group with this name.';
    case 'LIMIT_REACHED':
      return `Limit reached: ${LIMIT_TEXT[e.limit ?? 'people']}.`;
    case 'INVALID_STATE':
      return e.archived ? 'Restore this person first.' : "This action isn't available now.";
    case 'STALE_DATA':
      return 'This changed in another tab. Your edit was not saved; check and try again.';
    case 'STORAGE_FULL':
      return 'Storage is full. Clear history or delete people, then try again.';
    case 'NO_POINTS':
      return 'Add at least one point first.';
    case 'SESSION_ACTIVE':
      return 'A session is running. End it first.';
    case 'IMPORT_INVALID':
      return `Can't import: ${e.reason ?? 'the file is invalid'}.`;
  }
}
