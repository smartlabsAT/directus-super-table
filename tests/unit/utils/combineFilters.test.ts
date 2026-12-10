import { describe, it, expect } from 'vitest';
import type { Field, Filter } from '@directus/types';
import { combineFilters } from '../../../src/utils/combineFilters';
import { sanitizeFilter } from '../../../src/utils/sanitizeFilter';
import {
  buildSearchFilter,
  type BuildSearchFilterArgs,
} from '../../../src/utils/buildSearchFilter';
import { createSearchSchemaStores } from '../../fixtures/searchSchema';

describe('combineFilters', () => {
  const preset = { status: { _eq: 'published' } } as Filter;
  const search = { _or: [{ title: { _icontains: 'Berg' } }] } as Filter;

  it('returns undefined when neither filter is set', () => {
    expect(combineFilters(undefined, undefined)).toBeUndefined();
    expect(combineFilters(null, null)).toBeUndefined();
  });

  it('returns the preset filter alone', () => {
    expect(combineFilters(preset, null)).toBe(preset);
  });

  it('returns the search filter alone', () => {
    expect(combineFilters(undefined, search)).toBe(search);
  });

  it('ANDs both filters, preset first', () => {
    expect(combineFilters(preset, search)).toEqual({ _and: [preset, search] });
  });
});

describe('combineFilters with a sanitized preset and the junction view search', () => {
  // A view on the M2A junction itself searches `item:service.name` as
  // `{ 'item:service': { name: … } }`. Only the preset filter is sanitized;
  // the search filter is already gated by the role-filtered fields store and
  // must reach the API unchanged.
  function junctionViewSearch(): Filter | null {
    const stores = createSearchSchemaStores();
    return buildSearchFilter({
      query: 'Berg',
      visibleFields: ['item:service.name'],
      fieldsInCollection: stores.fieldsStore.getFieldsForCollection(
        'posts_treatment'
      ) as unknown as Field[],
      collection: 'posts_treatment',
      fieldsStore: stores.fieldsStore as unknown as BuildSearchFilterArgs['fieldsStore'],
      relationsStore: stores.relationsStore as unknown as BuildSearchFilterArgs['relationsStore'],
    });
  }
  const scopedClause = { 'item:service': { name: { _icontains: 'Berg' } } };
  // The literal scope key `item:service` is not a readable field name.
  const canRead = (field: string) => ['id', 'item'].includes(field);

  it('keeps the scoped search clause when the preset is removed entirely', () => {
    const search = junctionViewSearch();
    expect(search).toEqual({ _or: [scopedClause] });

    const { sanitized, removed } = sanitizeFilter({ status: { _eq: 'published' } }, canRead);
    expect(removed).toEqual(['status']);
    expect(combineFilters(sanitized as Filter | null, search)).toEqual({ _or: [scopedClause] });
  });

  it('keeps the scoped search clause next to a readable preset', () => {
    const preset = { id: { _nnull: true } } as Filter;
    const { sanitized } = sanitizeFilter(preset, canRead);
    expect(combineFilters(sanitized as Filter | null, junctionViewSearch())).toEqual({
      _and: [preset, { _or: [scopedClause] }],
    });
  });
});
