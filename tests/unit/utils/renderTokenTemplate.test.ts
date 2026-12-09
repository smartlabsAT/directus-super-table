import { describe, it, expect } from 'vitest';
import { renderTokenTemplate } from '@/utils/renderTokenTemplate';

describe('renderTokenTemplate', () => {
  it('without a template returns the stringified value or the placeholder', () => {
    expect(renderTokenTemplate(5, '')).toBe('5');
    expect(renderTokenTemplate(null, null)).toBe('—');
    expect(renderTokenTemplate(undefined, undefined)).toBe('—');
  });

  it('returns the placeholder for a falsy value with a template', () => {
    expect(renderTokenTemplate(null, '{{name}}')).toBe('—');
    expect(renderTokenTemplate(0, '{{name}}')).toBe('—');
    expect(renderTokenTemplate('', '{{name}}')).toBe('—');
  });

  it('replaces object tokens including dotted paths', () => {
    expect(
      renderTokenTemplate({ a: 'x', role: { name: 'Admin' } }, '{{ a }} / {{role.name}}')
    ).toBe('x / Admin');
  });

  it('prints primitive arrays via String()', () => {
    expect(renderTokenTemplate({ tags: ['Rot', 'Blau'] }, '{{tags}}')).toBe('Rot,Blau');
  });

  it('renders null, unresolved, object and object-array tokens as empty', () => {
    const value = { n: null, o: { a: 1 }, l: [{ a: 1 }] };
    expect(renderTokenTemplate(value, '[{{n}}|{{missing}}|{{o}}|{{l}}]')).toBe('[|||]');
  });

  it('replaces every token of a scalar value with the value', () => {
    expect(renderTokenTemplate('abc', '{{x}}-{{y}}')).toBe('abc-abc');
    expect(renderTokenTemplate(7, '#{{id}}')).toBe('#7');
  });

  it('inserts a scalar value literally (no String.replace `$` patterns)', () => {
    const rendered = renderTokenTemplate('a$&b', 'x {{v}} y');
    expect(rendered).toBe('x a$&b y');
    expect(rendered).not.toContain('{{');
    expect(renderTokenTemplate("$`|$'", '[{{v}}]')).toBe("[$`|$']");
  });
});
