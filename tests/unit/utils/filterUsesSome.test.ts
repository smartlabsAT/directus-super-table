import { describe, it, expect } from 'vitest';
import {
  filterNeedsDistinctCount,
  filterUsesSome,
  readablePrimaryKeyField,
} from '@/utils/filterUsesSome';

describe('filterUsesSome', () => {
  it('detects a top-level _some operator', () => {
    const filter = { translations: { _some: { text: { _icontains: 'hello' } } } };
    expect(filterUsesSome(filter)).toBe(true);
  });

  it('detects _some nested inside an _or array', () => {
    const filter = {
      _or: [
        { title: { _icontains: 'hello' } },
        { translations: { _some: { text: { _icontains: 'hello' } } } },
      ],
    };
    expect(filterUsesSome(filter)).toBe(true);
  });

  it('detects _some nested inside an _and array', () => {
    const filter = {
      _and: [
        { status: { _eq: 'published' } },
        { tags: { _some: { name: { _icontains: 'news' } } } },
      ],
    };
    expect(filterUsesSome(filter)).toBe(true);
  });

  it('returns false for plain field filters with no _some', () => {
    const filter = {
      _or: [
        { title: { _icontains: 'hello' } },
        { id: { _eq: 42 } },
      ],
    };
    expect(filterUsesSome(filter)).toBe(false);
  });

  it('returns false for null and undefined', () => {
    expect(filterUsesSome(null)).toBe(false);
    expect(filterUsesSome(undefined)).toBe(false);
  });

  it('returns false for keys that merely start with _some (exact match only)', () => {
    // Hypothetical key that is NOT the _some operator
    const filter = { _something: { title: { _eq: 'x' } } };
    expect(filterUsesSome(filter)).toBe(false);
  });
});

describe('filterNeedsDistinctCount', () => {
  it('is true for a _some or _none operator', () => {
    expect(filterNeedsDistinctCount({ a: { _some: { b: { _eq: 1 } } } })).toBe(true);
    expect(filterNeedsDistinctCount({ a: { _none: { b: { _eq: 1 } } } })).toBe(true);
  });

  it('is true for a filter that nests through a relation without an operator', () => {
    expect(
      filterNeedsDistinctCount({ topic: { translations: { title: { _icontains: 'x' } } } })
    ).toBe(true);
    expect(filterNeedsDistinctCount({ user_created: { email: { _icontains: 'x' } } })).toBe(true);
  });

  it('finds a nested relation inside _and / _or', () => {
    expect(
      filterNeedsDistinctCount({
        _and: [
          { status: { _neq: 'archived' } },
          {
            _or: [{ title: { _icontains: 'x' } }, { user_created: { email: { _icontains: 'x' } } }],
          },
        ],
      })
    ).toBe(true);
    expect(filterNeedsDistinctCount({ _or: [{ tags: { _some: { name: { _eq: 'x' } } } }] })).toBe(
      true
    );
  });

  it('is false for filters on the collection itself', () => {
    expect(filterNeedsDistinctCount({ title: { _icontains: 'x' } })).toBe(false);
    expect(filterNeedsDistinctCount({ _and: [{ status: { _neq: 'archived' } }] })).toBe(false);
    expect(filterNeedsDistinctCount({ id: { _null: true } })).toBe(false);
  });

  it('is false for null and undefined', () => {
    expect(filterNeedsDistinctCount(null)).toBe(false);
    expect(filterNeedsDistinctCount(undefined)).toBe(false);
  });

  it('treats comparison-operator values as data, never as nesting', () => {
    expect(filterNeedsDistinctCount({ status: { _in: ['a', 'b'] } })).toBe(false);
    expect(filterNeedsDistinctCount({ d: { _between: ['$NOW(-1 day)', '$NOW'] } })).toBe(false);
    expect(filterNeedsDistinctCount({ d: { _gt: '$NOW' } })).toBe(false);
    expect(filterNeedsDistinctCount({ data: { _json: { _some: { _eq: 'yes' } } } })).toBe(false);
    expect(
      filterNeedsDistinctCount({
        geometry: {
          _intersects: { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] } },
        },
      })
    ).toBe(false);
  });
});

describe('readablePrimaryKeyField', () => {
  const pk = { field: 'uid', schema: { is_primary_key: true } };
  const title = { field: 'title', schema: { is_primary_key: false } };

  it('returns the primary key the role can read', () => {
    expect(readablePrimaryKeyField([title, pk])).toBe('uid');
  });

  it('returns undefined when the primary key is not in the role-filtered fields', () => {
    expect(readablePrimaryKeyField([title])).toBeUndefined();
    expect(readablePrimaryKeyField([])).toBeUndefined();
    expect(readablePrimaryKeyField(undefined)).toBeUndefined();
  });

  it('does not take a readable non-key field named id for the primary key', () => {
    expect(readablePrimaryKeyField([{ field: 'id', schema: { is_primary_key: false } }])).toBe(
      undefined
    );
    expect(readablePrimaryKeyField([{ field: 'id', schema: null }])).toBeUndefined();
  });

  it('ignores malformed entries', () => {
    expect(readablePrimaryKeyField([null, { schema: { is_primary_key: true } }, pk])).toBe('uid');
  });
});
