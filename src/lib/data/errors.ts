export type DataAccessCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID'
  | 'UNAVAILABLE';

/** Stable error for user-scoped adapters. Messages are safe to show to the caller. */
export class DataAccessError extends Error {
  readonly code: DataAccessCode;

  constructor(code: DataAccessCode, message: string) {
    super(message);
    this.name = 'DataAccessError';
    this.code = code;
  }
}

type PostgrestLike = { code?: string; message?: string };

export function mapPostgrestError(error: PostgrestLike, fallback: string): DataAccessError {
  switch (error.code) {
    case '28000':
      return new DataAccessError('UNAUTHENTICATED', 'Authentication required');
    case '42501':
      return new DataAccessError('FORBIDDEN', 'You do not have access to do that');
    case 'P0002':
      return new DataAccessError('NOT_FOUND', 'That record is not available');
    case '40001':
      return new DataAccessError('CONFLICT', 'Profile changed; reload before saving');
    case '22023':
    case '23505':
    case '22P02':
    case '23514':
      return new DataAccessError('INVALID', 'The saved data was rejected. Check your entries and try again.');
    case 'PGRST202':
      return new DataAccessError('UNAVAILABLE', 'Database functions are missing. Apply the latest migrations.');
    default:
      return new DataAccessError('UNAVAILABLE', fallback);
  }
}
