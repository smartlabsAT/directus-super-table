/**
 * Shared handling of failed saves: classify whether the server definitely
 * rejected the write or the outcome is unclear, and format the error text.
 */

export type SaveFailureKind = 'rejected' | 'unclear';

export const SAVE_FAILED_TITLE = 'Save failed';
export const SAVE_UNCLEAR_TITLE = 'Save not confirmed';
export const SAVE_UNCLEAR_TEXT =
  'The server did not confirm the change. It may or may not have been saved; check the value before trying again.';
export const SAVE_PERMISSION_TEXT = 'You do not have permission to update this field';
export const SAVE_FALLBACK_TEXT = 'Failed to save changes';

const STATUS_FORBIDDEN = 403;
const STATUS_BAD_REQUEST = 400;
const CODE_FAILED_VALIDATION = 'FAILED_VALIDATION';
/** Flow data paths (`$trigger`, `$last`, ...) start with this prefix. */
const FLOW_PATH_PREFIX = '$';

/** Directus error codes that prove the write was rejected, mapped to their HTTP status. */
export const WRITE_REJECTION_CODES: Readonly<Record<string, number>> = {
  FORBIDDEN: STATUS_FORBIDDEN,
  FAILED_VALIDATION: STATUS_BAD_REQUEST,
  INVALID_PAYLOAD: STATUS_BAD_REQUEST,
  RECORD_NOT_UNIQUE: STATUS_BAD_REQUEST,
  INVALID_FOREIGN_KEY: STATUS_BAD_REQUEST,
  NOT_NULL_VIOLATION: STATUS_BAD_REQUEST,
  CONTAINS_NULL_VALUES: STATUS_BAD_REQUEST,
  VALUE_TOO_LONG: STATUS_BAD_REQUEST,
  VALUE_OUT_OF_RANGE: STATUS_BAD_REQUEST,
};

interface DirectusErrorEntry {
  message?: unknown;
  extensions?: { code?: unknown; field?: unknown };
}

interface SaveErrorShape {
  status?: number;
  response?: { status?: number; data?: { errors?: unknown } };
}

function asShape(error: unknown): SaveErrorShape | undefined {
  return error && typeof error === 'object' ? (error as SaveErrorShape) : undefined;
}

function getErrorEntries(error: unknown): DirectusErrorEntry[] {
  const errors = asShape(error)?.response?.data?.errors;
  return Array.isArray(errors) ? (errors as DirectusErrorEntry[]) : [];
}

/**
 * A FAILED_VALIDATION entry only proves a rejected write when it names a real
 * item field; a flow condition validates against flow data (field like `$trigger`).
 */
function hasRealValidationField(entry: DirectusErrorEntry): boolean {
  const field = entry.extensions?.field;
  return typeof field === 'string' && field !== '' && !field.startsWith(FLOW_PATH_PREFIX);
}

/**
 * 'rejected' only when every server error is a write-rejection code with its matching status.
 *
 * Assumption: standard Directus errors only. Custom hooks or a flow's "throw error"
 * operation can produce identical payloads after a committed write, which no
 * status/code rule can detect.
 */
export function classifySaveFailure(error: unknown): SaveFailureKind {
  const status = asShape(error)?.response?.status;
  const entries = getErrorEntries(error);
  if (status === undefined || entries.length === 0) return 'unclear';

  const allRejected = entries.every((entry) => {
    const code = entry?.extensions?.code;
    return (
      typeof code === 'string' &&
      Object.prototype.hasOwnProperty.call(WRITE_REJECTION_CODES, code) &&
      WRITE_REJECTION_CODES[code] === status &&
      (code !== CODE_FAILED_VALIDATION || hasRealValidationField(entry))
    );
  });
  return allRejected ? 'rejected' : 'unclear';
}

/** User-facing text for a failed save. */
export function formatSaveError(error: unknown): string {
  const shape = asShape(error);
  const status = shape?.response?.status ?? shape?.status;
  if (status === STATUS_FORBIDDEN) return SAVE_PERMISSION_TEXT;

  const message = getErrorEntries(error)[0]?.message;
  return typeof message === 'string' && message ? message : SAVE_FALLBACK_TEXT;
}
