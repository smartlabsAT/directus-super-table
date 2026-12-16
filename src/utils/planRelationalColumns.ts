/**
 * Issue #63: column planner for top-level many-to-one columns.
 *
 * For every selected top-level column whose field owns a many-to-one relation
 * (or carries an M2O special whose relation the role cannot see) the planner
 * picks a render mode, requests only the related fields that mode needs (each
 * path gated hop by hop through read permissions and the schema) and adds a
 * scalar alias on the foreign key (`alias[slt_fk_<field>] = <field>`), so the key
 * survives a target row or field the role cannot read. Every other column keeps
 * the projection the caller supplies (today's `adjustFieldsForDisplays` output).
 *
 * Pure: stores, the hop describer and the permission check are injected.
 */
import type { ColumnDisplay } from '../composables/useColumnDisplays';
import {
  heuristicTemplateForTarget,
  parseTemplateTokens,
  type FieldsStoreLike as HeuristicFieldsStore,
} from './displayHeuristics';
import type { RelationalMode } from './relationLabel';
import {
  FK_ALIAS_PREFIX,
  SCALAR_DISPLAYS,
  USER_LABEL_FIELDS,
  hasManyToOneSpecial,
  ownedManyToOneTarget,
  primaryKeyOf,
  userDisplayPaths,
  type PrimitiveFieldsStore,
} from './relationPrimitives';
import { splitPathSegments, type DescribeHop, type HopKind } from './resolveRelationalPath';

/** Field-level read check, e.g. `usePermissions().canRead`. */
export type CanReadField = (collection: string, field: string) => boolean;

/** Fields store shape the planner and the helpers it reuses need. */
export type PlannerFieldsStore = PrimitiveFieldsStore & HeuristicFieldsStore;

/** Relations store shape: owned relations plus the `one_field` of inverse ones. */
export interface PlannerRelationsStore {
  getRelationsForField: (
    collection: string,
    field: string
  ) =>
    | Array<{
        collection?: string;
        field?: string;
        related_collection?: string | null;
        meta?: { one_field?: string | null } | null;
      }>
    | null
    | undefined;
}

/**
 * Outcome of the path gate: `readable` (every hop confirmed, every segment
 * readable and existing), `unreadable` (a segment is unreadable or missing, or a
 * to-one relation is missing from the role's store) or `unverifiable` (the walk
 * reached a hop it cannot inspect — files junction, M2A, or a to-many hop whose
 * relation the role's store hides — after a readable prefix).
 */
export type PathAccess = 'readable' | 'unreadable' | 'unverifiable';

/** Store, schema and permission lookups the path gate needs. */
export interface PathGate {
  canRead: CanReadField;
  describeHop: DescribeHop;
  fieldsStore: PlannerFieldsStore;
  relationsStore: PlannerRelationsStore;
}

/** How a planned column is fetched and rendered (consumed by the cell). */
export interface RelationalColumnPlan {
  mode: RelationalMode;
  /** Related collection; null for `fk-only` (relation not visible to the role). */
  targetCollection: string | null;
  /** Primary key field of the related collection; null when unknown. */
  targetPk: string | null;
  /** Alias key that carries the raw foreign key; null when the FK field is unreadable. */
  fkAlias: string | null;
  /** Canonical item path of the related value (the column key itself). */
  valuePath: string;
  /** The field's `meta.display_options` (empty object when none). */
  displayOptions: Record<string, unknown>;
  /** The #48 heuristic template for `label-heuristic`; null for every other mode. */
  template: string | null;
}

export interface PlanRelationalColumnsInput {
  collection: string;
  /** Selected column keys (language suffix already stripped). */
  columns: readonly string[];
  /** Per-column display overrides (`layoutOptions.columnDisplays`). */
  overrides: Readonly<Record<string, ColumnDisplay | undefined>>;
  fieldsStore: PlannerFieldsStore;
  relationsStore: PlannerRelationsStore;
  describeHop: DescribeHop;
  canRead: CanReadField;
  /**
   * Today's request projection of an unplanned column (and of a sibling
   * `X.<sub>` column before gating). Defaults to the column key itself.
   */
  baseFields?: (column: string) => string[];
}

export interface RelationalColumnsPlan {
  /** Request fields for all columns, de-duplicated, in column order. */
  fields: string[];
  /** Request fields per column key. */
  fieldsByColumn: Record<string, string[]>;
  /** FK aliases: alias key → top-level field (values never contain a period). */
  alias: Record<string, string>;
  /** Plans keyed by planned column key. */
  plans: Record<string, RelationalColumnPlan>;
}

interface PlannerFieldLike {
  meta?: {
    display?: string | null;
    display_options?: Record<string, unknown> | null;
    special?: string[] | null;
  } | null;
}

interface PlannedColumn {
  plan: RelationalColumnPlan;
  fields: string[];
}

/** A planned column before its FK alias name is allocated. */
interface ColumnDecision {
  plan: Omit<RelationalColumnPlan, 'fkAlias'>;
  fkReadable: boolean;
  fields: string[];
}

const USERS_COLLECTION = 'directus_users';
/** Core display that renders a related user (avatar, name, popover). */
export const USER_DISPLAY = 'user';
const PATH_SEPARATOR = '.';
/** Separator before the numeric suffix of a de-duplicated alias key. */
const ALIAS_SUFFIX_SEPARATOR = '_';
/** Upper bound for alias de-duplication (guards against a degenerate store). */
const MAX_ALIAS_CANDIDATES = 100;
/** Hops whose relation is owned by the current collection (FK on this side). */
const TO_ONE_HOPS: ReadonlySet<HopKind> = new Set<HopKind>(['m2o', 'file']);
/** Hops whose relation points back here through `one_field` (rows on the other side). */
const TO_MANY_HOPS: ReadonlySet<HopKind> = new Set<HopKind>(['o2m', 'm2m', 'translations']);

/**
 * Next collection of a verifiable hop when the role-filtered relations store
 * confirms its relation, else null. M2M continues into the junction, whose next
 * segment (the junction FK) is an m2o hop of its own.
 */
function confirmedHopTarget(
  collection: string,
  field: string,
  kind: HopKind,
  relationsStore: PlannerRelationsStore
): string | null {
  const relations = relationsStore.getRelationsForField(collection, field) ?? [];
  if (TO_ONE_HOPS.has(kind)) {
    const owned = relations.find(
      (r) => r?.collection === collection && r?.field === field && r?.related_collection
    );
    return owned?.related_collection ?? null;
  }
  const inverse = relations.find(
    (r) => r?.related_collection === collection && r?.meta?.one_field === field
  );
  return inverse?.collection ?? null;
}

function walkPath(segments: string[], collection: string, gate: PathGate): PathAccess {
  let current = collection;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    if (!gate.fieldsStore.getField(current, segment) || !gate.canRead(current, segment)) {
      return 'unreadable';
    }
    if (i === segments.length - 1) return 'readable';

    const { kind } = gate.describeHop(current, segment);
    if (!TO_ONE_HOPS.has(kind) && !TO_MANY_HOPS.has(kind)) {
      // A scalar is no relation at all; files junctions and M2A cannot be inspected.
      return kind === 'scalar' ? 'unreadable' : 'unverifiable';
    }
    const next = confirmedHopTarget(current, segment, kind, gate.relationsStore);
    if (!next) {
      // Directus hides a to-many relation from a role that cannot read its back-FK,
      // yet may still serve the path: not verifiable, so kept as today. A to-one
      // hop without its relation stays unreadable (planner paths are verified).
      return TO_MANY_HOPS.has(kind) ? 'unverifiable' : 'unreadable';
    }
    current = next;
  }
  return 'unreadable';
}

/**
 * Classifies `path` (relative to `collection`). Every segment up to the leaf must
 * exist in the schema and be readable; m2o and file hops must be confirmed by the
 * role-filtered relations store. Translations, O2M and M2M hops are walked when
 * the store confirms them; one it hides, or a hop that cannot be inspected (files
 * junction, M2A), ends the walk as `unverifiable`.
 */
export function classifyPath(collection: string, path: string, gate: PathGate): PathAccess {
  const segments = splitPathSegments(path);
  if (segments.length === 0) return 'unreadable';
  try {
    return walkPath(segments, collection, gate);
  } catch {
    // Stores can throw while they are still hydrating; nothing was verified.
    return 'unverifiable';
  }
}

/** Whether `path` is verified readable (see `classifyPath`). */
export function isPathReadable(collection: string, path: string, gate: PathGate): boolean {
  return classifyPath(collection, path, gate) === 'readable';
}

/**
 * Appends alias keys to an already permission-sanitized field list. Directus
 * requires every alias key in `fields`; the sanitizer would drop them as
 * unknown fields, so they are added after it.
 */
export function appendAliasKeys(
  fields: readonly string[],
  alias: Readonly<Record<string, string>>
): string[] {
  const result = [...fields];
  for (const key of Object.keys(alias)) {
    if (!result.includes(key)) result.push(key);
  }
  return result;
}

function modeForDisplay(display: string | null | undefined, target: string): RelationalMode | null {
  if (!display) return target === USERS_COLLECTION ? 'label-user' : 'label-heuristic';
  if (display === USER_DISPLAY) return 'display-user';
  if ((SCALAR_DISPLAYS as readonly string[]).includes(display)) return 'display-scalar';
  // Any other explicit display (related-values, custom displays) keeps today's path.
  return null;
}

/** Target-relative paths a mode renders from (before permission gating). */
function targetProjection(
  mode: RelationalMode,
  targetPk: string | null,
  template: string | null,
  fieldsStore: PlannerFieldsStore
): string[] {
  const pk = targetPk ? [targetPk] : [];
  switch (mode) {
    case 'label-user':
      return [...pk, ...USER_LABEL_FIELDS];
    case 'label-heuristic':
      return [...(template ? parseTemplateTokens(template) : []), ...pk];
    case 'display-user':
      return userDisplayPaths(fieldsStore, targetPk);
    default:
      return [];
  }
}

function planColumn(column: string, input: PlanRelationalColumnsInput): ColumnDecision | null {
  const { collection, overrides, fieldsStore, relationsStore, canRead } = input;

  const field = fieldsStore.getField(collection, column) as PlannerFieldLike | null | undefined;
  if (!field) return null;

  // Column override templates keep today's rendering, also when the relation
  // is hidden from the role.
  if (overrides[column]?.template) return null;

  const target = ownedManyToOneTarget(collection, column, relationsStore, fieldsStore);
  const common = {
    valuePath: column,
    displayOptions: field.meta?.display_options ?? {},
  };
  const fkReadable = canRead(collection, column);

  if (!target) {
    // An M2O special whose relation is not in the role-filtered store: the key is
    // all the role can get, so render it as text.
    if (!hasManyToOneSpecial(field)) return null;
    return {
      plan: { ...common, mode: 'fk-only', targetCollection: null, targetPk: null, template: null },
      fkReadable,
      fields: [column],
    };
  }

  const mode = modeForDisplay(field.meta?.display, target);
  if (!mode) return null;

  const targetPk = primaryKeyOf(target, fieldsStore);
  const template =
    mode === 'label-heuristic' ? heuristicTemplateForTarget(target, fieldsStore) : null;
  const plan: ColumnDecision['plan'] = {
    ...common,
    mode,
    targetCollection: target,
    targetPk,
    template,
  };

  // The scalar display renders the FK itself; the bare field is its request.
  if (mode === 'display-scalar') return { plan, fkReadable, fields: [column] };

  // Only verified paths: every hop confirmed, every segment readable and existing
  // (a `'*'` grant does not prove a field exists, e.g. `user` display on a non-user target).
  const fields = targetProjection(mode, targetPk, template, fieldsStore)
    .map((relative) => `${column}${PATH_SEPARATOR}${relative}`)
    .filter((path) => isPathReadable(collection, path, input));
  return { plan, fkReadable, fields: [...new Set(fields)] };
}

/**
 * Alias key for the FK of `column`: `slt_fk_<column>`, or the first
 * `slt_fk_<column>_<n>` (n = 2, 3, …) that is neither a real field of the
 * collection nor already taken by another column. Deterministic in column order.
 */
function allocateAlias(
  collection: string,
  column: string,
  fieldsStore: PlannerFieldsStore,
  taken: Set<string>
): string | null {
  const base = `${FK_ALIAS_PREFIX}${column}`;
  for (let n = 1; n <= MAX_ALIAS_CANDIDATES; n++) {
    const candidate = n === 1 ? base : `${base}${ALIAS_SUFFIX_SEPARATOR}${n}`;
    if (taken.has(candidate) || fieldsStore.getField(collection, candidate)) continue;
    taken.add(candidate);
    return candidate;
  }
  return null;
}

/**
 * A top-level column with an override template on an M2O-special field whose
 * relation is hidden from the role. It stays unplanned (the override keeps
 * rendering on the scalar FK, e.g. "Kontakt: 7"), but only the FK is requested:
 * the legacy override expander would emit unvalidated target paths (e.g.
 * `owner.value`) that 403 the whole list.
 */
function isOverrideOnHiddenRelation(column: string, input: PlanRelationalColumnsInput): boolean {
  const { collection, overrides, fieldsStore, relationsStore } = input;
  if (column.includes(PATH_SEPARATOR) || !overrides[column]?.template) return false;
  try {
    const field = fieldsStore.getField(collection, column) as PlannerFieldLike | null | undefined;
    return (
      hasManyToOneSpecial(field) &&
      ownedManyToOneTarget(collection, column, relationsStore, fieldsStore) === null
    );
  } catch {
    // Stores can throw while they are still hydrating; keep today's projection.
    return false;
  }
}

function safePlanColumn(
  column: string,
  input: PlanRelationalColumnsInput,
  takenAliases: Set<string>
): PlannedColumn | null {
  try {
    const decision = planColumn(column, input);
    if (!decision) return null;
    const fkAlias = decision.fkReadable
      ? allocateAlias(input.collection, column, input.fieldsStore, takenAliases)
      : null;
    return { plan: { ...decision.plan, fkAlias }, fields: decision.fields };
  } catch {
    // Stores can throw while they are still hydrating; keep today's projection.
    return null;
  }
}

/**
 * Plans the selected columns: which top-level many-to-one columns render from a
 * relational plan, the request fields for every column, and the FK aliases.
 * Unplanned columns keep `baseFields(column)` unchanged, except an override on
 * an M2O whose relation is hidden (bare FK only, see `isOverrideOnHiddenRelation`)
 * and the selected siblings `X.<sub>` of such a root (not requested at all);
 * a selected sibling `X.<sub>` under a planned root `X` keeps it too, minus the
 * paths the gate classifies as `unreadable` (unverifiable paths stay, as today).
 */
export function planRelationalColumns(input: PlanRelationalColumnsInput): RelationalColumnsPlan {
  const { collection } = input;
  const baseFields = input.baseFields ?? ((column: string) => [column]);
  const columns = [...new Set(input.columns)];

  const planned = new Map<string, PlannedColumn>();
  const takenAliases = new Set<string>();
  for (const column of columns) {
    if (column.includes(PATH_SEPARATOR)) continue;
    const result = safePlanColumn(column, input, takenAliases);
    if (result) planned.set(column, result);
  }

  const fieldsByColumn = new Map<string, string[]>();
  for (const column of columns) {
    const own = planned.get(column);
    if (own) {
      fieldsByColumn.set(column, own.fields);
      continue;
    }
    if (isOverrideOnHiddenRelation(column, input)) {
      fieldsByColumn.set(column, [column]);
      continue;
    }
    const root = column.split(PATH_SEPARATOR)[0]!;
    if (root !== column && columns.includes(root) && isOverrideOnHiddenRelation(root, input)) {
      // A sibling `X.<sub>` of such a root crosses the hidden relation: requesting
      // it would 403 the whole list, so it is not requested (its cell stays empty).
      fieldsByColumn.set(column, []);
      continue;
    }
    const projection = baseFields(column);
    fieldsByColumn.set(
      column,
      root !== column && planned.has(root)
        ? projection.filter((path) => classifyPath(collection, path, input) !== 'unreadable')
        : projection
    );
  }

  const alias: Record<string, string> = {};
  for (const [column, { plan }] of planned) {
    if (plan.fkAlias) alias[plan.fkAlias] = column;
  }

  return {
    fields: [...new Set(columns.flatMap((column) => fieldsByColumn.get(column) ?? []))],
    fieldsByColumn: Object.fromEntries(fieldsByColumn),
    alias,
    plans: Object.fromEntries([...planned].map(([column, { plan }]) => [column, plan])),
  };
}
