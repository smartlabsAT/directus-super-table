/**
 * Issue #61: Directus reuses the layout instance when the user switches
 * collection. Rows of the previous collection must never be shown (and so
 * never be edited) under the new collection's name: an edit would PATCH
 * `/items/<new collection>/<old primary key>`.
 *
 * Source-text assertions instead of a component mount, as in
 * clampPage.test.ts and useCollectionReactivity.test.ts: super-table.vue has
 * a large dependency surface. The async interleaving itself (delayed count,
 * delayed old list) is verified end-to-end in the browser.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '..', '..', '..');
const src = readFileSync(resolve(root, 'src', 'super-table.vue'), 'utf-8');
const getItems = src.match(/async function getItems\(\)[\s\S]*?\n}\n/)?.[0] ?? '';

/** Position of `needle` in `haystack`; fails the test when it is missing. */
function positionOf(haystack: string, needle: string): number {
  const index = haystack.indexOf(needle);
  expect(index, `missing: ${needle}`).toBeGreaterThanOrEqual(0);
  return index;
}

describe('super-table.vue collection switch (issue #61)', () => {
  it('finds getItems', () => {
    expect(getItems).not.toBe('');
  });

  it('clears the rows, their collection and pending edits as soon as the collection changes', () => {
    const watcher = src.match(/watch\(collection, \(\) => \{[\s\S]*?\n\}\);/)?.[0] ?? '';
    expect(watcher).toContain('items.value = [];');
    expect(watcher).toContain('itemsCollection.value = null;');
    // Edits are keyed by primary key only: a failed save's leftovers would be
    // shown in, and sent with the next save to, the new collection's row.
    expect(watcher).toContain('resetEdits();');
  });

  it('schedules the new rows from the collection watcher itself', () => {
    // The fingerprint watcher skips scheduling during a manual sort; see
    // superTableCollectionSwitch.mount.test.ts for the behaviour.
    const watcher = src.match(/watch\(collection, \(\) => \{[\s\S]*?\n\}\);/)?.[0] ?? '';
    expect(watcher).toContain('scheduleGetItems();');
  });

  it('remembers the requested collection before awaiting the results', () => {
    const requested = positionOf(getItems, 'const requestedCollection = collection.value;');
    expect(requested).toBeLessThan(positionOf(getItems, 'await Promise.all('));
  });

  it('discards results of a collection that is no longer shown (no rows, no page clamp)', () => {
    const awaited = positionOf(getItems, 'await Promise.all(');
    const discard = positionOf(getItems, 'if (collection.value !== requestedCollection) return;');
    expect(awaited).toBeLessThan(discard);
    expect(discard).toBeLessThan(positionOf(getItems, 'items.value = '));
    expect(discard).toBeLessThan(positionOf(getItems, 'clampPage('));
  });

  it('records the collection of the assigned rows after the discard check', () => {
    const discard = positionOf(getItems, 'if (collection.value !== requestedCollection) return;');
    const recorded = positionOf(getItems, 'itemsCollection.value = requestedCollection;');
    expect(discard).toBeLessThan(recorded);
  });

  it('only allows the relational drawer for rows of the current collection', () => {
    const gate = src.match(/const relationalEditingView = computed<boolean>\([\s\S]*?\n\);/)?.[0];
    expect(gate).toBeDefined();
    expect(gate).toMatch(
      /itemsCollection\.value === collection\.value &&\s*isRelationalEditingView\(/
    );
  });
});
