import * as vm from 'vm';
import { randomBytes } from 'crypto';
import { FAIL_BRANCH_HANDLE_ID, outputKey, type ExecutionItem } from '@workflow-builder/shared';
import { buildSandbox } from './expression';
import { assertOk, authorizationHeaders, sendHttp, type HttpResponse } from './http';
import { callLlm, extractJson, LlmUnavailableError } from './llm';
import { WaitingForInput, type LoopState, type NodeExecContext, type NodeExecOutcome, type NodeExecutor } from './types';
import {
  asString,
  compare,
  getPath,
  isObj,
  kvToObject,
  parseJsonField,
  setPath,
  sleep,
  toItems,
  toNumber,
  type Obj,
} from './utils';

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

/** Port key of the node's normal "next" output. */
function nextKey(ctx: NodeExecContext): string {
  const h = ctx.handles.find((x) => x.id !== FAIL_BRANCH_HANDLE_ID && !(x.id ?? '').includes(':'));
  return outputKey(h ? h.id : null);
}

const single = (key: string, items: ExecutionItem[]): Record<string, ExecutionItem[]> => ({ [key]: items });

/** Push items into port buckets, keeping port order stable. */
function route(buckets: Record<string, ExecutionItem[]>, key: string, it: ExecutionItem): void {
  (buckets[key] ??= []).push(it);
}

const listHandle = (listPath: string, entry: unknown): string | null =>
  isObj(entry) && typeof entry.id === 'string' && entry.id ? `${listPath}:${entry.id}` : null;

const inputItems = (ctx: NodeExecContext): ExecutionItem[] => (ctx.items.length > 0 ? ctx.items : [{ json: {} }]);

const SECRET_KEYS = /pass(word)?|token|secret|api_?key|headerValue|authorization/i;

/** Copy of a config with secrets masked, for simulated outputs. */
function maskSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (!isObj(value)) return value;
  const out: Obj = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SECRET_KEYS.test(k) && typeof v === 'string' && v ? '••••••' : maskSecrets(v);
  }
  return out;
}

/** responseSlot: `{ variable: "path.in.result" }` → vars[variable] = value at path. */
function applyResponseSlot(ctx: NodeExecContext, slot: unknown, result: unknown): Obj {
  const set: Obj = {};
  for (const [name, path] of Object.entries(kvToObject(slot))) {
    const value = path.includes('{{') ? ctx.resolve(path) : getPath(result, path);
    ctx.vars[name] = value;
    set[name] = value;
  }
  if (Object.keys(set).length) ctx.log('debug', `Saved variables: ${Object.keys(set).join(', ')}`);
  return set;
}

/** addToSlot (tags): store the whole result under each named variable. */
function applyAddToSlot(ctx: NodeExecContext, names: unknown, result: unknown): void {
  if (!Array.isArray(names)) return;
  for (const n of names) if (typeof n === 'string' && n) ctx.vars[n] = result;
}

function setSlot(ctx: NodeExecContext, name: unknown, value: unknown): void {
  if (typeof name === 'string' && name.trim()) {
    ctx.vars[name.trim().replace(/^\{\{#|#\}\}$/g, '')] = value;
  }
}

/** Reply used by nodes that wait for the user. */
function userReply(ctx: NodeExecContext): string {
  if (ctx.userReply !== undefined) return ctx.userReply;
  // A second visit needs a new reply: pause like a live conversation would.
  if (ctx.isRevisit) throw new WaitingForInput();
  const fallback = asString(ctx.sys.query);
  ctx.log('warn', `No simulated reply for this node; using the trigger message "${fallback}".`);
  return fallback;
}

/**
 * For nodes whose backend (Guidewire, Snowflake, OCR, telephony...) is not
 * available here: output the resolved request so the configuration and
 * expressions can still be checked. Flagged as simulated in the run data.
 */
function simulated(build?: (ctx: NodeExecContext, cfg: Obj, item: ExecutionItem, i: number) => Obj): NodeExecutor {
  return async (ctx) => {
    ctx.log('warn', `${ctx.def.label} needs an external service that is not connected; the output is simulated.`);
    const out = inputItems(ctx).map((it, i) => {
      const cfg = ctx.resolve(ctx.config, i);
      const extra = build ? build(ctx, cfg, it, i) : {};
      const json: Obj = { simulated: true, operation: ctx.def.label, request: maskSecrets(cfg), ...extra };
      if (cfg.responseSlot) json.variables = applyResponseSlot(ctx, cfg.responseSlot, json);
      return { json, pairedItem: { item: i } };
    });
    return { outputs: single(nextKey(ctx), out), simulated: true };
  };
}

/** Message-sending nodes: render the message and record it in the transcript. */
function message(kind: string, pick: (cfg: Obj) => Obj): NodeExecutor {
  return async (ctx) => {
    const out = inputItems(ctx).map((_it, i) => {
      const cfg = ctx.resolve(ctx.config, i);
      const payload: Obj = { type: kind, ...pick(cfg) };
      const transcript = (ctx.vars.__transcript as unknown[]) ?? [];
      transcript.push({ from: 'bot', nodeId: ctx.node.id, ...payload });
      ctx.vars.__transcript = transcript;
      ctx.log('info', `Bot → ${kind}: ${asString(payload.text ?? payload.title ?? payload.caption ?? '').slice(0, 200)}`);
      return { json: { sent: true, message: payload }, pairedItem: { item: i } };
    });
    return { outputs: single(nextKey(ctx), out) };
  };
}

function evalConditions(
  ctx: NodeExecContext,
  conditions: unknown,
  logical: unknown,
  i: number,
  keys = { variable: 'variable', operator: 'comparison_operator', value: 'value' },
): boolean {
  const list = Array.isArray(conditions) ? (conditions as Obj[]) : [];
  if (list.length === 0) return true;
  const results = list.map((c) => {
    const left = ctx.resolveVar(c[keys.variable], i);
    const right = ctx.resolve(c[keys.value], i);
    const op = asString(c[keys.operator]) || 'EQUAL_TO';
    const ok = compare(op, left, right);
    ctx.log('debug', `${asString(c[keys.variable])} (${asString(left)}) ${op} ${asString(right)} → ${ok}`);
    return ok;
  });
  return asString(logical).toLowerCase() === 'or' ? results.some(Boolean) : results.every(Boolean);
}

/** "Now" in a time zone. `sys.__now_` (from trigger data `__now`) overrides the clock for tests. */
function zonedNow(ctx: NodeExecContext, timeZone: string): { day: string; minutes: number } {
  const base = ctx.sys.__now_ ? new Date(asString(ctx.sys.__now_)) : new Date();
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(base);
  } catch {
    throw new Error(`Unknown time zone "${timeZone}"`);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { day: get('weekday').toUpperCase().slice(0, 3), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const toMinutes = (hhmm: unknown): number | null => {
  const m = asString(hhmm).match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const inRange = (now: number, start: number | null, end: number | null): boolean => {
  if (start === null || end === null) return false;
  return start <= end ? now >= start && now < end : now >= start || now < end; // overnight ranges
};

/** Classify text into one of the categories: LLM when available, else keyword overlap. */
async function classify(
  ctx: NodeExecContext,
  text: string,
  categories: Array<{ name: string; description: string }>,
  llm?: { provider?: string; model?: string; url?: string; token?: string },
): Promise<{ index: number; method: string }> {
  if (categories.length === 0) return { index: -1, method: 'none' };
  try {
    const list = categories.map((c, i) => `${i + 1}. ${c.name}${c.description ? `: ${c.description}` : ''}`).join('\n');
    const res = await callLlm({
      provider: llm?.provider ?? 'anthropic',
      model: llm?.model,
      url: llm?.url,
      token: llm?.token,
      maxTokens: 256,
      system:
        'You classify a user message into exactly one category. Reply with only the category number, or 0 if none fits.',
      user: `Categories:\n${list}\n\nMessage:\n${text}`,
    });
    const n = Number(res.text.match(/\d+/)?.[0] ?? 0);
    return { index: n >= 1 && n <= categories.length ? n - 1 : -1, method: `llm:${res.model}` };
  } catch (e) {
    if (!(e instanceof LlmUnavailableError)) throw e;
    ctx.log('warn', `${e.message} Falling back to keyword matching.`);
  }
  const words = new Set(text.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  let best = -1;
  let bestScore = 0;
  categories.forEach((c, i) => {
    const terms = `${c.name} ${c.description}`.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
    const score = terms.filter((t) => words.has(t)).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return { index: best, method: 'keyword' };
}

// ------------------------------------------------------------------
// Triggers
// ------------------------------------------------------------------

const passTrigger: NodeExecutor = async (ctx) => ({ outputs: single(nextKey(ctx), inputItems(ctx)) });

const manualTrigger: NodeExecutor = async (ctx) => {
  const defs = Array.isArray(ctx.config.variables) ? (ctx.config.variables as Obj[]) : [];
  const out = inputItems(ctx).map((it) => {
    const json = { ...it.json };
    for (const d of defs) {
      const name = asString(d.variable);
      if (!name) continue;
      if ((json[name] === undefined || json[name] === '') && d.required) {
        throw new Error(`Input "${asString(d.label) || name}" is required`);
      }
      if (d.type === 'number' && json[name] !== undefined && toNumber(json[name]) === null) {
        throw new Error(`Input "${name}" must be a number`);
      }
      if (d.type === 'select' && Array.isArray(d.options) && d.options.length && json[name] !== undefined) {
        if (!d.options.includes(json[name])) throw new Error(`Input "${name}" must be one of: ${d.options.join(', ')}`);
      }
      ctx.vars[name] = json[name];
    }
    return { json };
  });
  return { outputs: single(nextKey(ctx), out) };
};

const webhookTrigger: NodeExecutor = async (ctx) => {
  const cfg = ctx.config;
  const method = cfg.multipleMethods ? asString((cfg.httpMethods as string[])?.[0] ?? 'POST') : asString(cfg.httpMethod || 'POST');
  const out = inputItems(ctx).map((it) => {
    const j = it.json;
    // Accept either a full request shape or just a body.
    const looksLikeRequest = isObj(j.body) || isObj(j.headers) || isObj(j.query);
    return {
      json: looksLikeRequest
        ? { headers: {}, params: {}, query: {}, body: {}, ...j }
        : { headers: { 'content-type': 'application/json' }, params: {}, query: {}, body: j, method, path: cfg.path },
    };
  });
  return { outputs: single(nextKey(ctx), out) };
};

const mcpToolTrigger: NodeExecutor = async (ctx) => {
  const params = (ctx.config.parameters as Obj) ?? {};
  const schema = parseJsonField(params.inputSchema, 'Input schema');
  const required = isObj(schema) && Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const out = inputItems(ctx).map((it) => {
    for (const r of required) if (it.json[r] === undefined) throw new Error(`Tool argument "${r}" is required`);
    return { json: { tool: params.toolName, arguments: it.json } };
  });
  return { outputs: single(nextKey(ctx), out) };
};

// ------------------------------------------------------------------
// Collect / wait-for-user nodes
// ------------------------------------------------------------------

function matchQuickReply(reply: string, list: unknown): Obj | undefined {
  if (!Array.isArray(list)) return undefined;
  const r = reply.trim().toLowerCase();
  return (list as Obj[]).find(
    (q) => isObj(q) && (asString(q.title).trim().toLowerCase() === r || (q.payload && asString(q.payload).trim().toLowerCase() === r)),
  );
}

function collectNode(noMatchKey: (ctx: NodeExecContext) => string, slotField: string): NodeExecutor {
  return async (ctx) => {
    const cfg = ctx.resolve(ctx.config);
    const reply = userReply(ctx);
    const quick = (cfg.formate as Obj)?.quick_replies;
    const match = matchQuickReply(reply, quick);
    const transcript = (ctx.vars.__transcript as unknown[]) ?? [];
    transcript.push({ from: 'bot', nodeId: ctx.node.id, type: 'question', text: cfg.question }, { from: 'user', text: reply });
    ctx.vars.__transcript = transcript;
    setSlot(ctx, cfg[slotField], match ? (match.payload ?? match.title) : reply);
    const json = { question: cfg.question, reply, matched: match ? { title: match.title, payload: match.payload } : null };
    const key = match ? listHandle('formate.quick_replies', match) : null;
    if (match) ctx.log('info', `Reply matched button "${asString(match.title)}"`);
    return { outputs: single(key ?? noMatchKey(ctx), inputItems(ctx).map((_x, i) => ({ json, pairedItem: { item: i } }))) };
  };
}

function choiceNode(listPath: string, getList: (cfg: Obj) => unknown): NodeExecutor {
  return async (ctx) => {
    const cfg = ctx.resolve(ctx.config);
    const send = await message(ctx.def.type, (c) => (isObj(c.card) ? (c.card as Obj) : { cards: c.cards }))(ctx);
    if (ctx.userReply === undefined) return send;
    const list = getList(cfg);
    const r = ctx.userReply.trim().toLowerCase();
    const hit = Array.isArray(list)
      ? (list as Obj[]).find((c) => c.select === 'text' && (asString(c.label).toLowerCase() === r || asString(c.text).toLowerCase() === r))
      : undefined;
    const key = hit ? listHandle(listPath, hit) : null;
    if (!key) return send;
    ctx.log('info', `Reply matched choice "${asString(hit?.label)}"`);
    const items = Object.values(send.outputs).flat().map((it) => ({ ...it, json: { ...it.json, reply: ctx.userReply } }));
    return { outputs: single(key, items) };
  };
}

function dtmfValidate(ctx: NodeExecContext, cfg: Obj, digits: string): boolean {
  if (!cfg.isValidateText) return digits.length > 0;
  const rule = ((cfg.validate as Obj)?.allowed_values as Obj) ?? {};
  if (rule.type === 'int') {
    const n = toNumber(digits);
    const lo = toNumber(rule.graterthen);
    const hi = toNumber(rule.lessthen);
    return n !== null && (lo === null || n > lo) && (hi === null || n < hi);
  }
  if (rule.type === 'length') {
    const lo = toNumber(rule.graterthen);
    const hi = toNumber(rule.lessthen);
    return (lo === null || digits.length > lo) && (hi === null || digits.length < hi);
  }
  if (rule.type === 'regex' && rule.regex) {
    try {
      return new RegExp(asString(rule.regex)).test(digits);
    } catch {
      throw new Error(`Invalid validation regex "${asString(rule.regex)}"`);
    }
  }
  return digits.length > 0;
}

function gatherNode(kind: 'intents' | 'dynamic' | 'fixed'): NodeExecutor {
  return async (ctx) => {
    const cfg = ctx.resolve(ctx.config);
    let digits = userReply(ctx).trim();
    ctx.log('info', `Caller input: "${digits}"`);
    const json: Obj = { prompt: cfg.playType === 'VOICE FILE' ? (cfg.audio as Obj)?.url : cfg.question, input: digits };
    const items = (valid: boolean) => inputItems(ctx).map((_x, i) => ({ json: { ...json, valid }, pairedItem: { item: i } }));
    if (!digits) return { outputs: single(FAIL_BRANCH_HANDLE_ID, items(false)) };

    if (kind === 'intents') {
      const intents = ((cfg.intentExtract as Obj)?.intents as Obj[]) ?? [];
      const hit = intents.find((x) => asString(x.digit) === digits || (x.intent && asString(x.intent).toLowerCase() === digits.toLowerCase()));
      const key = hit ? listHandle('intentExtract.intents', hit) : null;
      if (hit) json.option = hit.name;
      return { outputs: single(key ?? 'default-value', items(true)) };
    }
    if (kind === 'dynamic' && cfg.lastDigit) digits = digits.split(asString(cfg.lastDigit))[0] ?? '';
    if (kind === 'fixed') {
      const n = toNumber(cfg.noOfDTMFNeedToCollect);
      if (n !== null && digits.length !== n) {
        ctx.log('warn', `Expected ${n} digits, got ${digits.length}`);
        return { outputs: single(FAIL_BRANCH_HANDLE_ID, items(false)) };
      }
    }
    const valid = dtmfValidate(ctx, cfg, digits);
    json.input = digits;
    if (valid) setSlot(ctx, cfg.slot, digits);
    return { outputs: single(valid ? 'default-value' : FAIL_BRANCH_HANDLE_ID, items(valid)) };
  };
}

// ------------------------------------------------------------------
// Logic
// ------------------------------------------------------------------

const conditionNode: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  inputItems(ctx).forEach((it, i) => {
    const ok = evalConditions(ctx, ctx.config.conditions, ctx.config.logical_operator, i);
    route(buckets, ok ? 'true' : 'false', { ...it, pairedItem: { item: i } });
  });
  return { outputs: buckets };
};

const multiConditionNode: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  const cases = Array.isArray(ctx.config.cases) ? (ctx.config.cases as Obj[]) : [];
  inputItems(ctx).forEach((it, i) => {
    const hit = cases.find((c) => Array.isArray(c.conditions) && c.conditions.length > 0 && evalConditions(ctx, c.conditions, c.logical_operator, i));
    const key = hit ? listHandle('cases', hit) : null;
    if (hit) ctx.log('info', `Item ${i + 1} matched case "${asString(hit.name)}"`);
    route(buckets, key ?? 'false', { ...it, pairedItem: { item: i } });
  });
  return { outputs: buckets };
};

function applyOperation(op: string, current: unknown, value: unknown, key: string): unknown {
  if (op === 'SET' || !op) return value;
  const a = toNumber(current) ?? 0;
  const b = toNumber(value);
  if (b === null) throw new Error(`Variable "${key}": ${op} needs a numeric value, got "${asString(value)}"`);
  if (op === 'ADD') return a + b;
  if (op === 'SUBTRACT') return a - b;
  if (op === 'MULTIPLY') return a * b;
  if (op === 'DIVIDE') {
    if (b === 0) throw new Error(`Variable "${key}": division by zero`);
    return a / b;
  }
  throw new Error(`Unknown operation "${op}"`);
}

function setVariablesNode(report: boolean): NodeExecutor {
  return async (ctx) => {
    const slots = Array.isArray(ctx.config.hardCodedSlots) ? (ctx.config.hardCodedSlots as Obj[]) : [];
    const target = report ? ((ctx.vars.__report as Obj) ?? (ctx.vars.__report = {})) : ctx.vars;
    const out = inputItems(ctx).map((it, i) => {
      const set: Obj = {};
      for (const s of slots) {
        const key = asString(s.key).replace(/^\{\{#|#\}\}$/g, '').trim();
        if (!key) continue;
        const value = ctx.resolve(s.value, i);
        target[key] = applyOperation(asString(s.operation), target[key], value, key);
        set[key] = target[key];
      }
      ctx.log('info', `${report ? 'Report variables' : 'Variables'} set: ${JSON.stringify(set)}`);
      return { json: { ...it.json, ...set }, pairedItem: { item: i } };
    });
    return { outputs: single(nextKey(ctx), out) };
  };
}

const businessHoursNode: NodeExecutor = async (ctx) => {
  const cfg = ctx.resolve(ctx.config);
  const tz = asString(cfg.timezone) || 'UTC';
  const now = zonedNow(ctx, tz);
  const day = (cfg.config as Obj)?.[now.day.toLowerCase()] as Obj | undefined;
  const open = Boolean(
    day?.isOpen && Array.isArray(day.hours) && (day.hours as Obj[]).some((h) => inRange(now.minutes, toMinutes(h.startTime), toMinutes(h.endTime))),
  );
  ctx.log('info', `${now.day} ${String(Math.floor(now.minutes / 60)).padStart(2, '0')}:${String(now.minutes % 60).padStart(2, '0')} (${tz}) → ${open ? 'open' : 'closed'}`);
  const items = inputItems(ctx).map((it, i) => ({ json: { ...it.json, businessHours: { open, timezone: tz, day: now.day } }, pairedItem: { item: i } }));
  return { outputs: single(open ? 'source' : FAIL_BRANCH_HANDLE_ID, items) };
};

const timeValidationNode: NodeExecutor = async (ctx) => {
  const cfg = ctx.resolve(ctx.config);
  const tz = asString(cfg.timezone) || 'UTC';
  const now = zonedNow(ctx, tz);
  const days = Array.isArray(cfg.workDays) ? (cfg.workDays as string[]).map((d) => d.toUpperCase()) : [];
  const ok = (days.length === 0 || days.includes(now.day)) && inRange(now.minutes, toMinutes(cfg.startTime), toMinutes(cfg.endTime));
  ctx.log('info', `${now.day} in ${tz} → ${ok ? 'work hours' : 'off hours'}`);
  const items = inputItems(ctx).map((it, i) => ({ json: { ...it.json, workHours: ok }, pairedItem: { item: i } }));
  return { outputs: single(ok ? 'source' : FAIL_BRANCH_HANDLE_ID, items) };
};

// ------------------------------------------------------------------
// HTTP-based nodes
// ------------------------------------------------------------------

const httpRequestNode: NodeExecutor = async (ctx) => {
  const out: ExecutionItem[] = [];
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    const opts = (cfg.options as Obj) ?? {};
    const responseOpts = (opts.response as Obj) ?? {};
    const headers: Record<string, string> = {};
    const creds = (cfg.credentials as Obj) ?? {};
    if (cfg.authentication === 'basicAuth') {
      headers.Authorization = `Basic ${Buffer.from(`${asString(creds.username)}:${asString(creds.password)}`).toString('base64')}`;
    } else if (cfg.authentication === 'bearerAuth') headers.Authorization = `Bearer ${asString(creds.token)}`;
    else if (cfg.authentication === 'headerAuth' && creds.headerName) headers[asString(creds.headerName)] = asString(creds.headerValue);
    if (cfg.sendHeaders) {
      const h = cfg.specifyHeaders === 'json' ? parseJsonField(cfg.jsonHeaders, 'Headers JSON') : kvToObject(cfg.headerParameters);
      for (const [k, v] of Object.entries(isObj(h) ? h : {})) headers[opts.lowercaseHeaders === false ? k : k.toLowerCase()] = asString(v);
    }
    const query = cfg.sendQuery
      ? ((cfg.specifyQuery === 'json' ? parseJsonField(cfg.jsonQuery, 'Query JSON') : kvToObject(cfg.queryParameters)) as Obj)
      : undefined;

    let body: unknown;
    let bodyType: 'json' | 'form' | 'multipart' | 'raw' | 'none' = 'none';
    if (cfg.sendBody) {
      const ct = asString(cfg.contentType || 'json');
      if (ct === 'raw') {
        bodyType = 'raw';
        body = cfg.body;
      } else if (ct === 'binaryData') {
        const field = asString(cfg.inputDataFieldName || 'data');
        const bin = items[i]?.binary?.[field];
        if (!bin) throw new Error(`No binary data in field "${field}" of the input item`);
        bodyType = 'raw';
        body = Buffer.from(bin.data, 'base64').toString('binary');
      } else {
        bodyType = ct === 'form-urlencoded' ? 'form' : ct === 'multipart-form-data' ? 'multipart' : 'json';
        body = cfg.specifyBody === 'json' && ct !== 'multipart-form-data' ? parseJsonField(cfg.jsonBody, 'Body JSON') : kvToObject(cfg.bodyParameters);
      }
    }

    const res = await sendHttp({
      method: asString(cfg.method || 'GET'),
      url: asString(cfg.url),
      headers,
      query,
      body,
      bodyType,
      rawContentType: asString(cfg.rawContentType),
      timeoutMs: toNumber(opts.timeout) ?? 30000,
      followRedirects: (opts.redirect as Obj)?.followRedirects !== false,
      responseFormat: (asString(responseOpts.responseFormat) || 'autodetect') as 'autodetect',
    });
    ctx.log('info', `${asString(cfg.method || 'GET')} ${asString(cfg.url)} → ${res.statusCode}`);
    if (!responseOpts.neverError) assertOk(res);

    const prop = asString(responseOpts.outputPropertyName) || 'data';
    let json: Obj;
    if (responseOpts.fullResponse) json = { statusCode: res.statusCode, statusMessage: res.statusMessage, headers: res.headers, body: res.body };
    else if (responseOpts.responseFormat === 'text' || responseOpts.responseFormat === 'file' || !isObj(res.body)) {
      if (Array.isArray(res.body) && responseOpts.responseFormat !== 'text') {
        // n8n splits a JSON array response into one item per element.
        for (const el of res.body) out.push({ json: isObj(el) ? el : { [prop]: el }, pairedItem: { item: i } });
        applyResponseSlot(ctx, cfg.responseSlot, res.body);
        continue;
      }
      json = { [prop]: res.body };
    } else json = res.body as Obj;

    applyResponseSlot(ctx, cfg.responseSlot, { ...res, body: res.body, ...json });
    out.push({
      json,
      pairedItem: { item: i },
      ...(res.binary ? { binary: { [prop]: { data: res.binary.data, mimeType: res.binary.mimeType } } } : {}),
    });
  }
  return { outputs: single(nextKey(ctx), out) };
};

function bodyFromGroup(group: unknown): { body: unknown; bodyType: 'json' | 'form' | 'multipart' | 'raw' | 'none' } {
  const g = (group as Obj) ?? {};
  switch (g.type) {
    case 'json':
      return { body: parseJsonField(g.json, 'JSON Body'), bodyType: 'json' };
    case 'form-data':
      return { body: kvToObject(g.formData), bodyType: 'multipart' };
    case 'x-www-form-urlencoded':
      return { body: kvToObject(g.formData), bodyType: 'form' };
    case 'raw-text':
      return { body: g.data, bodyType: 'raw' };
    default:
      return { body: undefined, bodyType: 'none' };
  }
}

/** API Condition / MuleSoft / Data Flow share the "method + url + headers + params + body group" shape. */
function apiCallNode(urlField: 'url' | 'webhook'): NodeExecutor {
  return async (ctx) => {
    const out: ExecutionItem[] = [];
    const items = inputItems(ctx);
    for (let i = 0; i < items.length; i++) {
      const cfg = ctx.resolve(ctx.config, i);
      const { body, bodyType } = bodyFromGroup(cfg.body);
      const timeout = cfg.timeout as Obj | undefined;
      const connect = toNumber(timeout?.connect);
      const read = toNumber(timeout?.read);
      const res: HttpResponse = await sendHttp({
        method: asString(cfg.method || 'GET'),
        url: asString(cfg[urlField]),
        headers: { ...authorizationHeaders(cfg.authorization), ...kvToObject(cfg.headers) },
        query: kvToObject(cfg.params),
        body,
        bodyType,
        timeoutMs: ((connect ?? 0) + (read ?? 0)) * 1000 || 30000,
      });
      ctx.log('info', `${asString(cfg.method || 'GET')} ${asString(cfg[urlField])} → ${res.statusCode}`);
      assertOk(res);
      const json: Obj = { statusCode: res.statusCode, headers: res.headers, body: res.body };
      if (cfg.responseSlot) {
        // API Condition uses a { key, value } group: save value-path of the response into key.
        const slot = cfg.responseSlot as Obj;
        if (typeof slot.key === 'string' && slot.key) {
          const v = asString(slot.value) ? getPath(json, asString(slot.value)) : res.body;
          ctx.vars[slot.key] = v;
        } else applyResponseSlot(ctx, slot, json);
      }
      applyAddToSlot(ctx, cfg.addToSlot, res.body);
      out.push({ json, pairedItem: { item: i } });
    }
    return { outputs: single(nextKey(ctx), out) };
  };
}

const respondToWebhookNode: NodeExecutor = async (ctx) => {
  const cfg = ctx.resolve(ctx.config);
  const items = inputItems(ctx);
  const opts = (cfg.options as Obj) ?? {};
  let body: unknown;
  switch (cfg.respondWith) {
    case 'allIncomingItems':
      body = items.map((x) => x.json);
      break;
    case 'json':
      body = parseJsonField(cfg.responseBody, 'Response Body');
      break;
    case 'text':
      body = cfg.responseText;
      break;
    case 'noData':
      body = null;
      break;
    case 'redirect':
      body = { redirect: cfg.redirectURL };
      break;
    case 'jwt':
      body = { jwt: '(signed token omitted in test runs)', payload: parseJsonField(cfg.payload, 'Payload') };
      ctx.log('warn', 'JWT signing is not performed in test runs.');
      break;
    case 'binary':
      body = { binary: Object.keys(items[0]?.binary ?? {}) };
      break;
    default:
      body = items[0]?.json ?? {};
  }
  if (opts.responseKey && body !== null) body = { [asString(opts.responseKey)]: body };
  const response = { statusCode: toNumber(opts.responseCode) ?? (cfg.respondWith === 'redirect' ? 307 : 200), headers: kvToObject(opts.responseHeaders), body };
  ctx.log('info', `Responding with status ${response.statusCode}`);
  return { outputs: single('source', cfg.enableResponseOutput ? [{ json: { response } }] : items), response };
};

// ------------------------------------------------------------------
// Code
// ------------------------------------------------------------------

const codeNode: NodeExecutor = async (ctx) => {
  const code = asString(ctx.config.code);
  if (!code.trim()) throw new Error('Code is empty');
  const items: ExecutionItem[] = JSON.parse(JSON.stringify(inputItems(ctx)));
  const fmt = (args: unknown[]) => args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  const sandbox: Obj = {
    ...buildSandbox(ctx.scope(0)),
    items,
    $input: { all: () => items, first: () => items[0], last: () => items[items.length - 1], item: items[0] },
    $json: items[0]?.json,
    console: {
      log: (...a: unknown[]) => ctx.log('info', fmt(a)),
      info: (...a: unknown[]) => ctx.log('info', fmt(a)),
      warn: (...a: unknown[]) => ctx.log('warn', fmt(a)),
      error: (...a: unknown[]) => ctx.log('error', fmt(a)),
    },
    setTimeout,
    Promise,
  };
  let result: unknown;
  let timer: NodeJS.Timeout | undefined;
  try {
    const promise = vm.runInNewContext(`(async () => {\n${code}\n})()`, sandbox, { timeout: 2000, filename: 'code-node.js' });
    result = await Promise.race([
      promise,
      new Promise((_r, reject) => {
        timer = setTimeout(() => reject(new Error('Code did not finish within 10 seconds')), 10000);
      }),
    ]);
  } catch (e) {
    const err = e as Error;
    const line = err.stack?.match(/code-node\.js:(\d+)/)?.[1];
    throw new Error(`${err.message}${line ? ` (line ${Number(line) - 1})` : ''}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
  // Same rules as n8n's Code node: return items, an array of objects, or one object.
  const outItems = result === undefined ? items : toItems(JSON.parse(JSON.stringify(result)));
  return { outputs: single(nextKey(ctx), outItems.map((it, i) => ({ ...it, pairedItem: it.pairedItem ?? { item: Math.min(i, items.length - 1) } }))) };
};

// ------------------------------------------------------------------
// Loops
// ------------------------------------------------------------------

const forEachNode: NodeExecutor = async (ctx) => {
  const state = ctx.loopStates.get(ctx.node.id);
  const emitNext = (st: LoopState): NodeExecOutcome => {
    if (st.broken || st.index >= st.values.length) {
      ctx.loopStates.delete(ctx.node.id);
      delete ctx.loops[st.label];
      ctx.vars[st.responseListVariable] = st.results.map((r) => r.json);
      ctx.log('info', `Loop "${st.label}" finished after ${st.index} iteration(s)${st.broken ? ' (break)' : ''}`);
      const done = st.results.length > 0 ? st.results : [{ json: { iterations: st.index } }];
      return { outputs: single('source', done) };
    }
    const value = st.values[st.index];
    ctx.vars[st.responseVariable] = value;
    ctx.vars[st.counterVariable] = st.index;
    ctx.loops[st.label] = { item: value, index: st.index, [st.responseVariable]: value, [st.counterVariable]: st.index, total: st.values.length };
    const json = isObj(value) ? { ...value } : { [st.responseVariable]: value };
    json[st.counterVariable] = st.index;
    return { outputs: single('loop', [{ json, pairedItem: { item: st.index } }]) };
  };

  if (state) {
    // Items returning from the loop body: keep them (not the one that hit Break), move on.
    if (!state.broken) state.results.push(...ctx.items);
    state.index += 1;
    return emitNext(state);
  }

  const cfg = ctx.config;
  const init = (cfg.init as Obj) ?? {};
  let values = ctx.resolveVar(init.loopVariable, 0);
  if (typeof values === 'string') {
    const parsed = (() => {
      try {
        return JSON.parse(values as string);
      } catch {
        return undefined;
      }
    })();
    values = Array.isArray(parsed) ? parsed : values;
  }
  if (!Array.isArray(values)) {
    if (values === undefined || values === null) throw new Error(`Loop variable "${asString(init.loopVariable)}" is empty`);
    throw new Error(`Loop variable must resolve to a list, got ${typeof values}`);
  }
  const max = toNumber(init.maxCount) ?? 100;
  if (values.length > max) ctx.log('warn', `List has ${values.length} entries; only the first ${max} are processed (Max Count).`);
  const st: LoopState = {
    label: asString(cfg.label) || ctx.node.id,
    values: values.slice(0, max),
    index: 0,
    results: [],
    broken: false,
    counterVariable: asString(init.counterVariable) || 'index',
    responseVariable: asString(init.responseVariable) || 'item',
    responseListVariable: `${asString(cfg.label) || 'loop'}_results`,
  };
  ctx.loopStates.set(ctx.node.id, st);
  ctx.log('info', `Loop "${st.label}" over ${st.values.length} item(s)`);
  return emitNext(st);
};

function loopControl(kind: 'break' | 'continue'): NodeExecutor {
  return async (ctx) => {
    const items = inputItems(ctx);
    const keys = { variable: 'key', operator: 'condition', value: 'val' };
    const hit = items.some((_it, i) => evalConditions(ctx, ctx.config.conditions, ctx.config.logical_operator, i, keys));
    if (hit) {
      ctx.log('info', `${kind === 'break' ? 'Break' : 'Continue'} conditions matched`);
      return { outputs: {}, loopSignal: { kind, label: asString(ctx.config.label), items } };
    }
    return { outputs: single(nextKey(ctx), items) };
  };
}

// ------------------------------------------------------------------
// AI
// ------------------------------------------------------------------

interface AgentSpec {
  provider: string;
  model?: string;
  url?: string;
  token?: string;
  temperature?: number;
  maxTokens?: number;
  system: string;
  user: string;
  structuredSchema?: unknown;
  outputVariable?: string;
  responseSlot?: unknown;
}

async function runAgent(ctx: NodeExecContext, spec: AgentSpec, i: number): Promise<Obj> {
  let system = spec.system;
  if (spec.structuredSchema) {
    system += `\n\nRespond with only a JSON value matching this JSON schema:\n${JSON.stringify(spec.structuredSchema)}`;
  }
  const res = await callLlm({ ...spec, system: system.trim() });
  ctx.log('info', `${res.provider}/${res.model} replied (${res.text.length} chars)`);
  const json: Obj = { output: res.text, model: res.model, provider: res.provider, usage: res.usage };
  if (spec.structuredSchema) {
    const parsed = extractJson(res.text);
    if (parsed === undefined) throw new Error('The model did not return valid JSON for the structured output schema');
    json.structured = parsed;
  }
  setSlot(ctx, spec.outputVariable, json.structured ?? res.text);
  if (spec.responseSlot) applyResponseSlot(ctx, spec.responseSlot, { ...json, ...(isObj(json.structured) ? json.structured : {}) });
  const transcript = (ctx.vars.__transcript as unknown[]) ?? [];
  transcript.push({ from: 'bot', nodeId: ctx.node.id, type: 'text', text: res.text });
  ctx.vars.__transcript = transcript;
  void i;
  return json;
}

function warnUnsupported(ctx: NodeExecContext, cfg: Obj): void {
  const p = (cfg.parameters as Obj) ?? cfg;
  if ((p.toolCalling as Obj)?.enabled || (Array.isArray(cfg.tools) && cfg.tools.length)) ctx.log('warn', 'Tool calling is not run in test executions.');
  if (Array.isArray(cfg.knowledgeBase) && cfg.knowledgeBase.length) ctx.log('warn', 'Knowledge base retrieval is not available in test executions.');
  if ((cfg.mcp as Obj)?.isEnable) ctx.log('warn', 'MCP servers are not connected in test executions.');
}

const coreAgentNode: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    warnUnsupported(ctx, cfg);
    const p = (cfg.parameters as Obj) ?? {};
    const m = (p.model as Obj) ?? {};
    const user = asString((p.userMessage as Obj)?.content);
    const context = asString((p.contextPrompt as Obj)?.content);
    const so = (p.structuredOutput as Obj) ?? {};
    const json = await runAgent(
      ctx,
      {
        provider: asString(m.provider),
        model: asString(m.model),
        url: asString(m.url),
        token: asString(m.token),
        temperature: toNumber(m.temperature) ?? undefined,
        maxTokens: toNumber(m.maxTokens) ?? undefined,
        system: [asString((p.systemPrompt as Obj)?.content), (p.prompt as Obj)?.enabled ? asString((p.prompt as Obj).prompt) : '', context ? `Context:\n${context}` : '']
          .filter(Boolean)
          .join('\n\n'),
        user,
        structuredSchema: so.enabled ? parseJsonField(so.schema, 'Structured output schema') : undefined,
        outputVariable: asString(p.outputVariable),
        responseSlot: cfg.responseSlot,
      },
      i,
    );
    let key = nextKey(ctx);
    const intents = Array.isArray(cfg.intent) ? (cfg.intent as Obj[]).filter((x) => asString(x.name)) : [];
    if (intents.length) {
      const c = await classify(ctx, user, intents.map((x) => ({ name: asString(x.name), description: asString(x.description) })), {
        provider: asString(m.provider),
        model: asString(m.model),
        url: asString(m.url),
        token: asString(m.token),
      });
      const hit = intents[c.index];
      if (hit) {
        json.intent = hit.name;
        key = listHandle('intent', hit) ?? key;
        ctx.log('info', `Intent "${asString(hit.name)}" (${c.method})`);
      }
    }
    route(buckets, key, { json, pairedItem: { item: i } });
  }
  return { outputs: buckets };
};

const reactAgentNode: NodeExecutor = async (ctx) => {
  const out: ExecutionItem[] = [];
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    warnUnsupported(ctx, cfg);
    const p = (cfg.parameters as Obj) ?? {};
    const m = (p.model as Obj) ?? {};
    ctx.log('warn', 'Workspace tools (files, bash) are not run in test executions; the agent answers in a single turn.');
    const so = (p.structuredOutput as Obj) ?? {};
    const json = await runAgent(
      ctx,
      {
        provider: asString(m.provider),
        model: asString(m.model),
        url: asString(m.url),
        token: asString(m.token),
        maxTokens: toNumber(m.maxTokens) ?? undefined,
        temperature: toNumber(m.temperature) ?? undefined,
        system: [asString((p.systemPrompt as Obj)?.content), asString((p.contextPrompt as Obj)?.content)].filter(Boolean).join('\n\n'),
        user: asString((p.userMessage as Obj)?.content),
        structuredSchema: so.enabled ? parseJsonField(so.schema, 'Structured output schema') : undefined,
        outputVariable: asString(p.outputVariable),
        responseSlot: cfg.responseSlot,
      },
      i,
    );
    out.push({ json, pairedItem: { item: i } });
  }
  return { outputs: single(nextKey(ctx), out) };
};

const smartAgentNode: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    warnUnsupported(ctx, cfg);
    const llm = { provider: asString(cfg.provider), model: asString(cfg.model), url: asString(cfg.url), token: asString(cfg.token) };
    const question = asString(cfg.question);
    const json = await runAgent(
      ctx,
      {
        ...llm,
        temperature: toNumber(cfg.temperature) ?? undefined,
        maxTokens: toNumber(cfg.outputToken) ?? undefined,
        system: [cfg.promptEnabled ? asString(cfg.prompt) : '', cfg.context ? `Context:\n${asString(cfg.context)}` : ''].filter(Boolean).join('\n\n'),
        user: question,
        outputVariable: asString(cfg.add_slot),
      },
      i,
    );
    let key = 'source';
    const cats = Array.isArray(cfg.categories) ? (cfg.categories as Obj[]).filter((c) => asString(c.categoryName)) : [];
    if (cats.length) {
      const c = await classify(ctx, question, cats.map((x) => ({ name: asString(x.categoryName), description: asString(x.categoryInstruction) })), llm);
      const hit = cats[c.index];
      if (hit) {
        json.category = hit.categoryName;
        key = listHandle('categories', hit) ?? key;
        ctx.log('info', `Category "${asString(hit.categoryName)}" (${c.method})`);
      }
    }
    route(buckets, key, { json, pairedItem: { item: i } });
  }
  return { outputs: buckets };
};

const intentClassifierNode: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    const cats = Array.isArray(cfg.categories) ? (cfg.categories as Obj[]) : [];
    const text = asString(cfg.inputText);
    const c = await classify(ctx, text, cats.map((x) => ({ name: asString(x.categoryName), description: asString(x.categoryInstruction) })));
    const hit = cats[c.index];
    if (!hit) throw new Error(`"${text.slice(0, 80)}" did not match any category`);
    ctx.log('info', `Classified as "${asString(hit.categoryName)}" (${c.method})`);
    route(buckets, listHandle('categories', hit) ?? FAIL_BRANCH_HANDLE_ID, {
      json: { input: text, category: hit.categoryName, method: c.method },
      pairedItem: { item: i },
    });
  }
  return { outputs: buckets };
};

const sentenceBufferNode: NodeExecutor = async (ctx) => {
  const marks = ((ctx.config.parameters as Obj)?.puncutuations as string[]) ?? ['.', '!', '?'];
  const escaped = (marks.length ? marks : ['.', '!', '?']).map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const out: ExecutionItem[] = [];
  inputItems(ctx).forEach((it, i) => {
    const text = asString(it.json.output ?? it.json.text ?? (it.json.message as Obj)?.text ?? '');
    const parts = text.split(new RegExp(`(?<=${escaped})\\s+`)).map((s) => s.trim()).filter(Boolean);
    parts.forEach((sentence, n) => out.push({ json: { sentence, index: n }, pairedItem: { item: i } }));
  });
  return { outputs: single(nextKey(ctx), out) };
};

const linkParserNode: NodeExecutor = async (ctx) => {
  const lp = ((ctx.config.parameters as Obj)?.linkParser as Obj) ?? {};
  const out = inputItems(ctx).map((it, i) => {
    const text = asString(it.json.output ?? it.json.text ?? it.json);
    const links = text.match(/https?:\/\/[^\s)"'<>]+/g) ?? [];
    const shortCode = ctx.resolveVar(lp.shortCodeVariable, i);
    const basePath = ctx.resolveVar(lp.basePathVariable, i);
    return { json: { text, links, shortCode, basePath }, pairedItem: { item: i } };
  });
  return { outputs: single(nextKey(ctx), out) };
};

const linkGeneratorNode: NodeExecutor = async (ctx) => {
  const out = inputItems(ctx).map((_it, i) => {
    const cfg = ctx.resolve(ctx.config, i);
    const code = asString(cfg.shortCode) || randomBytes(4).toString('hex');
    const base = asString(cfg.basePath).replace(/\/$/, '');
    if (!base) throw new Error('Base path is required to build a link');
    const url = `${base}/${encodeURIComponent(code)}`;
    const text = asString(cfg.inputText);
    const json = { url, shortCode: code, text: text ? `${text} ${url}` : url };
    setSlot(ctx, cfg.outputVariable, url);
    return { json, pairedItem: { item: i } };
  });
  return { outputs: single(nextKey(ctx), out) };
};

// ------------------------------------------------------------------
// Exports
// ------------------------------------------------------------------

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function markdownToHtml(md: string): string {
  return md
    .split(/\n{2,}/)
    .map((block) => {
      const h = block.match(/^(#{1,6})\s+(.*)$/);
      if (h) return `<h${h[1]!.length}>${escapeHtml(h[2]!)}</h${h[1]!.length}>`;
      if (/^[-*]\s+/m.test(block)) {
        return `<ul>${block
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => `<li>${escapeHtml(l.replace(/^[-*]\s+/, ''))}</li>`)
          .join('')}</ul>`;
      }
      return `<p>${escapeHtml(block).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br/>')}</p>`;
    })
    .join('\n');
}

/** Minimal single-font PDF (text only), enough to check the export content. */
function textToPdf(text: string): Buffer {
  const lines = text.replace(/\r/g, '').split('\n').flatMap((l) => (l.length ? l.match(/.{1,90}/g) ?? [''] : ['']));
  const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
  const stream = ['BT', '/F1 11 Tf', '14 TL', '50 800 Td', ...lines.slice(0, 55).map((l) => `(${esc(l)}) '`), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'binary');
}

function exportNode(format: 'html' | 'pdf' | 'markdown'): NodeExecutor {
  return async (ctx) => {
    const out = inputItems(ctx).map((_it, i) => {
      const cfg = ctx.resolve(ctx.config, i);
      const text = asString(cfg.text);
      let data: Buffer;
      let mimeType: string;
      if (format === 'html') {
        data = Buffer.from(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${markdownToHtml(text)}</body></html>`);
        mimeType = 'text/html';
      } else if (format === 'pdf') {
        data = textToPdf(text);
        mimeType = 'application/pdf';
      } else {
        data = Buffer.from(text);
        mimeType = 'text/markdown';
      }
      const fileName = `export-${ctx.node.id}.${format === 'markdown' ? 'md' : format}`;
      return {
        json: { fileName, mimeType, size: data.length, ...(format !== 'pdf' ? { content: data.toString('utf8') } : {}) },
        binary: { data: { data: data.toString('base64'), mimeType, fileName } },
        pairedItem: { item: i },
      };
    });
    return { outputs: single(nextKey(ctx), out) };
  };
}

// ------------------------------------------------------------------
// Misc
// ------------------------------------------------------------------

const passthrough: NodeExecutor = async (ctx) => ({ outputs: single(nextKey(ctx), inputItems(ctx)) });

const sleepNode = (secondsOf: (cfg: Obj) => number): NodeExecutor => async (ctx) => {
  const secs = secondsOf(ctx.resolve(ctx.config));
  const capped = Math.min(Math.max(secs, 0), 10);
  if (secs > capped) ctx.log('warn', `Waiting ${capped}s instead of ${secs}s in test runs.`);
  await sleep(capped * 1000);
  return { outputs: single(nextKey(ctx), inputItems(ctx)) };
};

function terminal(build: (ctx: NodeExecContext, cfg: Obj) => Obj, simulatedFlag = false): NodeExecutor {
  return async (ctx) => {
    const cfg = ctx.resolve(ctx.config);
    const json = build(ctx, cfg);
    if (simulatedFlag) ctx.log('warn', `${ctx.def.label} needs a live channel; the outcome is simulated.`);
    return { outputs: single('main', [{ json }]), response: json, simulated: simulatedFlag };
  };
}

const documentExtractorNode: NodeExecutor = async (ctx) => {
  const out: ExecutionItem[] = [];
  const items = inputItems(ctx);
  for (let i = 0; i < items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);
    const urls = cfg.is_array_file ? (Array.isArray(cfg.file_url) ? cfg.file_url : asString(cfg.file_url).split(',')) : [cfg.file_url];
    const list = urls.map((x) => asString(x).trim()).filter(Boolean);
    if (list.length === 0) throw new Error('File URL is required');
    for (const u of list) {
      const res = await sendHttp({ method: 'GET', url: u, responseFormat: 'text' });
      assertOk(res);
      const type = res.headers['content-type'] ?? '';
      if (!/text|json|xml|csv|markdown/.test(type)) {
        throw new Error(`Cannot extract text from "${type}" in test runs (only text-based files).`);
      }
      out.push({ json: { url: u, contentType: type, text: asString(res.body) }, pairedItem: { item: i } });
    }
  }
  return { outputs: single(nextKey(ctx), out) };
};

const legacyIf: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  inputItems(ctx).forEach((it, i) => {
    const ok = compare(asString(ctx.config.operator) || 'EQUAL_TO', ctx.resolveVar(ctx.config.field, i), ctx.resolve(ctx.config.value, i));
    route(buckets, ok ? 'out-0' : 'out-1', it);
  });
  return { outputs: buckets };
};

const legacySwitch: NodeExecutor = async (ctx) => {
  const buckets: Record<string, ExecutionItem[]> = {};
  const cases = asString(ctx.config.cases).split(',').map((c) => c.trim()).filter(Boolean);
  inputItems(ctx).forEach((it, i) => {
    const v = asString(ctx.resolveVar(ctx.config.field, i));
    const idx = cases.findIndex((c) => c.toLowerCase() === v.toLowerCase());
    route(buckets, `out-${idx >= 0 && idx < 2 ? idx : 2}`, it);
  });
  return { outputs: buckets };
};

const legacyLoop: NodeExecutor = async (ctx) => {
  const values = ctx.resolveVar(ctx.config.items, 0);
  if (!Array.isArray(values)) throw new Error('Items must resolve to a list');
  const max = toNumber(ctx.config.maxIterations) ?? 100;
  return { outputs: single(nextKey(ctx), toItems(values.slice(0, max))) };
};

const legacySetVariable: NodeExecutor = async (ctx) => {
  const name = asString(ctx.config.variableName);
  if (!name) throw new Error('Variable name is required');
  const value = ctx.resolve(ctx.config.value);
  setPath(ctx.vars, name, value);
  return { outputs: single(nextKey(ctx), inputItems(ctx).map((it) => ({ json: { ...it.json, [name]: value } }))) };
};

const logNote: NodeExecutor = async (ctx) => {
  const msg = asString(ctx.resolve(ctx.config.message));
  const level = asString(ctx.config.logLevel || 'info').toLowerCase();
  ctx.log(level === 'error' || level === 'warn' || level === 'debug' ? level : 'info', msg);
  return { outputs: single(nextKey(ctx), inputItems(ctx)) };
};

// ------------------------------------------------------------------
// Registry
// ------------------------------------------------------------------

const msgText = message('text', (c) => ({ text: c.question }));

export const EXECUTORS: Record<string, NodeExecutor> = {
  // Start
  start: passTrigger,
  'manual-trigger': manualTrigger,
  webhook: webhookTrigger,
  'mcp-server-trigger': passTrigger,
  'mcp-tool-trigger': mcpToolTrigger,
  schedule: async (ctx) => ({ outputs: single(nextKey(ctx), [{ json: { timestamp: new Date().toISOString(), ...(ctx.items[0]?.json ?? {}) } }]) }),

  // Call
  'answer-call': simulated(() => ({ call: { status: 'answered' } })),
  'end-call': terminal(() => ({ call: { status: 'ended' } }), true),

  // Engage / route
  'send-to-queue': terminal((_c, cfg) => ({ queued: true, teamId: cfg.teamId }), true),
  'add-to-campaign': simulated(),

  // Contact
  'get-contact-list': simulated(() => ({ contacts: [] })),
  'update-contact-list': simulated(),

  // Send message
  'text-message': msgText,
  card: choiceNode('card.choices', (cfg) => (cfg.card as Obj)?.choices),
  carousel: message('carousel', (c) => ({ cards: c.cards })),
  media: message('media', (c) => ({ mediaKind: c.mediaKind, caption: c.caption, link: c.link ?? (c.uploadedMediaData as Obj)?.link })),
  location: message('location', (c) => ({ name: c.addressName, address: c.address, latitude: c.latitude, longitude: c.longitude })),
  contact: message('contact', (c) => ({ name: c.formatted_name, phone: c.phone })),
  'voice-send-message': simulated((_ctx, cfg) => ({ message: { platform: cfg.platform, template: cfg.template, text: cfg.text } })),

  // Collect
  'collect-input': collectNode(() => 'source', 'add_slot'),
  'message-with-button': collectNode(() => FAIL_BRANCH_HANDLE_ID, 'slot'),

  // Logic
  condition: conditionNode,
  'multi-condition': multiConditionNode,
  'set-variables': setVariablesNode(false),
  'set-report-variables': setVariablesNode(true),
  'restore-session-variable': simulated(() => ({ restored: {} })),
  'business-hours': businessHoursNode,
  'time-validation': timeValidationNode,

  // Built-in tools
  'api-condition': apiCallNode('url'),
  'http-request': httpRequestNode,
  'respond-to-webhook': respondToWebhookNode,
  'send-and-wait': async (ctx) => {
    const reply = userReply(ctx);
    return { outputs: single(nextKey(ctx), [{ json: { data: reply, approved: !/^(no|reject|decline)/i.test(reply) } }]) };
  },
  sleep: sleepNode((c) => toNumber(c.seconds) ?? 0),
  'flow-transfer': terminal((_c, cfg) => ({ transfer: cfg.transferFlowType, flowId: cfg.flowId }), true),
  'audio-to-text': simulated((ctx, cfg) => {
    setSlot(ctx, cfg.slot, '');
    return { transcript: '' };
  }),
  code: codeNode,
  'link-generator': linkGeneratorNode,
  'end-message': terminal((_c, cfg) => ({ ended: true, parameters: kvToObject(cfg.parameters) })),

  // Loop
  'for-each': forEachNode,
  break: loopControl('break'),
  continue: loopControl('continue'),

  // Insights
  'export-html': exportNode('html'),
  'export-pdf': exportNode('pdf'),
  'export-markdown': exportNode('markdown'),

  // AI
  'smart-agent': smartAgentNode,
  'core-agent': coreAgentNode,
  'react-agent': reactAgentNode,
  'knowledge-base': simulated(() => ({ documents: [] })),
  'tool-definition': async (ctx) => {
    const p = (ctx.resolve(ctx.config).parameters as Obj) ?? {};
    const schema = parseJsonField(p.inputSchema, 'Input schema');
    return { outputs: single(nextKey(ctx), inputItems(ctx).map((it) => ({ json: { tool: p.toolName, description: p.description, inputSchema: schema, arguments: it.json } }))) };
  },
  'tool-return': terminal((ctx, cfg) => ({ result: cfg.question, variables: applyResponseSlot(ctx, cfg.responseSlot, cfg) })),
  'mcp-server': simulated((_c, cfg) => ({ tools: ((cfg.parameters as Obj)?.server as Obj)?.tools ?? [] })),
  skill: simulated(),
  memory: simulated(() => ({ memories: [] })),
  'intent-classifier': intentClassifierNode,
  'smart-assist': simulated(),
  'stream-pipe-group': passthrough,
  'sentence-buffer': sentenceBufferNode,
  'link-parser': linkParserNode,

  // Data processing
  'knowledge-retrieval': simulated((ctx, cfg) => {
    setSlot(ctx, cfg.outputVariable, []);
    return { query: (cfg.parameters as Obj)?.query, documents: [] };
  }),
  'retrieve-ocr': simulated(),
  'retrieve-short-code': simulated(),
  'retrieve-message-history': simulated(() => ({ messages: [] })),
  'document-processing': simulated(),
  'chect-and-create-project': simulated(),
  'create-temporary-ocr': simulated(),
  'get-temporary-ocr': simulated(),
  'move-to-project': simulated(),
  'delete-temporary-ocr': simulated(),
  'document-extractor': documentExtractorNode,

  // Listen
  'collect-speech-response': async (ctx) => {
    const reply = userReply(ctx);
    setSlot(ctx, ctx.config.slot, reply);
    return { outputs: single(nextKey(ctx), [{ json: { speech: reply } }]) };
  },
  'gather-dtmf': gatherNode('intents'),
  'gather-dynamic-dtmf': gatherNode('dynamic'),
  'gather-fix-dtmf': gatherNode('fixed'),

  // Transfer
  'simple-phone-transfer': terminal((_c, cfg) => ({ transferredTo: cfg.transferNumber }), true),
  'transfer-to-queue': async (ctx) => {
    const r = await simulated()(ctx);
    return { ...r, outputs: single('default-value', Object.values(r.outputs).flat()) };
  },

  // Voice
  'play-audio-file': message('audio', (c) => ({ fileName: c.playFileName, url: (c.audio as Obj)?.url })),
  'text-to-speak': message('speech', (c) => ({ text: c.question })),

  // MuleSoft
  mulesoft: apiCallNode('url'),
  'data-flow': apiCallNode('webhook'),

  // Guidewire
  'guide-wire-account': passthrough,
  'search-contact': simulated(() => ({ results: [] })),
  'get-contact-detail': simulated(),
  'search-account': simulated(() => ({ results: [] })),
  'search-policy': simulated(() => ({ results: [] })),
  'get-policy': simulated(),
  'search-claim': simulated(() => ({ results: [] })),
  'get-claim-detail': simulated(),
  'get-claim-detail-by-public-id': simulated(),
  'create-claim': simulated(),

  // Snowflake
  'snowflake-account': passthrough,
  'snowflake-query': simulated((ctx, cfg) => {
    applyAddToSlot(ctx, cfg.addToSlot, []);
    return { rows: [] };
  }),

  // Legacy
  'send-email': simulated(),
  'database-query': simulated(() => ({ rows: [] })),
  'set-variable': legacySetVariable,
  'if-condition': legacyIf,
  switch: legacySwitch,
  loop: legacyLoop,
  delay: sleepNode((c) => {
    const factor: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };
    return (toNumber(c.duration) ?? 0) * (factor[asString(c.unit)] ?? 1);
  }),
  'log-note': logNote,
};
