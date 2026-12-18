import { describe, it, expect } from 'vitest';
import { classifySaveFailure, formatSaveError, SAVE_UNCLEAR_TEXT } from '@/utils/saveError';

interface Entry {
  message?: string;
  code?: unknown;
  field?: unknown;
}

function directusError(status: number, errors?: Entry[]) {
  return {
    response: {
      status,
      data: errors
        ? {
            errors: errors.map((e) => ({
              message: e.message ?? 'msg',
              ...(e.code !== undefined
                ? {
                    extensions: {
                      code: e.code,
                      ...(e.field !== undefined ? { field: e.field } : {}),
                    },
                  }
                : {}),
            })),
          }
        : undefined,
    },
  };
}

const validation = (field?: unknown): Entry => ({ code: 'FAILED_VALIDATION', field });
const withErrors = (status: number, errors: unknown) => ({ response: { status, data: { errors } } });

describe('classifySaveFailure', () => {
  it.each([
    [403, 'FORBIDDEN'],
    [400, 'RECORD_NOT_UNIQUE'],
    [400, 'NOT_NULL_VIOLATION'],
    [400, 'INVALID_PAYLOAD'],
    [400, 'INVALID_FOREIGN_KEY'],
    [400, 'CONTAINS_NULL_VALUES'],
    [400, 'VALUE_TOO_LONG'],
    [400, 'VALUE_OUT_OF_RANGE'],
  ])('%i %s is a definite rejection', (status, code) => {
    expect(classifySaveFailure(directusError(status, [{ code }]))).toBe('rejected');
  });

  it('accepts FAILED_VALIDATION with a real field', () => {
    expect(classifySaveFailure(directusError(400, [validation('title')]))).toBe('rejected');
  });

  it.each([
    ['a flow path', '$trigger'],
    ['a flow path ($last)', '$last'],
    ['a missing field', undefined],
    ['an empty field', ''],
    ['a non-string field', 5],
  ])('treats FAILED_VALIDATION with %s as unclear', (_label, field) => {
    expect(classifySaveFailure(directusError(400, [validation(field)]))).toBe('unclear');
  });

  it('treats a bare 400 without errors as unclear', () => {
    expect(classifySaveFailure({ response: { status: 400 } })).toBe('unclear');
  });

  it('treats other 400 codes as unclear', () => {
    expect(classifySaveFailure(directusError(400, [{ code: 'INVALID_QUERY' }]))).toBe('unclear');
    expect(classifySaveFailure(directusError(400, [{ code: 'MY_HOOK_ERROR' }]))).toBe('unclear');
  });

  it('treats an error without a code as unclear', () => {
    expect(classifySaveFailure(directusError(400, [{}]))).toBe('unclear');
  });

  it('requires every entry to be a rejection code', () => {
    expect(
      classifySaveFailure(
        directusError(400, [validation('title'), { code: 'INTERNAL_SERVER_ERROR' }])
      )
    ).toBe('unclear');
  });

  it('is unclear when an unknown code comes first and a valid one last', () => {
    expect(
      classifySaveFailure(directusError(400, [{ code: 'MY_HOOK_ERROR' }, validation('title')]))
    ).toBe('unclear');
  });

  it('accepts several valid 400 entries', () => {
    expect(
      classifySaveFailure(directusError(400, [validation('title'), { code: 'RECORD_NOT_UNIQUE' }]))
    ).toBe('rejected');
  });

  it('is unclear when FORBIDDEN is mixed into a 400', () => {
    expect(
      classifySaveFailure(directusError(400, [validation('title'), { code: 'FORBIDDEN' }]))
    ).toBe('unclear');
  });

  it('requires the matching status', () => {
    expect(classifySaveFailure(directusError(400, [{ code: 'FORBIDDEN' }]))).toBe('unclear');
    expect(classifySaveFailure(directusError(403, [validation('title')]))).toBe('unclear');
  });

  it('treats server errors and timeouts as unclear', () => {
    expect(classifySaveFailure(directusError(500, [{ code: 'INTERNAL_SERVER_ERROR' }]))).toBe(
      'unclear'
    );
    expect(classifySaveFailure({ response: { status: 502 } })).toBe('unclear');
    expect(classifySaveFailure({ response: { status: 504 } })).toBe('unclear');
  });

  it('treats errors without a response as unclear', () => {
    expect(classifySaveFailure(new Error('Network Error'))).toBe('unclear');
    expect(classifySaveFailure(undefined)).toBe('unclear');
  });

  it.each([
    ['an object', { code: 'FAILED_VALIDATION' }],
    ['a string', 'FAILED_VALIDATION'],
    ['an empty array', []],
    ['[null]', [null]],
  ])('does not throw and is unclear when errors is %s', (_label, errors) => {
    expect(classifySaveFailure(withErrors(400, errors))).toBe('unclear');
  });

  it('is unclear when the code is an array', () => {
    expect(
      classifySaveFailure(
        withErrors(400, [{ message: 'm', extensions: { code: ['FAILED_VALIDATION'], field: 'title' } }])
      )
    ).toBe('unclear');
  });

  it('ignores an outer status without response.status', () => {
    expect(
      classifySaveFailure({
        status: 400,
        response: {
          data: { errors: [{ message: 'm', extensions: { code: 'RECORD_NOT_UNIQUE' } }] },
        },
      })
    ).toBe('unclear');
  });

  it('does not match inherited object keys as codes', () => {
    expect(classifySaveFailure(directusError(400, [{ code: 'constructor' }]))).toBe('unclear');
  });
});

describe('formatSaveError', () => {
  it('maps 403 to the permission text', () => {
    expect(
      formatSaveError({ response: { status: 403, data: { errors: [{ message: 'x' }] } } })
    ).toBe('You do not have permission to update this field');
  });

  it('maps a bare status 403 to the permission text', () => {
    expect(formatSaveError({ status: 403 })).toBe('You do not have permission to update this field');
  });

  it('uses the first server message', () => {
    expect(formatSaveError(directusError(400, [{ message: 'Value has to be unique' }]))).toBe(
      'Value has to be unique'
    );
  });

  it('falls back to the generic text', () => {
    expect(formatSaveError(new Error('Network Error'))).toBe('Failed to save changes');
    expect(formatSaveError(directusError(400, [{ message: '' }]))).toBe('Failed to save changes');
  });

  it('uses the generic text for a bare non-403 status without a server message', () => {
    expect(formatSaveError({ status: 500 })).toBe('Failed to save changes');
  });
});

describe('SAVE_UNCLEAR_TEXT', () => {
  it('has the agreed copy', () => {
    expect(SAVE_UNCLEAR_TEXT).toBe(
      'The server did not confirm the change. It may or may not have been saved; check the value before trying again.'
    );
  });
});
