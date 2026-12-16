import { describe, expect, it } from 'vitest';
import {
  NODE_CATALOG,
  NODE_CATEGORIES,
  buildDefaultConfig,
  buildListItem,
  findNodeDefinition,
  getOutputHandles,
  isFieldVisible,
  validateNodeConfig,
  type NodeFieldDefinition,
} from '@workflow-builder/shared';

const def = (type: string) => {
  const d = findNodeDefinition(type);
  if (!d) throw new Error(`missing ${type}`);
  return d;
};

describe('node catalog', () => {
  it('has unique types and known categories', () => {
    const types = NODE_CATALOG.map((n) => n.type);
    expect(new Set(types).size).toBe(types.length);
    const categories = new Set(NODE_CATEGORIES.map((c) => c.id));
    for (const n of NODE_CATALOG) expect(categories.has(n.category)).toBe(true);
  });

  it('includes every node supported by the reference engine', () => {
    const expected = [
      'start', 'manual-trigger', 'webhook', 'mcp-server-trigger', 'mcp-tool-trigger',
      'get-contact-list', 'update-contact-list', 'add-to-campaign', 'answer-call', 'end-call',
      'data-flow', 'mulesoft', 'api-condition', 'multi-condition', 'condition', 'time-validation', 'business-hours',
      'for-each', 'break', 'continue',
      'guide-wire-account', 'search-contact', 'get-contact-detail', 'search-account', 'search-policy', 'get-policy',
      'search-claim', 'get-claim-detail', 'get-claim-detail-by-public-id', 'create-claim',
      'snowflake-account', 'snowflake-query',
      'collect-speech-response', 'gather-dtmf', 'gather-dynamic-dtmf', 'gather-fix-dtmf',
      'voice-send-message', 'card', 'carousel', 'collect-input', 'contact', 'end-message', 'location', 'media',
      'message-with-button', 'send-to-queue', 'text-message', 'sleep',
      'export-html', 'export-pdf', 'export-markdown',
      'flow-transfer', 'simple-phone-transfer', 'transfer-to-queue',
      'smart-agent', 'react-agent', 'core-agent', 'knowledge-base', 'tool-definition', 'tool-return', 'mcp-server',
      'skill', 'memory', 'smart-assist', 'intent-classifier', 'stream-pipe-group', 'sentence-buffer', 'link-parser',
      'play-audio-file', 'audio-to-text', 'text-to-speak', 'code', 'http-request', 'respond-to-webhook', 'send-and-wait',
      'knowledge-retrieval', 'retrieve-short-code', 'retrieve-ocr', 'retrieve-message-history', 'create-temporary-ocr',
      'get-temporary-ocr', 'document-extractor', 'chect-and-create-project', 'move-to-project', 'delete-temporary-ocr',
      'document-processing', 'set-variables', 'restore-session-variable', 'set-report-variables', 'link-generator',
    ];
    const missing = expected.filter((t) => !findNodeDefinition(t));
    expect(missing).toEqual([]);
  });

  it('builds a default config for every node without throwing', () => {
    for (const n of NODE_CATALOG) {
      const cfg = buildDefaultConfig(n.fields);
      expect(typeof cfg).toBe('object');
      expect(() => getOutputHandles(n, cfg)).not.toThrow();
      expect(() => validateNodeConfig(n, cfg)).not.toThrow();
    }
  });
});

describe('validation', () => {
  it('reports required fields, including inside untouched groups', () => {
    const errors = validateNodeConfig(def('get-policy'), buildDefaultConfig(def('get-policy').fields));
    expect(errors).toContain('Filters: Policy Number is required.');
  });

  it('only validates visible fields', () => {
    const http = def('api-condition');
    const cfg: Record<string, unknown> = { ...buildDefaultConfig(http.fields), url: 'https://api.example.com' };
    expect(validateNodeConfig(http, cfg)).toEqual([]);

    cfg.authorization = { type: 'api-key', config: { type: 'bearer' } };
    expect(validateNodeConfig(http, cfg)).toContain('Authorization: Credentials: API Key is required.');
  });

  it('validates URLs but accepts variable references', () => {
    const http = def('api-condition');
    const base = buildDefaultConfig(http.fields);
    expect(validateNodeConfig(http, { ...base, url: 'not a url' })).toContain('Please enter a valid URL for URL.');
    expect(validateNodeConfig(http, { ...base, url: '{{#start.endpoint#}}' })).toEqual([]);
  });

  it('validates number ranges and list items', () => {
    expect(validateNodeConfig(def('sleep'), { seconds: 0 })).toContain('Duration (seconds) must be at least 1.');
    const btn = def('message-with-button');
    const errors = validateNodeConfig(btn, {
      question: 'Pick one',
      formate: { quick_replies: [{ id: 'a', title: '', payload: 'x' }] },
    });
    expect(errors).toContain('Buttons: Button 1: Label is required.');
  });

  it('enforces list minItems', () => {
    expect(validateNodeConfig(def('intent-classifier'), { inputText: 'hi', categories: [] })).toContain(
      'At least 1 category required.',
    );
  });

  it('validates JSON fields', () => {
    const cfg = buildDefaultConfig(def('respond-to-webhook').fields);
    cfg.respondWith = 'json';
    cfg.responseBody = '{ bad json';
    expect(validateNodeConfig(def('respond-to-webhook'), cfg)).toContain('Response Body must be valid JSON.');
  });
});

describe('conditional visibility', () => {
  const field: NodeFieldDefinition = {
    name: 'x',
    label: 'X',
    type: 'text',
    showWhen: [{ field: '/mode', equals: 'a' }, { field: 'enabled', equals: true }],
  };
  it('resolves sibling and root paths', () => {
    expect(isFieldVisible(field, { enabled: true }, { mode: 'a' })).toBe(true);
    expect(isFieldVisible(field, { enabled: false }, { mode: 'a' })).toBe(false);
    expect(isFieldVisible(field, { enabled: true }, { mode: 'b' })).toBe(false);
  });
});

describe('output handles', () => {
  it('creates one branch per button plus the wrong-input branch', () => {
    const btn = def('message-with-button');
    const handles = getOutputHandles(btn, {
      formate: { quick_replies: [{ id: 'y', title: 'Yes' }, { id: 'n', title: '' }] },
    });
    expect(handles.map((h) => [h.id, h.label])).toEqual([
      ['formate.quick_replies:y', 'Yes'],
      ['formate.quick_replies:n', 'Button 2'],
      ['fail-branch', 'Wrong Input'],
    ]);
  });

  it('adds a failure branch only when the strategy is fail-branch', () => {
    const code = def('code');
    expect(getOutputHandles(code, {}).map((h) => h.label)).toEqual(['Success', 'Failure']);
    expect(getOutputHandles(code, { error_strategy: 'none' }).map((h) => h.id)).toEqual([null]);
    const sleep = def('sleep');
    expect(getOutputHandles(sleep, { error_strategy: 'fail-branch' }).map((h) => h.id)).toEqual([null]);
  });

  it('filters card choices to reply buttons', () => {
    const handles = getOutputHandles(def('card'), {
      card: {
        choices: [
          { id: 'u', label: 'Site', select: 'url' },
          { id: 't', label: 'Reply', select: 'text' },
        ],
      },
    });
    expect(handles.map((h) => h.label)).toEqual(['Next', 'Reply']);
  });

  it('has no outputs for terminal nodes', () => {
    expect(getOutputHandles(def('end-call'), {})).toEqual([]);
    expect(getOutputHandles(def('send-to-queue'), {})).toEqual([]);
  });

  it('gives new list items unique ids', () => {
    const field = def('multi-condition').fields[0]!;
    const a = buildListItem(field);
    const b = buildListItem(field);
    expect(a.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });
});
