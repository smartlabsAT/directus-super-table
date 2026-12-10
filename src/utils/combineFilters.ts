import type { Filter } from '@directus/types';

/**
 * Combine the (already sanitized) preset/user filter with the toolbar search
 * filter into the filter sent with every item request:
 *   - neither set → undefined (no filter)
 *   - one set     → that filter unchanged
 *   - both set    → `{ _and: [preset, search] }`
 *
 * The search filter is deliberately not passed through `sanitizeFilter`: it
 * is built from the role-filtered fields store (only readable fields produce
 * clauses), and the permission check there reads a key literally, so a valid
 * M2A scope key such as `item:service` would be dropped.
 */
export function combineFilters(
  sanitizedPreset: Filter | null | undefined,
  search: Filter | null | undefined
): Filter | undefined {
  if (sanitizedPreset && search) return { _and: [sanitizedPreset, search] } as Filter;
  return sanitizedPreset ?? search ?? undefined;
}
