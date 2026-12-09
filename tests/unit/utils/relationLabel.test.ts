import { describe, it, expect } from 'vitest';
import { resolveRelationalCell } from '@/utils/relationLabel';

const text = (t: string) => ({ kind: 'text', text: t });

describe('resolveRelationalCell label-user', () => {
  const run = (related: unknown, fk: unknown, targetPk: string | null = 'id') =>
    resolveRelationalCell({ mode: 'label-user', related, fk, targetPk });

  it('uses the full name', () => {
    expect(run({ id: 'u', first_name: 'Ada', last_name: 'Lovelace', email: 'a@x' }, 'u')).toEqual(
      text('Ada Lovelace')
    );
  });
  it('uses first or last name alone', () => {
    expect(run({ first_name: 'Ada', last_name: null }, 'u')).toEqual(text('Ada'));
    expect(run({ first_name: '', last_name: 'Lovelace' }, 'u')).toEqual(text('Lovelace'));
  });
  it('falls back from whitespace names to email, PK, FK', () => {
    expect(run({ first_name: ' ', last_name: '  ', email: ' a@x ' }, 'u')).toEqual(text('a@x'));
    expect(run({ first_name: ' ', id: 'pk1' }, 'u')).toEqual(text('pk1'));
    expect(run({ first_name: ' ' }, 'u')).toEqual(text('u'));
    expect(run({}, 'u', null)).toEqual(text('u'));
  });
  it('collapses inner whitespace', () => {
    expect(run({ first_name: 'Ada  ', last_name: ' Love  lace' }, 'u')).toEqual(
      text('Ada Love lace')
    );
  });
  it('shows the placeholder for an empty FK', () => {
    expect(run(null, null)).toEqual(text('—'));
    expect(run(undefined, '')).toEqual(text('—'));
    expect(run({}, undefined, null)).toEqual(text('—'));
  });
  it('treats a scalar related value as the key', () => {
    expect(run('uuid-1', 'uuid-1')).toEqual(text('uuid-1'));
    expect(run(0, 0)).toEqual(text('0'));
  });
  it('shows the FK when related is missing', () => {
    expect(run(null, 'u')).toEqual(text('u'));
    expect(run(null, 0)).toEqual(text('0'));
  });
});

describe('resolveRelationalCell label-heuristic', () => {
  const run = (related: unknown, fk: unknown, template?: string, targetPk: string | null = 'id') =>
    resolveRelationalCell({ mode: 'label-heuristic', related, fk, targetPk, template });

  it('renders the template when a token resolves', () => {
    expect(run({ id: 5, name: ' Foo ' }, 5, '{{name}}')).toEqual(text('Foo'));
  });
  it('falls back to the PK when all tokens are unresolved', () => {
    const r = run({ id: 5 }, 5, '{{name}}');
    expect(r).toEqual(text('5'));
    expect(run({ id: 5, name: '  ' }, 5, '{{name}}')).toEqual(text('5'));
  });
  it('falls back to the custom PK, then the FK', () => {
    expect(run({ slug: 'abc' }, 9, '{{name}}', 'slug')).toEqual(text('abc'));
    expect(run({}, 9, '{{name}}', null)).toEqual(text('9'));
    expect(run({}, 0, '{{name}}')).toEqual(text('0'));
  });
  it('handles scalar related before templating', () => {
    expect(run('5', 5, '{{name}}')).toEqual(text('5'));
    expect(run(0, 0, '{{name}}')).toEqual(text('0'));
  });
  it('shows the placeholder without any key', () => {
    expect(run(null, null, '{{name}}')).toEqual(text('—'));
    expect(run({}, '', '{{name}}')).toEqual(text('—'));
  });
  it('never leaks an unresolved token or [object Object]', () => {
    const r = run({ o: { a: 1 } }, null, '{{o}} {{missing}}');
    expect(r).toEqual(text('—'));
  });
  it('shows a resolved value containing braces verbatim', () => {
    expect(run({ id: 5, title: 'Willkommen, {{name}}' }, 5, '{{title}}')).toEqual(
      text('Willkommen, {{name}}')
    );
  });
  it('shows a partially filled primitive list', () => {
    expect(run({ id: 5, title: ['Rot', ''] }, 5, '{{title}}')).toEqual(text('Rot,'));
  });
  it('without a template uses the key', () => {
    expect(run({ id: 3 }, 3)).toEqual(text('3'));
  });
});

describe('resolveRelationalCell display-user', () => {
  const run = (related: unknown, fk: unknown, targetPk: string | null = 'id') =>
    resolveRelationalCell({ mode: 'display-user', related, fk, targetPk });

  it('returns a copy with the PK filled from the FK', () => {
    const related = { avatar: { id: 'f' } };
    const r = run(related, 'u');
    expect(r).toEqual({ kind: 'object', value: { avatar: { id: 'f' }, id: 'u' } });
    expect(related).toEqual({ avatar: { id: 'f' } });
    if (r.kind === 'object') expect(r.value).not.toBe(related);
  });
  it('keeps an existing PK', () => {
    expect(run({ id: 'x', email: 'a@x' }, 'u')).toEqual({
      kind: 'object',
      value: { id: 'x', email: 'a@x' },
    });
  });
  it('fills id from the FK when the target PK is unknown', () => {
    expect(run({ email: 'a@x' }, 'u', null)).toEqual({
      kind: 'object',
      value: { email: 'a@x', id: 'u' },
    });
  });
  it('requires an avatar id for an avatar-only user', () => {
    expect(run({ avatar: { modified_on: '2026-01-01' } }, 'u')).toEqual(text('u'));
    expect(run({ avatar: 'file-1' }, 'u')).toEqual({
      kind: 'object',
      value: { avatar: { id: 'file-1' }, id: 'u' },
    });
    expect(run({ avatar: 7 }, 'u')).toEqual({
      kind: 'object',
      value: { avatar: { id: 7 }, id: 'u' },
    });
  });
  it('does not mutate the input when normalising a scalar avatar', () => {
    const related = { avatar: 'file-1' };
    run(related, 'u');
    expect(related).toEqual({ avatar: 'file-1' });
  });
  it('falls back to the FK text without a display field', () => {
    expect(run({ id: 'u' }, 'u')).toEqual(text('u'));
    expect(run({ first_name: ' ' }, 'u')).toEqual(text('u'));
    expect(run(null, 'u')).toEqual(text('u'));
    expect(run({}, null)).toEqual(text('—'));
  });
});

describe('resolveRelationalCell scalar and fk-only', () => {
  it('display-scalar keeps the type', () => {
    const base = { mode: 'display-scalar' as const, related: { id: 1 }, targetPk: 'id' };
    expect(resolveRelationalCell({ ...base, fk: 7 })).toEqual({ kind: 'scalar', value: 7 });
    expect(resolveRelationalCell({ ...base, fk: 0 })).toEqual({ kind: 'scalar', value: 0 });
    expect(resolveRelationalCell({ ...base, fk: 'u' })).toEqual({ kind: 'scalar', value: 'u' });
    expect(resolveRelationalCell({ ...base, fk: null })).toEqual(text('—'));
  });
  it('fk-only returns the FK text', () => {
    const base = { mode: 'fk-only' as const, related: null, targetPk: null };
    expect(resolveRelationalCell({ ...base, fk: 4 })).toEqual(text('4'));
    expect(resolveRelationalCell({ ...base, fk: 0 })).toEqual(text('0'));
    expect(resolveRelationalCell({ ...base, fk: undefined })).toEqual(text('—'));
  });
  it('never yields [object Object]', () => {
    const r = resolveRelationalCell({
      mode: 'fk-only',
      related: null,
      fk: { a: 1 },
      targetPk: null,
    });
    expect(r).toEqual(text('—'));
  });
});
