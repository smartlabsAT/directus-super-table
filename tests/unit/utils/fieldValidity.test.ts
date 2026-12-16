import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isFieldValid,
  isSortFieldValid,
  filterValidFields,
  filterValidSort,
  filterValidColumnDisplays,
  validateDeepPath,
} from '@/utils/fieldValidity';
import type { DescribeHop, HopInfo } from '@/utils/resolveRelationalPath';

const COLLECTION = 'issue_47_test';
const KNOWN_FIELDS = new Set(['id', 'title', 'status', 'price', 'translations', 'tags']);
// Presentation and group fields: alias fields Directus marks as holding no data.
const NO_DATA_FIELDS: Record<string, string[]> = {
  'header-gmz2gn': ['alias', 'no-data'],
  details: ['alias', 'no-data', 'group'],
};
// Alias fields that do carry data through a relation.
const DATA_ALIAS_SPECIALS: Record<string, string[]> = {
  translations: ['translations'],
  tags: ['m2m'],
};

function makeFieldsStore() {
  return {
    getField: vi.fn((collection: string | null, field: string) => {
      if (collection !== COLLECTION) return null;
      if (field in NO_DATA_FIELDS) {
        return { collection, field, type: 'alias', meta: { special: NO_DATA_FIELDS[field] } };
      }
      if (!KNOWN_FIELDS.has(field)) return null;
      const special = DATA_ALIAS_SPECIALS[field];
      return special ? { collection, field, type: 'alias', meta: { special } } : { collection, field };
    }),
  };
}

describe('isFieldValid', () => {
  let fieldsStore: ReturnType<typeof makeFieldsStore>;

  beforeEach(() => {
    fieldsStore = makeFieldsStore();
  });

  it('returns true for an existing plain field', () => {
    expect(isFieldValid('title', COLLECTION, fieldsStore)).toBe(true);
  });

  it('returns false for a deleted plain field', () => {
    expect(isFieldValid('obsolete_notes', COLLECTION, fieldsStore)).toBe(false);
  });

  it('accepts dotted relations as long as the root field exists', () => {
    expect(isFieldValid('tags.name', COLLECTION, fieldsStore)).toBe(true);
    expect(isFieldValid('translations.description', COLLECTION, fieldsStore)).toBe(true);
  });

  it('rejects dotted relations whose root field is gone', () => {
    expect(isFieldValid('ghosts.label', COLLECTION, fieldsStore)).toBe(false);
  });

  it('rejects presentation and group fields, which hold no data and cannot be queried', () => {
    expect(isFieldValid('header-gmz2gn', COLLECTION, fieldsStore)).toBe(false);
    expect(isFieldValid('details', COLLECTION, fieldsStore)).toBe(false);
  });

  it('keeps alias fields that carry data through a relation', () => {
    expect(isFieldValid('translations', COLLECTION, fieldsStore)).toBe(true);
    expect(isFieldValid('tags', COLLECTION, fieldsStore)).toBe(true);
  });

  it('strips language suffix before validating root', () => {
    expect(isFieldValid('translations.description:de-DE', COLLECTION, fieldsStore)).toBe(true);
    expect(isFieldValid('ghosts.label:en-US', COLLECTION, fieldsStore)).toBe(false);
  });

  it.each([null, undefined, '', 0 as unknown as string, {} as unknown as string])(
    'rejects non-string / empty input %p',
    (input) => {
      expect(isFieldValid(input as string | null | undefined, COLLECTION, fieldsStore)).toBe(false);
    }
  );

  it('rejects when collection is null/empty', () => {
    expect(isFieldValid('title', null, fieldsStore)).toBe(false);
    expect(isFieldValid('title', '', fieldsStore)).toBe(false);
  });

  it('rejects degenerate keys like ":" or "."', () => {
    expect(isFieldValid(':', COLLECTION, fieldsStore)).toBe(false);
    expect(isFieldValid('.', COLLECTION, fieldsStore)).toBe(false);
    expect(isFieldValid(':de-DE', COLLECTION, fieldsStore)).toBe(false);
  });

  it('does not consult fieldsStore for invalid input (short-circuit)', () => {
    isFieldValid('', COLLECTION, fieldsStore);
    isFieldValid(null, COLLECTION, fieldsStore);
    isFieldValid('title', null, fieldsStore);
    expect(fieldsStore.getField).not.toHaveBeenCalled();
  });
});

describe('isSortFieldValid', () => {
  let fieldsStore: ReturnType<typeof makeFieldsStore>;

  beforeEach(() => {
    fieldsStore = makeFieldsStore();
  });

  it('accepts a sort entry with leading "-" (descending)', () => {
    expect(isSortFieldValid('-title', COLLECTION, fieldsStore)).toBe(true);
  });

  it('rejects desc-prefixed entries pointing at deleted fields', () => {
    expect(isSortFieldValid('-obsolete_notes', COLLECTION, fieldsStore)).toBe(false);
  });

  it('handles desc + language suffix together', () => {
    expect(isSortFieldValid('-translations.description:de-DE', COLLECTION, fieldsStore)).toBe(true);
    expect(isSortFieldValid('-ghosts.label:de-DE', COLLECTION, fieldsStore)).toBe(false);
  });

  it('rejects null/empty input', () => {
    expect(isSortFieldValid(null, COLLECTION, fieldsStore)).toBe(false);
    expect(isSortFieldValid('', COLLECTION, fieldsStore)).toBe(false);
  });
});

describe('filterValidFields', () => {
  let fieldsStore: ReturnType<typeof makeFieldsStore>;

  beforeEach(() => {
    fieldsStore = makeFieldsStore();
  });

  it('drops presentation and group columns saved by older versions', () => {
    const input = ['header-gmz2gn', 'details', 'title', 'translations.description'];
    expect(filterValidFields(input, COLLECTION, fieldsStore)).toEqual([
      'title',
      'translations.description',
    ]);
  });

  it('returns only the still-existing fields, in original order', () => {
    const input = ['title', 'obsolete_notes', 'price', 'ghosts.label', 'translations.description'];
    expect(filterValidFields(input, COLLECTION, fieldsStore)).toEqual([
      'title',
      'price',
      'translations.description',
    ]);
  });

  it('returns [] when every entry is invalid (caller falls back to default)', () => {
    expect(filterValidFields(['ghost_a', 'ghost_b'], COLLECTION, fieldsStore)).toEqual([]);
  });

  it('returns [] for null/undefined/empty input', () => {
    expect(filterValidFields(null, COLLECTION, fieldsStore)).toEqual([]);
    expect(filterValidFields(undefined, COLLECTION, fieldsStore)).toEqual([]);
    expect(filterValidFields([], COLLECTION, fieldsStore)).toEqual([]);
  });
});

describe('filterValidSort', () => {
  let fieldsStore: ReturnType<typeof makeFieldsStore>;

  beforeEach(() => {
    fieldsStore = makeFieldsStore();
  });

  it('keeps valid sort entries with desc prefix and drops stale ones', () => {
    const input = ['-title', 'obsolete_notes', '-ghosts.label', 'price'];
    expect(filterValidSort(input, COLLECTION, fieldsStore)).toEqual(['-title', 'price']);
  });

  it('returns [] when every entry references a deleted field', () => {
    expect(filterValidSort(['ghost_a', '-ghost_b'], COLLECTION, fieldsStore)).toEqual([]);
  });

  it('drops a sort on a presentation or group field', () => {
    expect(filterValidSort(['-details', 'title'], COLLECTION, fieldsStore)).toEqual(['title']);
  });
});

describe('filterValidColumnDisplays', () => {
  let fieldsStore: ReturnType<typeof makeFieldsStore>;

  beforeEach(() => {
    fieldsStore = makeFieldsStore();
  });

  it('keeps entries whose root field still exists', () => {
    const input = {
      title: { template: '{{title}}' },
      tags: { template: '{{name}}' },
    };
    expect(filterValidColumnDisplays(input, COLLECTION, fieldsStore)).toEqual({
      title: { template: '{{title}}' },
      tags: { template: '{{name}}' },
    });
  });

  it('drops entries whose root field has been deleted', () => {
    const input = {
      title: { template: '{{title}}' },
      ghost: { template: '{{name}}' },
    };
    expect(filterValidColumnDisplays(input, COLLECTION, fieldsStore)).toEqual({
      title: { template: '{{title}}' },
    });
  });

  it('keeps translation root entries (translations.title, no language suffix)', () => {
    const input = {
      'translations.title': { template: '📌 {{title}}' },
    };
    expect(filterValidColumnDisplays(input, COLLECTION, fieldsStore)).toEqual({
      'translations.title': { template: '📌 {{title}}' },
    });
  });

  it('returns {} for null/undefined/empty input', () => {
    expect(filterValidColumnDisplays(null, COLLECTION, fieldsStore)).toEqual({});
    expect(filterValidColumnDisplays(undefined, COLLECTION, fieldsStore)).toEqual({});
    expect(filterValidColumnDisplays({}, COLLECTION, fieldsStore)).toEqual({});
  });

  it('returns {} when collection is null', () => {
    const input = { title: { template: '{{title}}' } };
    expect(filterValidColumnDisplays(input, null, fieldsStore)).toEqual({});
  });
});

describe('validateDeepPath', () => {
  const makeDescribeHop =
    (map: Record<string, HopInfo>): DescribeHop =>
    (collection, field) =>
      map[`${collection}.${field}`] ?? { kind: 'scalar' };

  const deepFieldsStore = {
    getField: (collection: string | null, field: string) =>
      [
        'service.translations',
        'service.name',
        'service.blocks',
        'service.attachments',
        'service_translations.label',
        // M2O -> M2O chain: service.owner -> owner.parent -> org.name
        'service.owner',
        'owner.parent',
        'org.name',
      ].includes(`${collection}.${field}`)
        ? { collection, field }
        : null,
  };
  const describeHop = makeDescribeHop({
    'service.translations': { kind: 'translations', relatedCollection: 'service_translations' },
    'service.blocks': { kind: 'm2a', relatedCollection: null },
    'service.attachments': { kind: 'files', relatedCollection: 'directus_files' },
    'service.owner': { kind: 'm2o', relatedCollection: 'owner' },
    'owner.parent': { kind: 'm2o', relatedCollection: 'org' },
  });

  it('accepts a valid multi-hop path', () => {
    expect(validateDeepPath('service', 'translations.label', deepFieldsStore, describeHop)).toEqual(
      { valid: true }
    );
  });

  it('rejects an unknown leaf with a reason naming the resolved collection', () => {
    const r = validateDeepPath('service', 'translations.missing', deepFieldsStore, describeHop);
    expect(r.valid).toBe(false);
    expect(r.reason).toContain('service_translations.missing');
  });

  it('rejects a scalar middle segment', () => {
    const r = validateDeepPath('service', 'name.deeper', deepFieldsStore, describeHop);
    expect(r.valid).toBe(false);
    expect(r.reason).toContain('service.name');
  });

  it('accepts a valid pure M2O -> M2O -> scalar chain (owner.parent.name)', () => {
    expect(validateDeepPath('service', 'owner.parent.name', deepFieldsStore, describeHop)).toEqual({
      valid: true,
    });
  });

  it('rejects an invalid leaf after a two-hop M2O chain, naming the deepest collection', () => {
    const r = validateDeepPath('service', 'owner.parent.ghost', deepFieldsStore, describeHop);
    expect(r.valid).toBe(false);
    expect(r.reason).toContain('org.ghost');
  });

  it('rejects an unknown root segment and an empty path', () => {
    expect(validateDeepPath('service', 'ghost.label', deepFieldsStore, describeHop).valid).toBe(
      false
    );
    expect(validateDeepPath('service', '', deepFieldsStore, describeHop).valid).toBe(false);
  });

  it('skips $-virtual segments like the renderer does', () => {
    expect(
      validateDeepPath('service', 'translations.$thumbnail.label', deepFieldsStore, describeHop)
        .valid
    ).toBe(true);
  });

  it('stays permissive when a hop cannot be walked further (unknown related collection)', () => {
    expect(validateDeepPath('service', 'blocks.title', deepFieldsStore, describeHop).valid).toBe(
      true
    );
  });

  it('stays permissive when the fields store throws mid-walk', () => {
    const throwing = {
      getField: (collection: string | null, field: string) => {
        if (collection === 'service_translations') throw new Error('not hydrated');
        return deepFieldsStore.getField(collection, field);
      },
    };
    expect(validateDeepPath('service', 'translations.label', throwing, describeHop).valid).toBe(
      true
    );
  });

  it('stays permissive across a files hop (junction level is not walkable)', () => {
    expect(
      validateDeepPath('service', 'attachments.directus_files_id.title', deepFieldsStore, describeHop)
        .valid
    ).toBe(true);
  });
});
