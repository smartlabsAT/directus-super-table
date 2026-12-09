import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..', '..', '..');

describe('direct boolean toggle target collection', () => {
  const src = readFileSync(
    resolve(root, 'src', 'components', 'EditableCellRelational.vue'),
    'utf-8'
  );
  const toggle = src.match(/<BooleanToggleCell[\s\S]*?\/>/)?.[0] ?? '';

  it('renders the BooleanToggleCell', () => {
    expect(toggle).not.toBe('');
  });

  it('patches the field collection, never a row data field named "collection"', () => {
    expect(toggle).not.toMatch(/item\??\.collection/);
    expect(toggle).toMatch(/:collection="field\?\.collection/);
  });

  it('passes no cell editor a row data field named "collection" as its collection', () => {
    expect(src).not.toMatch(/:collection="item\??\.collection/);
  });
});
