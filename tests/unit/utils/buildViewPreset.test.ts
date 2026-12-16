import { describe, it, expect } from 'vitest';
import { buildViewPreset, SUPER_TABLE_LAYOUT_ID } from '../../../src/utils/buildViewPreset';
import type { ViewPresetContext } from '../../../src/types/sharedViews.types';

const baseContext: ViewPresetContext = {
  collection: 'orders',
  layoutOptions: { widths: { code: 120 }, editMode: true },
  layoutQuery: { fields: ['code', 'status'], sort: ['-code'], limit: 25 },
  filter: { status: { _eq: 'open' } },
  search: 'abc',
};

describe('buildViewPreset', () => {
  it('nests layout_options and layout_query under the super-layout-table layout id', () => {
    const result = buildViewPreset(baseContext, { name: 'My view', scope: 'me' });
    expect(SUPER_TABLE_LAYOUT_ID).toBe('super-layout-table');
    expect(result.layout).toBe('super-layout-table');
    expect(result.layout_options).toEqual({
      'super-layout-table': { widths: { code: 120 }, editMode: true },
    });
    expect(result.layout_query).toEqual({
      'super-layout-table': { fields: ['code', 'status'], sort: ['-code'], limit: 25 },
    });
  });

  it('writes a legacy sort object as the string array the layout uses', () => {
    const ctx = { ...baseContext, layoutQuery: { fields: ['code'], sort: { by: 'code', desc: true } } };
    const result = buildViewPreset(ctx as unknown as ViewPresetContext, { name: 'Legacy', scope: 'me' });
    expect(result.layout_query).toEqual({ 'super-layout-table': { fields: ['code'], sort: ['-code'] } });
  });

  it('writes a comma-separated sort string as an array', () => {
    const ctx = { ...baseContext, layoutQuery: { sort: 'code, -status' } };
    const result = buildViewPreset(ctx as unknown as ViewPresetContext, { name: 'Legacy', scope: 'me' });
    expect(result.layout_query).toEqual({ 'super-layout-table': { sort: ['code', '-status'] } });
  });

  it('adds no sort when the view has none', () => {
    const ctx = { ...baseContext, layoutQuery: { fields: ['code'] } };
    const result = buildViewPreset(ctx, { name: 'No sort', scope: 'me' });
    expect(result.layout_query).toEqual({ 'super-layout-table': { fields: ['code'] } });
  });

  // Directus' export drawer reads sort[0] of the saved view: an empty array breaks it,
  // a missing sort does not.
  it.each([
    ['null', null],
    ['an empty array', []],
    ['an unreadable value', { desc: true }],
  ])('leaves the sort out when %s normalizes to no entries', (_label, sort) => {
    const ctx = { ...baseContext, layoutQuery: { fields: ['code'], sort } };
    const result = buildViewPreset(ctx as unknown as ViewPresetContext, { name: 'X', scope: 'me' });
    expect(result.layout_query).toEqual({ 'super-layout-table': { fields: ['code'] } });
  });

  describe('with the fields store', () => {
    // 'header-x' is a presentation field (no data); 'ghost' was deleted from the collection.
    const fieldsStore = {
      getField: (collection: string | null, field: string) => {
        if (collection !== 'orders') return null;
        if (field === 'header-x') return { field, type: 'alias', meta: { special: ['alias', 'no-data'] } };
        return ['code', 'status'].includes(field) ? { field } : null;
      },
    };

    it('leaves out columns and sorts the table cannot request', () => {
      const ctx = {
        ...baseContext,
        fieldsStore,
        layoutQuery: { fields: ['header-x', 'code', 'ghost', 'status'], sort: { by: 'header-x', desc: true } },
      };
      const result = buildViewPreset(ctx as unknown as ViewPresetContext, { name: 'X', scope: 'me' });
      expect(result.layout_query).toEqual({ 'super-layout-table': { fields: ['code', 'status'] } });
    });

    it('leaves the fields out when none of them can be requested', () => {
      const ctx = { ...baseContext, fieldsStore, layoutQuery: { fields: ['header-x'], sort: ['-code'] } };
      const result = buildViewPreset(ctx as unknown as ViewPresetContext, { name: 'X', scope: 'me' });
      expect(result.layout_query).toEqual({ 'super-layout-table': { sort: ['-code'] } });
    });
  });

  it('copies collection, filter, search and bookmark name', () => {
    const result = buildViewPreset(baseContext, { name: 'My view', scope: 'me' });
    expect(result.collection).toBe('orders');
    expect(result.filter).toEqual({ status: { _eq: 'open' } });
    expect(result.search).toBe('abc');
    expect(result.bookmark).toBe('My view');
  });

  it('defaults icon to "bookmark" and color to null', () => {
    const result = buildViewPreset(baseContext, { name: 'X', scope: 'all' });
    expect(result.icon).toBe('bookmark');
    expect(result.color).toBeNull();
  });

  it('uses provided icon and color', () => {
    const result = buildViewPreset(baseContext, {
      name: 'X',
      icon: 'star',
      color: 'primary',
      scope: 'me',
    });
    expect(result.icon).toBe('star');
    expect(result.color).toBe('primary');
  });

  it('coerces missing layoutOptions/layoutQuery/filter/search to safe defaults', () => {
    const result = buildViewPreset(
      {
        collection: 'pages',
        layoutOptions: undefined,
        layoutQuery: undefined,
        filter: undefined,
        search: undefined,
      },
      { name: 'Empty', scope: 'me' }
    );
    expect(result.layout_options).toEqual({ 'super-layout-table': {} });
    expect(result.layout_query).toEqual({ 'super-layout-table': {} });
    expect(result.filter).toBeNull();
    expect(result.search).toBeNull();
  });
});
