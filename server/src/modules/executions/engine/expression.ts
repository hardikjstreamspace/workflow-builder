import * as vm from 'vm';
import type { ExecutionItem } from '@workflow-builder/shared';
import { asString, getPath, isObj, type Obj } from './utils';

/**
 * Everything an expression can read. Built by the runner for each node run.
 *
 * Two syntaxes are supported:
 *  - Reference syntax used by the node catalogue: `{{#node.path#}}`, where the
 *    first segment is `sys`, `vars` / `conversation`, `json`, a loop label,
 *    a node id or a node label (spaces or underscores both match).
 *  - n8n-style JavaScript expressions: `{{ $json.email }}`, `{{ $('HTTP Request').item.json.id }}`,
 *    `{{ $node["Start"].json.query }}`, `{{ $vars.count + 1 }}`, `{{ $now }}`.
 */
export interface ExpressionScope {
  items: ExecutionItem[];
  itemIndex: number;
  vars: Obj;
  sys: Obj;
  loops: Record<string, Obj>;
  /** Output items of a node by id or label (latest run, all ports merged). */
  nodeItems: (ref: string) => ExecutionItem[] | undefined;
  executionId: string;
  mode: string;
}

const REF_RE = /\{\{#\s*([^#]+?)\s*#\}\}/g;
const JS_RE = /\{\{(?!#)([\s\S]+?)\}\}/g;

function resolveReference(path: string, scope: ExpressionScope): unknown {
  const [head, ...rest] = path.split('.');
  const tail = rest.join('.');
  const json = scope.items[scope.itemIndex]?.json ?? scope.items[0]?.json ?? {};
  if (head === 'sys') return getPath(scope.sys, tail);
  if (head === 'vars' || head === 'conversation' || head === 'env') return getPath(scope.vars, tail);
  if (head === 'json' || head === '$json' || head === 'input') return getPath(json, tail);
  if (head === 'loop' || (head && scope.loops[head])) {
    const loop = head === 'loop' ? Object.values(scope.loops).pop() : scope.loops[head];
    return getPath(loop, tail);
  }
  const nodeOut = head ? scope.nodeItems(head) : undefined;
  if (nodeOut) {
    const it = nodeOut[scope.itemIndex] ?? nodeOut[0];
    if (!tail) return it?.json;
    // `{{#node.output#}}` is a common alias for "the whole output".
    if (tail === 'output' && it && getPath(it.json, 'output') === undefined) return it.json;
    return getPath(it?.json, tail);
  }
  if (head && head in scope.vars) return getPath(scope.vars[head], tail);
  return getPath(json, path);
}

export function buildSandbox(scope: ExpressionScope): Obj {
  const json = scope.items[scope.itemIndex]?.json ?? scope.items[0]?.json ?? {};
  const nodeProxy = (ref: string) => {
    const items = scope.nodeItems(ref);
    if (!items) throw new Error(`Referenced node "${ref}" has not run yet`);
    const it = items[scope.itemIndex] ?? items[0];
    return {
      item: it,
      json: it?.json,
      all: () => items,
      first: () => items[0],
      last: () => items[items.length - 1],
      isExecuted: true,
    };
  };
  const now = new Date();
  return {
    $json: json,
    $binary: scope.items[scope.itemIndex]?.binary ?? {},
    $input: {
      item: scope.items[scope.itemIndex],
      all: () => scope.items,
      first: () => scope.items[0],
      last: () => scope.items[scope.items.length - 1],
    },
    $: nodeProxy,
    $node: new Proxy({}, { get: (_t, key) => nodeProxy(String(key)) }),
    $vars: scope.vars,
    $sys: scope.sys,
    $loop: Object.values(scope.loops).pop(),
    $itemIndex: scope.itemIndex,
    $execution: { id: scope.executionId, mode: scope.mode },
    $now: now.toISOString(),
    $today: now.toISOString().slice(0, 10),
    JSON,
    Math,
    Date,
    String,
    Number,
    Boolean,
    Array,
    Object,
    parseInt,
    parseFloat,
    encodeURIComponent,
    decodeURIComponent,
  };
}

function evaluateJs(expr: string, scope: ExpressionScope): unknown {
  try {
    return vm.runInNewContext(`(${expr})`, buildSandbox(scope), { timeout: 250 });
  } catch (e) {
    throw new Error(`Expression "{{${expr}}}" failed: ${(e as Error).message}`);
  }
}

/** Resolve one string. A string that is only one expression keeps the value's type. */
export function resolveString(value: string, scope: ExpressionScope): unknown {
  if (!value.includes('{{')) return value;
  const trimmed = value.trim();
  const singleRef = trimmed.match(/^\{\{#\s*([^#]+?)\s*#\}\}$/);
  if (singleRef?.[1]) return resolveReference(singleRef[1], scope);
  const singleJs = trimmed.match(/^\{\{(?!#)([\s\S]+?)\}\}$/);
  if (singleJs?.[1] && !singleJs[1].includes('}}')) return evaluateJs(singleJs[1], scope);

  return value
    .replace(REF_RE, (_m, path: string) => asString(resolveReference(path, scope)))
    .replace(JS_RE, (_m, expr: string) => asString(evaluateJs(expr, scope)));
}

/** Resolve every string inside a config value (objects and arrays recursively). */
export function resolveDeep<T>(value: T, scope: ExpressionScope): T {
  if (typeof value === 'string') return resolveString(value, scope) as T;
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, scope)) as T;
  if (isObj(value)) {
    const out: Obj = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveDeep(v, scope);
    return out as T;
  }
  return value;
}

/** A "variable" field may be a bare path (`order.total`) or contain expressions. */
export function resolveVariableField(value: unknown, scope: ExpressionScope): unknown {
  if (typeof value !== 'string') return value;
  if (value.includes('{{')) return resolveString(value, scope);
  if (!value.trim()) return undefined;
  return resolveReference(value.trim(), scope);
}
