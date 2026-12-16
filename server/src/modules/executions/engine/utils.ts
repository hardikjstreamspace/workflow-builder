import type { ExecutionItem } from '@workflow-builder/shared';

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read `a.b[0].c` style paths. */
export function getPath(source: unknown, path: string): unknown {
  if (!path) return source;
  const parts = path
    .replace(/\[(\w+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let cur: unknown = source;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(p)) cur = cur[Number(p)];
    else if (typeof cur === 'object') cur = (cur as Obj)[p];
    else return undefined;
  }
  return cur;
}

export function setPath(target: Obj, path: string, value: unknown): void {
  const parts = path.split('.').filter(Boolean);
  let cur: Obj = target;
  parts.forEach((p, i) => {
    if (i === parts.length - 1) cur[p] = value;
    else {
      if (!isObj(cur[p])) cur[p] = {};
      cur = cur[p] as Obj;
    }
  });
}

export const toItems = (value: unknown): ExecutionItem[] => {
  if (value === undefined || value === null) return [];
  const arr = Array.isArray(value) ? value : [value];
  return arr.map((v) => {
    if (isObj(v) && isObj(v.json)) return v as unknown as ExecutionItem;
    return { json: isObj(v) ? v : { value: v } };
  });
};

export const item = (json: Obj, pairedIndex?: number): ExecutionItem =>
  pairedIndex === undefined ? { json } : { json, pairedItem: { item: pairedIndex } };

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
};

export const asString = (v: unknown): string => {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

/** Comparison used by Condition / Multi Condition / Break / Continue. */
export function compare(operator: string, left: unknown, right: unknown): boolean {
  const ln = toNumber(left);
  const rn = toNumber(right);
  switch (operator) {
    case 'EQUAL_TO':
      if (ln !== null && rn !== null) return ln === rn;
      return asString(left).trim().toLowerCase() === asString(right).trim().toLowerCase();
    case 'NOT_EQUAL':
      return !compare('EQUAL_TO', left, right);
    case 'GREATER_THAN':
      return ln !== null && rn !== null ? ln > rn : asString(left) > asString(right);
    case 'LESS_THAN':
      return ln !== null && rn !== null ? ln < rn : asString(left) < asString(right);
    case 'GREATER_THAN_OR_EQUAL_TO':
      return compare('GREATER_THAN', left, right) || compare('EQUAL_TO', left, right);
    case 'LESS_THAN_OR_EQUAL_TO':
      return compare('LESS_THAN', left, right) || compare('EQUAL_TO', left, right);
    case 'INCLUDES':
      if (Array.isArray(left)) return left.some((x) => compare('EQUAL_TO', x, right));
      return asString(left).toLowerCase().includes(asString(right).toLowerCase());
    case 'EXISTS':
      return !(left === undefined || left === null || left === '' || (Array.isArray(left) && left.length === 0));
    default:
      throw new Error(`Unknown comparison operator "${operator}"`);
  }
}

/** Parse a JSON field that may be a string or already an object. */
export function parseJsonField(value: unknown, fieldLabel: string): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch (e) {
    throw new Error(`${fieldLabel} is not valid JSON: ${(e as Error).message}`);
  }
}

/** Key-value fields are stored as objects; legacy configs may hold JSON strings or row arrays. */
export function kvToObject(value: unknown): Record<string, string> {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      return kvToObject(JSON.parse(value));
    } catch {
      return {};
    }
  }
  if (Array.isArray(value)) {
    const out: Record<string, string> = {};
    for (const row of value) if (isObj(row) && row.key) out[String(row.key)] = asString(row.value);
    return out;
  }
  if (isObj(value)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value)) if (k) out[k] = asString(v);
    return out;
  }
  return {};
}

/** Keep stored run data bounded. */
export function clip<T>(items: T[], max = 500): T[] {
  return items.length > max ? items.slice(0, max) : items;
}
