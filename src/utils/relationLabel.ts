/**
 * Issue #63: pure label resolution for many-to-one cells. Turns the related
 * row (when loaded) and the raw foreign key into something a cell can show,
 * never `[object Object]` and never a literal `{{token}}`.
 */
import { get } from '@directus/utils';
import { parseTemplateTokens } from './displayHeuristics';
import { renderTokenTemplate } from './renderTokenTemplate';
import { EMPTY_CELL } from './relationPrimitives';

export type RelationalMode =
  'label-user' | 'label-heuristic' | 'display-user' | 'display-scalar' | 'fk-only';

export type RelationalCellValue =
  | { kind: 'text'; text: string }
  | { kind: 'object'; value: Record<string, unknown> }
  | { kind: 'scalar'; value: string | number };

export interface RelationalCellInput {
  mode: RelationalMode;
  related: unknown;
  fk: unknown;
  targetPk: string | null;
  template?: string;
}

const OBJECT_STRING = '[object Object]';
const USER_DEFAULT_PK = 'id';
const AVATAR_FIELD = 'avatar';
const NAME_FIELDS = ['first_name', 'last_name'] as const;

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScalar(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

/** A primitive that is not null, undefined or blank. */
function isFilled(value: unknown): value is string | number | boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return typeof value === 'number' || typeof value === 'boolean';
}

function keyText(value: unknown): string | null {
  return isScalar(value) && isFilled(value) ? String(value) : null;
}

function text(value: string): RelationalCellValue {
  return { kind: 'text', text: value };
}

/** Key text fallback chain: related PK, then FK, then the placeholder. */
function keyFallback(related: unknown, fk: unknown, targetPk: string | null): RelationalCellValue {
  const pk = targetPk && isPlainObject(related) ? keyText(related[targetPk]) : null;
  return text(pk ?? keyText(fk) ?? EMPTY_CELL);
}

function safeText(value: string): RelationalCellValue {
  // Resolved field values are data and may contain braces; only guard the object string.
  return value === OBJECT_STRING ? text(EMPTY_CELL) : text(value);
}

function userLabel(input: RelationalCellInput): RelationalCellValue {
  const { related, fk, targetPk } = input;
  if (isScalar(related)) return safeText(keyText(related) ?? keyText(fk) ?? EMPTY_CELL);
  if (isPlainObject(related)) {
    const name = NAME_FIELDS.map((f) => (typeof related[f] === 'string' ? related[f] : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (name) return text(name);
    const email = typeof related.email === 'string' ? related.email.trim() : '';
    if (email) return text(email);
  }
  return keyFallback(related, fk, targetPk);
}

function heuristicLabel(input: RelationalCellInput): RelationalCellValue {
  const { related, fk, targetPk, template } = input;
  if (isScalar(related)) return safeText(keyText(related) ?? keyText(fk) ?? EMPTY_CELL);
  if (isPlainObject(related) && template) {
    const resolvable = parseTemplateTokens(template).some((token) => {
      const resolved = get(related, token);
      if (Array.isArray(resolved)) {
        // One non-blank primitive element makes a primitive list displayable.
        return resolved.some((r) => r !== null && typeof r !== 'object' && isFilled(r));
      }
      return isFilled(resolved);
    });
    if (resolvable) {
      const rendered = renderTokenTemplate(related, template).trim();
      if (rendered) return safeText(rendered);
    }
  }
  return keyFallback(related, fk, targetPk);
}

function hasReadableUserField(related: PlainObject): boolean {
  if (NAME_FIELDS.some((f) => isFilled(related[f])) || isFilled(related.email)) return true;
  // A usable avatar needs its file id (a bare string/number id counts too).
  const avatar = related[AVATAR_FIELD];
  return isPlainObject(avatar) ? isFilled(avatar.id) : isScalar(avatar) && isFilled(avatar);
}

function userDisplay(input: RelationalCellInput): RelationalCellValue {
  const { related, fk, targetPk } = input;
  if (isPlainObject(related) && hasReadableUserField(related)) {
    const copy: PlainObject = { ...related };
    // The native user display reads `avatar.id`; lift a scalar file FK into that shape.
    const avatar = copy[AVATAR_FIELD];
    if (isScalar(avatar) && isFilled(avatar)) copy[AVATAR_FIELD] = { id: avatar };
    // directus_users always keys on `id`; the native popover binds to value.id.
    const pkField = targetPk ?? USER_DEFAULT_PK;
    if (!isFilled(copy[pkField]) && isFilled(fk)) copy[pkField] = fk;
    return { kind: 'object', value: copy };
  }
  return text(keyText(fk) ?? EMPTY_CELL);
}

/**
 * Identity of the value a cell hands to `render-display`: the related row's key
 * for an object (filled from the FK by the user display), the scalar itself for
 * a scalar, undefined for text. Used as a vnode key so another related row
 * remounts stateful core displays (the user popover caches the loaded user).
 */
export function relationalCellIdentity(
  cell: RelationalCellValue,
  targetPk: string | null
): string | number | undefined {
  if (cell.kind === 'scalar') return cell.value;
  if (cell.kind === 'object') {
    const id = cell.value[targetPk ?? USER_DEFAULT_PK];
    return isScalar(id) ? id : undefined;
  }
  return undefined;
}

/**
 * Resolve what a many-to-one cell shows for the given mode (see issue #63,
 * decisions 1-4). Input objects are never mutated.
 */
export function resolveRelationalCell(input: RelationalCellInput): RelationalCellValue {
  switch (input.mode) {
    case 'label-user':
      return userLabel(input);
    case 'label-heuristic':
      return heuristicLabel(input);
    case 'display-user':
      return userDisplay(input);
    case 'display-scalar':
      return isScalar(input.fk) && isFilled(input.fk)
        ? { kind: 'scalar', value: input.fk }
        : text(EMPTY_CELL);
    case 'fk-only':
    default:
      return text(keyText(input.fk) ?? EMPTY_CELL);
  }
}
