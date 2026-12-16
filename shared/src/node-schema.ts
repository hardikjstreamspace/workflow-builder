// ============================================================
// Node schema: field/handle definitions + pure helpers
// (default config, conditional visibility, validation, outputs)
// Used by both the server (catalog API) and the client (editor).
// ============================================================

export type NodeCategory =
  | 'start'
  | 'engage-route'
  | 'send-message'
  | 'collect'
  | 'logic'
  | 'built-in-tools'
  | 'loop'
  | 'insights'
  | 'ai'
  | 'data-processing'
  | 'contact'
  | 'call'
  | 'listen'
  | 'transfer'
  | 'voice'
  | 'mulesoft'
  | 'guidewire'
  | 'snowflake'
  | 'legacy';

export type NodeChannel = 'message' | 'voice';

export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'multiselect'
  | 'switch'
  | 'json'
  | 'code'
  | 'cron'
  | 'keyvalue'
  | 'time'
  | 'date'
  | 'datetime'
  | 'tags'
  | 'list'
  | 'group'
  | 'notice';

export interface NodeFieldOption {
  label: string;
  value: string;
}

/**
 * Show a field only when another field matches.
 * `field` is resolved against the object the field lives in;
 * prefix it with "/" to resolve against the node config root.
 */
export interface FieldCondition {
  field: string;
  equals?: unknown;
  in?: unknown[];
  notIn?: unknown[];
  truthy?: boolean;
}

export interface NodeFieldDefinition {
  name: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  description?: string;
  required?: boolean;
  defaultValue?: unknown;
  options?: NodeFieldOption[];
  /** Text input flavour (url/email/password/tel). */
  inputType?: 'text' | 'url' | 'email' | 'password' | 'tel';
  /** Code editor language hint for `code` fields. */
  language?: string;
  rows?: number;
  /** All conditions must match for the field to be shown (and validated). */
  showWhen?: FieldCondition[];
  /** Sub-fields of a `group` (object) or of each item of a `list`. */
  fields?: NodeFieldDefinition[];
  /** Singular label for list items, e.g. "Button". */
  itemLabel?: string;
  minItems?: number;
  maxItems?: number;
  /** Render a `group` collapsed by default. */
  collapsed?: boolean;
  validation?: {
    min?: number;
    max?: number;
    pattern?: string;
    message?: string;
    format?: 'url' | 'json';
  };
}

/** A fixed, named output port. */
export interface NodeOutputHandle {
  id: string;
  label: string;
  variant?: 'default' | 'error';
}

/** One output port per item of a list field (buttons, cases, categories...). */
export interface NodeDynamicOutputs {
  list: string;
  labelKey: string;
  idKey?: string;
  /** Used when the item label is empty; `{n}` is replaced by the 1-based index. */
  fallbackLabel: string;
  /** Only items whose `key` equals `equals` get a port (e.g. reply buttons, not URL buttons). */
  filter?: { key: string; equals: unknown };
}

export type NodeOutputSpec = NodeOutputHandle | NodeDynamicOutputs;

export interface NodeTypeDefinition {
  type: string;
  label: string;
  description: string;
  icon: string;
  category: NodeCategory;
  color: string;
  inputs: number;
  outputs: number;
  fields: NodeFieldDefinition[];
  /** Channels the node is available for. */
  channels?: NodeChannel[];
  /** Named / dynamic output ports. When omitted, `outputs` unnamed ports are used. */
  outputHandles?: NodeOutputSpec[];
  /**
   * Error handling: whether the node supports the "fail branch" strategy
   * and retries, and its default strategy. `false` disables it.
   */
  errorHandling?: false | { defaultStrategy: 'none' | 'fail-branch' };
  /** Hidden from the palette (kept so existing workflows still render). */
  hidden?: boolean;
}

export interface NodeCategoryDefinition {
  id: NodeCategory;
  label: string;
  color: string;
}

export interface ResolvedOutputHandle {
  /** `null` is the default (unnamed) port. */
  id: string | null;
  label: string;
  variant: 'default' | 'error';
}

// ------------------------------------------------------------
// Error handling fields (shared by every node that supports it)
// ------------------------------------------------------------

export const FAIL_BRANCH_HANDLE_ID = 'fail-branch';

export const ERROR_HANDLING_FIELDS: NodeFieldDefinition[] = [
  {
    name: 'error_strategy',
    label: 'On Error',
    type: 'select',
    description: 'What happens when this node fails',
    options: [
      { label: 'Stop workflow', value: 'none' },
      { label: 'Continue via failure branch', value: 'fail-branch' },
    ],
  },
  {
    name: 'retry_config',
    label: 'Retry on Failure',
    type: 'group',
    fields: [
      { name: 'retry_enabled', label: 'Enable Retry', type: 'switch', defaultValue: false },
      {
        name: 'max_retries',
        label: 'Max Retries',
        type: 'number',
        defaultValue: 3,
        validation: { min: 1, max: 10 },
        showWhen: [{ field: 'retry_enabled', equals: true }],
      },
      {
        name: 'retry_interval',
        label: 'Retry Interval (ms)',
        type: 'number',
        defaultValue: 1000,
        validation: { min: 100, max: 5000 },
        showWhen: [{ field: 'retry_enabled', equals: true }],
      },
    ],
  },
];

export function supportsErrorHandling(def: NodeTypeDefinition): boolean {
  return def.errorHandling !== false && def.inputs > 0 && def.outputs > 0;
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

let idCounter = 0;
/** Short unique id for list items (used as stable output-handle ids). */
export function generateItemId(): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Default value for a single field (recursive for groups). */
export function getFieldDefault(field: NodeFieldDefinition): unknown {
  if (field.type === 'group') {
    const base = isObj(field.defaultValue) ? clone(field.defaultValue) : {};
    return { ...buildDefaultConfig(field.fields ?? []), ...base };
  }
  if (field.type === 'list') {
    const items = Array.isArray(field.defaultValue) ? clone(field.defaultValue) : [];
    return items.map((item) => (isObj(item) && !item.id ? { ...item, id: generateItemId() } : item));
  }
  if (field.type === 'notice') return undefined;
  if (field.defaultValue !== undefined) return clone(field.defaultValue);
  switch (field.type) {
    case 'switch':
      return false;
    case 'multiselect':
    case 'tags':
      return [];
    case 'keyvalue':
      return {};
    default:
      return undefined;
  }
}

/** Build a node's initial config object from its field schema. */
export function buildDefaultConfig(fields: NodeFieldDefinition[]): Obj {
  const out: Obj = {};
  for (const field of fields) {
    const value = getFieldDefault(field);
    if (value !== undefined) out[field.name] = value;
  }
  return out;
}

/** Default item for a list field. */
export function buildListItem(field: NodeFieldDefinition): Obj {
  return { id: generateItemId(), ...buildDefaultConfig(field.fields ?? []) };
}

function resolvePath(path: string, scope: Obj, root: Obj): unknown {
  const fromRoot = path.startsWith('/');
  const parts = (fromRoot ? path.slice(1) : path).split('.').filter(Boolean);
  let cur: unknown = fromRoot ? root : scope;
  for (const p of parts) {
    if (!isObj(cur)) return undefined;
    cur = cur[p];
  }
  return cur;
}

/** Whether a field is visible given its sibling values (`scope`) and the full config (`root`). */
export function isFieldVisible(field: NodeFieldDefinition, scope: Obj, root: Obj): boolean {
  if (!field.showWhen || field.showWhen.length === 0) return true;
  return field.showWhen.every((cond) => {
    const v = resolvePath(cond.field, scope, root);
    if ('equals' in cond) return v === cond.equals;
    if (cond.in) return cond.in.includes(v);
    if (cond.notIn) return !cond.notIn.includes(v);
    if (cond.truthy !== undefined) return Boolean(v) === cond.truthy;
    return true;
  });
}

const isEmpty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (typeof v === 'number' && Number.isNaN(v)) ||
  (Array.isArray(v) && v.length === 0) ||
  (isObj(v) && Object.keys(v).length === 0);

const isUrlLike = (v: string): boolean => {
  // Allow variable references such as {{#node.var#}} or {{var}}
  if (/\{\{.*\}\}/.test(v)) return true;
  try {
    const u = new URL(v);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

function validateFields(
  fields: NodeFieldDefinition[],
  scope: Obj,
  root: Obj,
  prefix: string,
  errors: string[],
): void {
  for (const field of fields) {
    if (field.type === 'notice') continue;
    if (!isFieldVisible(field, scope, root)) continue;
    const value = scope[field.name];
    const label = `${prefix}${field.label}`;

    // Groups are containers: always validate their children, even when untouched.
    if (field.type === 'group') {
      validateFields(field.fields ?? [], isObj(value) ? value : {}, root, `${label}: `, errors);
      continue;
    }

    if (field.required && isEmpty(value)) {
      errors.push(`${label} is required.`);
      continue;
    }
    if (isEmpty(value)) continue;

    const v = field.validation;
    if (field.type === 'number') {
      const n = typeof value === 'number' ? value : Number(value);
      if (Number.isNaN(n)) errors.push(`${label} must be a number.`);
      else {
        if (v?.min !== undefined && n < v.min) errors.push(v.message ?? `${label} must be at least ${v.min}.`);
        if (v?.max !== undefined && n > v.max) errors.push(v.message ?? `${label} cannot exceed ${v.max}.`);
      }
    }
    if (typeof value === 'string') {
      if (v?.pattern && !new RegExp(v.pattern).test(value)) {
        errors.push(v.message ?? `${label} has an invalid format.`);
      }
      if ((v?.format === 'url' || field.inputType === 'url') && !isUrlLike(value)) {
        errors.push(`Please enter a valid URL for ${label}.`);
      }
      if (v?.format === 'json' || field.type === 'json') {
        try {
          JSON.parse(value);
        } catch {
          // Allow templated JSON containing variable references
          if (!/\{\{.*\}\}/.test(value)) errors.push(`${label} must be valid JSON.`);
        }
      }
    }
    if (field.type === 'list' && Array.isArray(value)) {
      const item = field.itemLabel ?? 'Item';
      if (field.minItems !== undefined && value.length < field.minItems) {
        errors.push(`At least ${field.minItems} ${item.toLowerCase()}${field.minItems > 1 ? 's' : ''} required.`);
      }
      if (field.maxItems !== undefined && value.length > field.maxItems) {
        errors.push(`At most ${field.maxItems} ${item.toLowerCase()}s allowed.`);
      }
      value.forEach((entry, i) => {
        if (isObj(entry)) validateFields(field.fields ?? [], entry, root, `${prefix}${item} ${i + 1}: `, errors);
      });
    }
  }
  // list minItems also applies when the list is empty but not required
  for (const field of fields) {
    if (field.type !== 'list' || !field.minItems || field.required) continue;
    if (!isFieldVisible(field, scope, root)) continue;
    const value = scope[field.name];
    if (!Array.isArray(value) || value.length === 0) {
      const item = field.itemLabel ?? 'Item';
      errors.push(`At least ${field.minItems} ${item.toLowerCase()}${field.minItems > 1 ? 's' : ''} required.`);
    }
  }
}

/** Validate a node config against its definition. Returns human-readable errors. */
export function validateNodeConfig(def: NodeTypeDefinition, config: Obj | undefined): string[] {
  const errors: string[] = [];
  const root = config ?? {};
  validateFields(def.fields, root, root, '', errors);
  return errors;
}

/** Current error strategy of a node (config value or definition default). */
export function getErrorStrategy(def: NodeTypeDefinition, config: Obj | undefined): 'none' | 'fail-branch' {
  if (!supportsErrorHandling(def) || def.errorHandling === false) return 'none';
  const v = config?.error_strategy;
  if (v === 'none' || v === 'fail-branch') return v;
  return def.errorHandling?.defaultStrategy ?? 'none';
}

/** Resolve the output ports of a node for its current config. */
export function getOutputHandles(def: NodeTypeDefinition, config: Obj | undefined): ResolvedOutputHandle[] {
  if (def.outputs <= 0 && !def.outputHandles) return [];
  const cfg = config ?? {};
  const handles: ResolvedOutputHandle[] = [];

  if (def.outputHandles && def.outputHandles.length > 0) {
    for (const spec of def.outputHandles) {
      if ('list' in spec) {
        const items = resolvePath(spec.list, cfg, cfg);
        if (!Array.isArray(items)) continue;
        items.forEach((item, i) => {
          if (!isObj(item)) return;
          if (spec.filter && item[spec.filter.key] !== spec.filter.equals) return;
          const id = item[spec.idKey ?? 'id'];
          if (typeof id !== 'string' || !id) return;
          const raw = item[spec.labelKey];
          const label =
            typeof raw === 'string' && raw.trim() ? raw.trim() : spec.fallbackLabel.replace('{n}', String(i + 1));
          handles.push({ id: `${spec.list}:${id}`, label, variant: 'default' });
        });
      } else {
        handles.push({ id: spec.id, label: spec.label, variant: spec.variant ?? 'default' });
      }
    }
  } else {
    for (let i = 0; i < def.outputs; i++) {
      handles.push({ id: def.outputs > 1 ? `out-${i}` : null, label: '', variant: 'default' });
    }
  }

  if (getErrorStrategy(def, cfg) === 'fail-branch') {
    if (handles.length === 1 && handles[0] && handles[0].id === null) handles[0].label = 'Success';
    handles.push({ id: FAIL_BRANCH_HANDLE_ID, label: 'Failure', variant: 'error' });
  }
  return handles;
}
