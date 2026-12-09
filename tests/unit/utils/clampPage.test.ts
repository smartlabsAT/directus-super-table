import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clampPage } from '@/utils/clampPage';

const root = resolve(__dirname, '..', '..', '..');

describe('clampPage', () => {
  it('keeps a page that is still in range', () => {
    expect(clampPage(1, 30, 25)).toBe(1);
    expect(clampPage(2, 30, 25)).toBe(2);
  });

  it('moves a page past the end to the last page (last row on the last page deleted)', () => {
    expect(clampPage(2, 25, 25)).toBe(1);
    expect(clampPage(5, 60, 25)).toBe(3);
  });

  it('falls back to page 1 when nothing matches', () => {
    expect(clampPage(3, 0, 25)).toBe(1);
  });

  it('never returns a page below 1', () => {
    expect(clampPage(0, 30, 25)).toBe(1);
    expect(clampPage(-2, 30, 25)).toBe(1);
  });

  it('leaves the page unclamped for a non-positive limit (server decides the page size)', () => {
    expect(clampPage(2, 30, 0)).toBe(2);
    expect(clampPage(2, 30, -1)).toBe(2);
    expect(clampPage(0, 30, -1)).toBe(1);
  });

  describe('use in getItems (super-table.vue)', () => {
    const src = readFileSync(resolve(root, 'src', 'super-table.vue'), 'utf-8');
    const getItems = src.match(/async function getItems\(\)[\s\S]*?\n}\n/)?.[0] ?? '';

    it('clamps with the freshly fetched count', () => {
      expect(getItems).toMatch(/clampPage\(page\.value,\s*count,\s*limit\.value\)/);
    });

    it('only clamps while the requested view is still current', () => {
      expect(getItems).toMatch(/viewUnchanged/);
      expect(getItems).toMatch(/typeof count === 'number' && viewUnchanged/);
    });

    it('never schedules a reload itself (a page change the host never applies must not loop)', () => {
      expect(getItems).not.toMatch(/scheduleGetItems\(/);
    });

    it('reloads on an applied page change while a manual sort suppresses the fingerprint watcher', () => {
      expect(src).toMatch(/watch\(page, \(\) => \{\s*\n\s*if \(isManualSorting\) scheduleGetItems\(\);/);
    });
  });
});
