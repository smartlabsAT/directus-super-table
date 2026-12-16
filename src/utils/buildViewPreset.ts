import type { SaveViewInput, ViewPresetContext } from '../types/sharedViews.types';
import { filterValidFields, filterValidSort } from './fieldValidity';
import { normalizeStoredSort } from './normalizeStoredSort';

export const SUPER_TABLE_LAYOUT_ID = 'super-layout-table';

export interface ViewPreset {
  collection: string;
  layout: string;
  layout_options: Record<string, any>;
  layout_query: Record<string, any>;
  filter: Record<string, any> | null;
  search: string | null;
  bookmark: string;
  icon: string;
  color: string | null;
}

// Writes the layout query in the current format. A sort saved by an older version (object
// or comma-separated string) becomes the string array the layout uses, and an empty sort is
// left out: Directus core (e.g. the export drawer) reads `sort[0]` of the saved view directly.
// With the fields store, columns and sorts the table cannot request (deleted fields,
// presentation and group fields) are left out as well, so the export does not request them.
function normalizeLayoutQuery(ctx: ViewPresetContext): Record<string, any> {
  const { fields, sort, ...rest } = ctx.layoutQuery ?? {};
  const result: Record<string, any> = { ...rest };

  if (fields !== undefined) {
    if (ctx.fieldsStore && Array.isArray(fields)) {
      const requestable = filterValidFields(fields, ctx.collection, ctx.fieldsStore);
      if (requestable.length > 0) result.fields = requestable;
    } else {
      result.fields = fields;
    }
  }

  const sortEntries = ctx.fieldsStore
    ? filterValidSort(normalizeStoredSort(sort), ctx.collection, ctx.fieldsStore)
    : normalizeStoredSort(sort);
  if (sortEntries.length > 0) result.sort = sortEntries;

  return result;
}

// Nests layout state under the layout id so the preset round-trips through native bookmarks.
export function buildViewPreset(ctx: ViewPresetContext, input: SaveViewInput): ViewPreset {
  return {
    collection: ctx.collection,
    layout: SUPER_TABLE_LAYOUT_ID,
    layout_options: { [SUPER_TABLE_LAYOUT_ID]: ctx.layoutOptions ?? {} },
    layout_query: { [SUPER_TABLE_LAYOUT_ID]: normalizeLayoutQuery(ctx) },
    filter: ctx.filter ?? null,
    search: ctx.search ?? null,
    bookmark: input.name,
    icon: input.icon || 'bookmark',
    color: input.color ?? null,
  };
}
