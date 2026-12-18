/**
 * Key of a table cell in the shared `savingCells` map.
 */
export function savingCellKey(primaryKey: string | number, field: string): string {
  return `${primaryKey}_${field}`;
}
