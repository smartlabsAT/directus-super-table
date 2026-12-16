/** Separator of a sort given as one string, as in the Directus `sort` query parameter. */
const SORT_STRING_SEPARATOR = ',';

/**
 * Reads a stored sort as the string array the layout writes today. Presets saved by
 * older versions can hold a `{ by, desc }` object or a comma-separated string; any other
 * shape means no sort instead of breaking the layout.
 */
export function normalizeStoredSort(stored: unknown): string[] {
  if (Array.isArray(stored)) {
    return stored.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
  }
  if (typeof stored === 'string') {
    return stored
      .split(SORT_STRING_SEPARATOR)
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '');
  }
  if (stored && typeof stored === 'object') {
    const { by, desc } = stored as { by?: unknown; desc?: unknown };
    if (typeof by === 'string' && by !== '') return [desc === true ? `-${by}` : by];
  }
  return [];
}
