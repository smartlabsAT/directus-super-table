import { get } from '@directus/utils';
import { EMPTY_CELL } from './relationPrimitives';

const TOKEN_RE = /\{\{\s*([^}]+?)\s*\}\}/g;
const ANY_TOKEN_RE = /\{\{.*?\}\}/g;

/**
 * Render a `{{ path }}` display template against a value. Object values
 * resolve every token (dotted paths included) with `get`; unresolved, null,
 * object or object-list tokens render empty while primitive lists print via
 * String() ("Rot,Blau"). Scalar values replace every token with the value.
 * Without a template the stringified value is returned; falsy values with a
 * template yield the empty-cell placeholder.
 */
export function renderTokenTemplate(value: unknown, template: string | null | undefined): string {
  if (!template) {
    return value != null ? String(value) : EMPTY_CELL;
  }

  if (!value) {
    return EMPTY_CELL;
  }

  if (typeof value === 'object') {
    return template.replace(TOKEN_RE, (_m, path: string) => {
      const resolved = get(value, path);
      if (resolved == null) return '';
      if (Array.isArray(resolved)) {
        return resolved.every((r) => r == null || typeof r !== 'object') ? String(resolved) : '';
      }
      return typeof resolved === 'object' ? '' : String(resolved);
    });
  }

  // A function replacer inserts the value literally (a string replacement would
  // interpret `$&`, `$'` and `` $` `` inside the value).
  const text = String(value);
  return template.replace(ANY_TOKEN_RE, () => text);
}
