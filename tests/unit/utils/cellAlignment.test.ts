import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..', '..', '..');

// Displays such as `raw` (and empty-value placeholders) render bare text inside
// the flex `.cell-display`; text-align cannot move a flex item, so the column
// alignment has to reach `.cell-display` as justify-content. `safe` keeps the
// start of an overflowing text visible instead of clipping it on both sides.
describe('column alignment for plain-text cell content', () => {
  const src = readFileSync(resolve(root, 'src', 'super-table.vue'), 'utf-8');

  it('centers the flex cell content of a center-aligned column (safe)', () => {
    expect(src).toMatch(
      /:deep\(td\.align-center \.cell-display\)\s*\{\s*justify-content:\s*center;\s*justify-content:\s*safe center;\s*\}/
    );
  });

  it('right-aligns the flex cell content of a right-aligned column (safe)', () => {
    expect(src).toMatch(
      /:deep\(td\.align-right \.cell-display\)\s*\{\s*justify-content:\s*flex-end;\s*justify-content:\s*safe flex-end;\s*\}/
    );
  });

  it('keeps the edit-mode lock icon in the flex flow so right-aligned text cannot run under it', () => {
    const popover = readFileSync(
      resolve(root, 'src', 'components', 'InlineEditPopover.vue'),
      'utf-8'
    );
    const lockRule = popover.match(/\n\.lock-icon \{[^}]*\}/)?.[0] ?? '';
    expect(lockRule).not.toBe('');
    expect(lockRule).not.toMatch(/position:\s*absolute/);
    expect(lockRule).toMatch(/flex-shrink:\s*0/);
  });
});
