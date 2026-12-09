/**
 * Clamp a 1-based page number to the pages that exist for `totalItems` rows at
 * `limit` rows per page. A delete, archive or filter change can leave the
 * current page past the end; the table then jumps to the last valid page
 * instead of showing an empty page with no pagination. A non-positive limit
 * (e.g. -1 set via the API) lets the server pick the page size, so only the
 * lower bound is enforced.
 */
export function clampPage(page: number, totalItems: number, limit: number): number {
  const firstValid = Math.max(1, page);
  if (limit <= 0) return firstValid;
  const lastPage = totalItems > 0 ? Math.ceil(totalItems / limit) : 1;
  return Math.min(firstValid, lastPage);
}
