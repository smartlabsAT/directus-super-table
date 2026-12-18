import { describe, it, expect } from 'vitest';
import { savingCellKey } from '@/utils/savingCellKey';

describe('savingCellKey', () => {
  it('joins the primary key and the field with an underscore', () => {
    expect(savingCellKey(7, 'tags')).toBe('7_tags');
    expect(savingCellKey('a/b', 'c')).toBe('a/b_c');
  });
});
