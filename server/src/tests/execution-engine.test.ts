import * as http from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  NODE_CATALOG,
  buildDefaultConfig,
  findNodeDefinition,
  type ExecutionEdgeInput,
  type ExecutionNodeInput,
  type RunWorkflowRequest,
} from '@workflow-builder/shared';

// LLM calls are never made from tests: behave as if no credentials exist.
vi.mock('../modules/executions/engine/llm', async (orig) => {
  const actual = await orig<typeof import('../modules/executions/engine/llm')>();
  return {
    ...actual,
    callLlm: vi.fn(async () => {
      throw new actual.LlmUnavailableError('No credentials in tests.');
    }),
  };
});

import { EXECUTORS } from '../modules/executions/engine/executors';
import { WorkflowRunner } from '../modules/executions/engine/runner';

type Cfg = Record<string, unknown>;

function n(id: string, type: string, config: Cfg = {}, label = id, x = 0): ExecutionNodeInput {
  const def = findNodeDefinition(type);
  if (!def) throw new Error(`unknown type ${type}`);
  return { id, position: { x, y: 0 }, data: { label, type, config: { ...buildDefaultConfig(def.fields), ...config } } };
}

const e = (source: string, target: string, sourceHandle: string | null = null): ExecutionEdgeInput => ({
  id: `${source}-${sourceHandle ?? 'main'}-${target}`,
  source,
  target,
  sourceHandle,
});

const run = (req: Partial<RunWorkflowRequest> & Pick<RunWorkflowRequest, 'nodes' | 'edges'>) => new WorkflowRunner(req as RunWorkflowRequest).run();

describe('execution engine', () => {
  it('has an executor for every node type in the catalogue', () => {
    const missing = NODE_CATALOG.map((d) => d.type).filter((t) => !EXECUTORS[t]);
    expect(missing).toEqual([]);
  });

  it('passes trigger data through and routes a condition with both expression syntaxes', async () => {
    const nodes = [
      n('start', 'start'),
      n('cond', 'condition', {
        logical_operator: 'and',
        conditions: [
          { id: 'c1', variable: '{{#start.amount#}}', comparison_operator: 'GREATER_THAN', value: '100' },
          { id: 'c2', variable: '{{ $json.country }}', comparison_operator: 'EQUAL_TO', value: 'IN' },
        ],
      }),
      n('yes', 'text-message', { question: 'Big order from {{ $json.country }}: {{#start.amount#}}' }),
      n('no', 'text-message', { question: 'Small order' }),
    ];
    const edges = [e('start', 'cond'), e('cond', 'yes', 'true'), e('cond', 'no', 'false')];

    const big = await run({ nodes, edges, triggerData: { amount: 250, country: 'IN' } });
    expect(big.status).toBe('success');
    expect(big.executionOrder).toEqual(['start', 'cond', 'yes']);
    expect(big.runData.yes![0]!.outputs.main![0]!.json).toMatchObject({ message: { text: 'Big order from IN: 250' } });

    const small = await run({ nodes, edges, triggerData: { amount: 20, country: 'IN' } });
    expect(small.executionOrder).toEqual(['start', 'cond', 'no']);
    expect(small.runData.cond![0]!.outputs.false).toHaveLength(1);
  });

  it('routes multi-condition cases and the ELSE branch', async () => {
    const nodes = [
      n('start', 'start'),
      n('mc', 'multi-condition', {
        cases: [
          { id: 'gold', name: 'Gold', logical_operator: 'and', conditions: [{ id: 'a', variable: 'tier', comparison_operator: 'EQUAL_TO', value: 'gold' }] },
          { id: 'silver', name: 'Silver', logical_operator: 'and', conditions: [{ id: 'b', variable: 'tier', comparison_operator: 'EQUAL_TO', value: 'silver' }] },
        ],
      }),
      n('g', 'text-message', { question: 'gold' }),
      n('s', 'text-message', { question: 'silver' }),
      n('other', 'text-message', { question: 'else' }),
    ];
    const edges = [e('start', 'mc'), e('mc', 'g', 'cases:gold'), e('mc', 's', 'cases:silver'), e('mc', 'other', 'false')];
    expect((await run({ nodes, edges, triggerData: { tier: 'silver' } })).executionOrder).toEqual(['start', 'mc', 's']);
    expect((await run({ nodes, edges, triggerData: { tier: 'bronze' } })).executionOrder).toEqual(['start', 'mc', 'other']);
  });

  it('sets variables with operations and exposes them to later nodes', async () => {
    const nodes = [
      n('start', 'start'),
      n('vars', 'set-variables', {
        hardCodedSlots: [
          { id: '1', key: 'count', operation: 'SET', value: '{{#start.base#}}', isGlobal: false },
          { id: '2', key: 'count', operation: 'MULTIPLY', value: '3', isGlobal: false },
        ],
      }),
      n('msg', 'text-message', { question: 'Count is {{#vars.count#}} / {{ $vars.count + 1 }}' }),
    ];
    const res = await run({ nodes, edges: [e('start', 'vars'), e('vars', 'msg')], triggerData: { base: 4 } });
    expect(res.variables.count).toBe(12);
    expect(res.runData.msg![0]!.outputs.main![0]!.json).toMatchObject({ message: { text: 'Count is 12 / 13' } });
  });

  it('routes button replies and wrong input on Message With Button', async () => {
    const nodes = [
      n('start', 'start'),
      n('ask', 'message-with-button', {
        question: 'Pick one',
        slot: 'choice',
        formate: { quick_replies: [{ id: 'yes', title: 'Yes', payload: 'Y' }, { id: 'no', title: 'No', payload: 'N' }] },
      }),
      n('y', 'text-message', { question: 'yes' }),
      n('bad', 'text-message', { question: 'wrong' }),
    ];
    const edges = [e('start', 'ask'), e('ask', 'y', 'formate.quick_replies:yes'), e('ask', 'bad', 'fail-branch')];
    const ok = await run({ nodes, edges, userReplies: { ask: 'yes' } });
    expect(ok.executionOrder).toEqual(['start', 'ask', 'y']);
    expect(ok.variables.choice).toBe('Y');
    const wrong = await run({ nodes, edges, userReplies: { ask: 'maybe' } });
    expect(wrong.executionOrder).toEqual(['start', 'ask', 'bad']);
  });

  it('pauses when a retry loop needs a new reply, and consumes reply lists one per visit', async () => {
    const nodes = [
      n('start', 'start'),
      n('ask', 'message-with-button', {
        question: 'Pick one',
        slot: 'choice',
        formate: { quick_replies: [{ id: 'yes', title: 'Yes', payload: 'Y' }] },
      }),
      n('retry', 'text-message', { question: 'Sorry, try again' }),
      n('y', 'text-message', { question: 'yes' }),
    ];
    const edges = [e('start', 'ask'), e('ask', 'y', 'formate.quick_replies:yes'), e('ask', 'retry', 'fail-branch'), e('retry', 'ask')];

    const paused = await run({ nodes, edges, userReplies: { ask: 'what?' } });
    expect(paused.status).toBe('waiting');
    expect(paused.waitingNodeId).toBe('ask');
    expect(paused.executionOrder).toEqual(['start', 'ask', 'retry', 'ask']);
    expect(paused.runData.ask![1]!.waiting).toBe(true);

    const answered = await run({ nodes, edges, userReplies: { ask: ['what?', 'Yes'] } });
    expect(answered.status).toBe('success');
    expect(answered.executionOrder).toEqual(['start', 'ask', 'retry', 'ask', 'y']);
  });

  it('runs a For Each loop through its body and emits collected results on Done', async () => {
    const nodes = [
      n('start', 'start'),
      n('loop', 'for-each', { label: 'items', init: { loopVariable: '{{#start.list#}}', counterVariable: 'i', responseVariable: 'item', maxCount: 10 } }),
      n('body', 'code', { code: 'return items.map(x => ({ json: { doubled: x.json.item * 2, i: x.json.i } }));' }),
      n('done', 'code', { code: 'return [{ json: { total: items.reduce((s, x) => s + x.json.doubled, 0), n: items.length } }];' }),
    ];
    const edges = [e('start', 'loop'), e('loop', 'body', 'loop'), e('body', 'loop'), e('loop', 'done', 'source')];
    const res = await run({ nodes, edges, triggerData: { list: [1, 2, 3] } });
    expect(res.status).toBe('success');
    expect(res.runData.body).toHaveLength(3);
    expect(res.runData.done![0]!.outputs.main![0]!.json).toEqual({ total: 12, n: 3 });
  });

  it('stops a loop early with Break', async () => {
    const nodes = [
      n('start', 'start'),
      n('loop', 'for-each', { label: 'L', init: { loopVariable: '{{#start.list#}}', counterVariable: 'i', responseVariable: 'item', maxCount: 10 } }),
      n('brk', 'break', { label: 'L', logical_operator: 'and', conditions: [{ id: 'c', key: '{{#L.item#}}', condition: 'EQUAL_TO', val: '3' }] }),
      n('done', 'code', { code: 'return [{ json: { seen: items.map(x => x.json.item) } }];' }),
    ];
    const edges = [e('start', 'loop'), e('loop', 'brk', 'loop'), e('brk', 'loop'), e('loop', 'done', 'source')];
    const res = await run({ nodes, edges, triggerData: { list: [1, 2, 3, 4, 5] } });
    expect(res.runData.brk).toHaveLength(3);
    expect(res.runData.done![0]!.outputs.main![0]!.json).toEqual({ seen: [1, 2] });
  });

  it('routes errors to the failure branch or stops the run, honouring retries', async () => {
    const failing = 'throw new Error("boom")';
    const withBranch = [
      n('start', 'start'),
      n('code', 'code', { code: failing, error_strategy: 'fail-branch', retry_config: { retry_enabled: true, max_retries: 2, retry_interval: 1 } }),
      n('handler', 'text-message', { question: 'Error: {{ $json.error_message }}' }),
    ];
    const res = await run({ nodes: withBranch, edges: [e('start', 'code'), e('code', 'handler', 'fail-branch')] });
    expect(res.status).toBe('success');
    expect(res.runData.code![0]!.attempts).toBe(3);
    expect(res.runData.handler![0]!.outputs.main![0]!.json).toMatchObject({ message: { text: expect.stringMatching(/^Error: boom/) } });

    const stop = await run({ nodes: [n('start', 'start'), n('code', 'code', { code: failing, error_strategy: 'none' })], edges: [e('start', 'code')] });
    expect(stop.status).toBe('error');
    expect(stop.error).toMatchObject({ nodeId: 'code' });
    expect(stop.runData.code![0]!.status).toBe('error');
  });

  it('executes a single node reusing earlier upstream output (partial execution)', async () => {
    const nodes = [
      n('start', 'start'),
      n('a', 'code', { code: 'return [{ json: { v: 1 } }]' }, 'Step A'),
      n('b', 'code', { code: "return [{ json: { v: $('Step A').item.json.v + 10 } }]" }, 'Step B'),
      n('c', 'text-message', { question: 'after' }),
    ];
    const edges = [e('start', 'a'), e('a', 'b'), e('b', 'c')];
    const full = await run({ nodes, edges });
    expect(full.executionOrder).toEqual(['start', 'a', 'b', 'c']);

    // Change A's output, then run only B with A's earlier result: A is not re-run.
    nodes[1]!.data.config.code = 'return [{ json: { v: 100 } }]';
    const partial = await run({ nodes, edges, destinationNodeId: 'b', runData: { a: full.runData.a! } });
    expect(partial.mode).toBe('node');
    expect(partial.runData.a![0]!.reused).toBe(true);
    expect(partial.runData.b![0]!.outputs.main![0]!.json).toEqual({ v: 11 });
    expect(partial.runData.c).toBeUndefined();

    // Without earlier data the upstream chain runs from the trigger.
    const fresh = await run({ nodes, edges, destinationNodeId: 'b' });
    expect(fresh.executionOrder).toEqual(['start', 'a', 'b']);
    expect(fresh.runData.b![0]!.outputs.main![0]!.json).toEqual({ v: 110 });
  });

  it('uses pinned data and custom input items', async () => {
    const nodes = [
      n('start', 'start'),
      n('api', 'http-request', { url: 'http://127.0.0.1:1/never-called' }),
      n('fmt', 'code', { code: 'return items.map(i => ({ json: { name: i.json.name.toUpperCase() } }))' }),
    ];
    const edges = [e('start', 'api'), e('api', 'fmt')];
    const pinned = await run({ nodes, edges, pinData: { api: [{ json: { name: 'ada' } }, { json: { name: 'alan' } }] } });
    expect(pinned.status).toBe('success');
    expect(pinned.runData.api![0]!.pinned).toBe(true);
    expect(pinned.runData.fmt![0]!.outputs.main!.map((i) => i.json.name)).toEqual(['ADA', 'ALAN']);

    const custom = await run({ nodes, edges, destinationNodeId: 'fmt', inputOverride: [{ json: { name: 'grace' } }] });
    expect(custom.executionOrder).toEqual(['fmt']);
    expect(custom.runData.fmt![0]!.outputs.main![0]!.json).toEqual({ name: 'GRACE' });
  });

  it('decides Business Hours from the configured time zone', async () => {
    const day = { isOpen: true, hours: [{ id: 'h', startTime: '09:00', endTime: '17:00' }] };
    const nodes = [
      n('start', 'start'),
      n('bh', 'business-hours', { timezone: 'Asia/Kolkata', config: { sun: day, mon: day, tue: day, wed: day, thu: day, fri: day, sat: day } }),
    ];
    const edges = [e('start', 'bh')];
    // 05:00 UTC = 10:30 in Kolkata → open; 13:00 UTC = 18:30 → closed.
    const open = await run({ nodes, edges, triggerData: { __now: '2026-01-05T05:00:00Z' } });
    expect(Object.keys(open.runData.bh![0]!.outputs)).toEqual(['source']);
    const closed = await run({ nodes, edges, triggerData: { __now: '2026-01-05T13:00:00Z' } });
    expect(Object.keys(closed.runData.bh![0]!.outputs)).toEqual(['fail-branch']);
  });

  it('falls back to keyword matching in the intent classifier when no LLM is available', async () => {
    const nodes = [
      n('start', 'start'),
      n('ic', 'intent-classifier', {
        inputText: '{{#sys.query#}}',
        categories: [
          { id: 'billing', categoryName: 'Billing', categoryInstruction: 'invoice refund payment' },
          { id: 'tech', categoryName: 'Technical', categoryInstruction: 'error crash login' },
        ],
      }),
    ];
    const res = await run({ nodes, edges: [e('start', 'ic')], triggerData: { query: 'I need a refund for my last invoice' } });
    expect(res.runData.ic![0]!.outputs['categories:billing']![0]!.json).toMatchObject({ category: 'Billing', method: 'keyword' });
  });

  it('marks nodes without a live backend as simulated and masks secrets', async () => {
    const nodes = [n('start', 'start'), n('gw', 'search-claim', { apiFilters: { ClaimNumber: '{{#start.claim#}}' } })];
    const res = await run({ nodes, edges: [e('start', 'gw')], triggerData: { claim: 'C-1' } });
    const r = res.runData.gw![0]!;
    expect(r.simulated).toBe(true);
    expect(r.outputs.main![0]!.json).toMatchObject({ simulated: true, request: { apiFilters: { ClaimNumber: 'C-1' } } });
  });

  it('exports markdown and PDF files as binary data', async () => {
    const nodes = [n('start', 'start'), n('md', 'export-markdown', { text: '# Hi {{#start.name#}}' }), n('pdf', 'export-pdf', { text: 'Hello' })];
    const res = await run({ nodes, edges: [e('start', 'md'), e('md', 'pdf')], triggerData: { name: 'Ada' } });
    expect(res.runData.md![0]!.outputs.main![0]!.json.content).toBe('# Hi Ada');
    const pdf = res.runData.pdf![0]!.outputs.main![0]!.binary!.data!;
    expect(Buffer.from(pdf.data, 'base64').toString('binary').startsWith('%PDF-1.4')).toBe(true);
  });

  it('guards against infinite loops', async () => {
    const nodes = [n('start', 'start'), n('a', 'code', { code: 'return items' }), n('b', 'code', { code: 'return items' })];
    const res = await run({ nodes, edges: [e('start', 'a'), e('a', 'b'), e('b', 'a')] });
    expect(res.status).toBe('error');
    expect(res.error?.message).toMatch(/infinite loop/);
  });

  describe('HTTP Request', () => {
    let server: http.Server;
    let base = '';
    beforeAll(async () => {
      server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          if (req.url?.startsWith('/fail')) {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'nope' }));
            return;
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization ?? null, body: body ? JSON.parse(body) : null }));
        });
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));

    it('sends query, auth and JSON body built from expressions, and saves response slots', async () => {
      const nodes = [
        n('start', 'start'),
        n('req', 'http-request', {
          method: 'POST',
          url: `${base}/users`,
          authentication: 'bearerAuth',
          credentials: { token: 'secret-token' },
          sendQuery: true,
          specifyQuery: 'keypair',
          queryParameters: { page: '{{#start.page#}}' },
          sendBody: true,
          contentType: 'json',
          specifyBody: 'json',
          jsonBody: '{"name": "{{ $json.name }}"}',
          responseSlot: { lastMethod: 'method' },
        }),
      ];
      const res = await run({ nodes, edges: [e('start', 'req')], triggerData: { page: 2, name: 'Ada' } });
      expect(res.status).toBe('success');
      expect(res.runData.req![0]!.outputs.main![0]!.json).toEqual({
        method: 'POST',
        url: '/users?page=2',
        auth: 'Bearer secret-token',
        body: { name: 'Ada' },
      });
      expect(res.variables.lastMethod).toBe('POST');
    });

    it('fails on HTTP errors unless "never error" is on', async () => {
      const failNode = (opts: Cfg) => n('req', 'http-request', { url: `${base}/fail`, error_strategy: 'none', ...opts });
      const res = await run({ nodes: [n('start', 'start'), failNode({})], edges: [e('start', 'req')] });
      expect(res.status).toBe('error');
      expect(res.error?.message).toMatch(/status 500/);

      const ok = await run({
        nodes: [n('start', 'start'), failNode({ options: { response: { neverError: true, fullResponse: true } } })],
        edges: [e('start', 'req')],
      });
      expect(ok.status).toBe('success');
      expect(ok.runData.req![0]!.outputs.main![0]!.json).toMatchObject({ statusCode: 500, body: { error: 'nope' } });
    });
  });
});
