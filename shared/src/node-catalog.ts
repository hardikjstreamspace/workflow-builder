// ============================================================
// Node catalog — single source of truth for every node type.
// Served by the API (/node-types) and used by the editor.
// ============================================================

import type {
  FieldCondition,
  FieldType,
  NodeCategoryDefinition,
  NodeChannel,
  NodeFieldDefinition,
  NodeFieldOption,
  NodeTypeDefinition,
} from './node-schema';

// ------------------------------------------------------------
// Field builders
// ------------------------------------------------------------
type F = NodeFieldDefinition;
type O = Omit<Partial<F>, 'name' | 'label' | 'type'>;

const fld =
  (type: FieldType) =>
  (name: string, label: string, o: O = {}): F => ({ name, label, type, ...o });

const text = fld('text');
const textarea = fld('textarea');
const num = fld('number');
const select = fld('select');
const multi = fld('multiselect');
const sw = fld('switch');
const json = fld('json');
const code = fld('code');
const cron = fld('cron');
const kv = fld('keyvalue');
const time = fld('time');
const date = fld('date');
const datetime = fld('datetime');
const tags = fld('tags');
const notice = (name: string, label: string): F => ({ name, label, type: 'notice' });
const group = (name: string, label: string, fields: F[], o: O = {}): F => ({
  name,
  label,
  type: 'group',
  fields,
  ...o,
});
const list = (name: string, label: string, itemLabel: string, fields: F[], o: O = {}): F => ({
  name,
  label,
  type: 'list',
  itemLabel,
  fields,
  ...o,
});

const opts = (...values: Array<string | [string, string]>): NodeFieldOption[] =>
  values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v }));

const when = (field: string, equals: unknown): FieldCondition[] => [{ field, equals }];
const whenIn = (field: string, values: unknown[]): FieldCondition[] => [{ field, in: values }];

const VAR_HINT = 'Supports variables, e.g. {{#node.output#}}';

// ------------------------------------------------------------
// Reusable field sets
// ------------------------------------------------------------
const COMPARISON_OPERATORS = opts(
  ['EQUAL_TO', 'Equal to'],
  ['NOT_EQUAL', 'Not equal'],
  ['GREATER_THAN', 'Greater than'],
  ['LESS_THAN', 'Less than'],
  ['GREATER_THAN_OR_EQUAL_TO', 'Greater than or equal'],
  ['LESS_THAN_OR_EQUAL_TO', 'Less than or equal'],
  ['INCLUDES', 'Includes'],
  ['EXISTS', 'Exists'],
);

const logicalOperator = (upper = false): F =>
  select('logical_operator', 'Match', {
    defaultValue: upper ? 'AND' : 'and',
    options: upper ? opts(['AND', 'All conditions (AND)'], ['OR', 'Any condition (OR)']) : opts(['and', 'All conditions (AND)'], ['or', 'Any condition (OR)']),
  });

const conditionList = (name = 'conditions', minItems = 1): F =>
  list(
    name,
    'Conditions',
    'Condition',
    [
      text('variable', 'Variable', { required: true, placeholder: '{{#node.output#}}' }),
      select('comparison_operator', 'Operator', {
        required: true,
        defaultValue: 'EQUAL_TO',
        options: COMPARISON_OPERATORS,
      }),
      text('value', 'Value', { showWhen: [{ field: 'comparison_operator', notIn: ['EXISTS'] }] }),
    ],
    { minItems },
  );

/** Loop break/continue conditions (reference shape: key / condition / val). */
const loopConditionList = (): F =>
  list(
    'conditions',
    'Conditions',
    'Condition',
    [
      text('key', 'Variable', { required: true, placeholder: '{{#loop.item#}}' }),
      select('condition', 'Operator', {
        required: true,
        defaultValue: 'EQUAL_TO',
        options: COMPARISON_OPERATORS.filter((o) => !o.value.includes('_OR_EQUAL')),
      }),
      text('val', 'Value', { showWhen: [{ field: 'condition', notIn: ['EXISTS'] }] }),
    ],
  );

const eventGroup = (): F =>
  group(
    'event',
    'Event',
    [
      text('name', 'Event Name', { placeholder: 'event_name' }),
      text('time', 'Event Time', { placeholder: 'e.g. 5' }),
      text('timeout', 'Event Timeout', { placeholder: 'e.g. 30' }),
    ],
    { collapsed: true, description: 'Optional event emitted while this node runs' },
  );

const responseSlotKv = (label = 'Save Response To Variables'): F =>
  kv('responseSlot', label, { description: 'Response key → workflow variable' });

const addToSlot = (): F =>
  tags('addToSlot', 'Save Response To Variables', { description: 'Variables that receive the response' });

const filesFrom = (): F =>
  tags('inputBinaryNode', 'Files From', { description: 'Upstream node IDs whose files are passed in' });

const httpMethodSelect = (upperGet = false): F =>
  select('method', 'Method', {
    required: true,
    defaultValue: upperGet ? 'GET' : 'get',
    options: upperGet
      ? opts(['GET', 'GET'], ['post', 'POST'], ['put', 'PUT'], ['patch', 'PATCH'], ['delete', 'DELETE'], ['head', 'HEAD'])
      : opts(['get', 'GET'], ['post', 'POST'], ['put', 'PUT'], ['patch', 'PATCH'], ['delete', 'DELETE'], ['head', 'HEAD']),
  });

const bodyGroup = (): F =>
  group('body', 'Body', [
    select('type', 'Body Type', {
      defaultValue: 'none',
      options: opts(
        ['none', 'None'],
        ['form-data', 'Form Data'],
        ['x-www-form-urlencoded', 'x-www-form-urlencoded'],
        ['raw-text', 'Raw Text'],
        ['json', 'JSON'],
      ),
    }),
    kv('formData', 'Fields', { showWhen: whenIn('type', ['form-data', 'x-www-form-urlencoded']) }),
    json('json', 'JSON Body', { showWhen: when('type', 'json'), defaultValue: '{\n  \n}' }),
    textarea('data', 'Raw Body', { showWhen: when('type', 'raw-text') }),
  ]);

const authorizationGroup = (): F =>
  group('authorization', 'Authorization', [
    select('type', 'Authorization', {
      defaultValue: 'no-auth',
      options: opts(['no-auth', 'No Auth'], ['api-key', 'API Key']),
    }),
    group(
      'config',
      'Credentials',
      [
        select('type', 'Auth Type', {
          defaultValue: 'bearer',
          options: opts(['basic', 'Basic'], ['bearer', 'Bearer'], ['custom', 'Custom Header']),
        }),
        text('username', 'Username', { showWhen: when('type', 'basic'), required: true }),
        text('password', 'Password', { inputType: 'password', showWhen: when('type', 'basic'), required: true }),
        text('header', 'Header Name', { showWhen: when('type', 'custom'), required: true, placeholder: 'X-API-Key' }),
        text('api_key', 'API Key', {
          inputType: 'password',
          required: true,
          showWhen: whenIn('type', ['bearer', 'custom']),
        }),
      ],
      { showWhen: when('type', 'api-key') },
    ),
  ]);

const timeoutGroup = (full = true): F =>
  group(
    'timeout',
    'Timeouts (seconds)',
    full
      ? [
          num('connect', 'Connect', { defaultValue: 10, validation: { min: 1, max: 300 } }),
          num('read', 'Read', { defaultValue: 60, validation: { min: 1, max: 600 } }),
          num('write', 'Write', { defaultValue: 20, validation: { min: 1, max: 600 } }),
        ]
      : [num('connect', 'Connect', { defaultValue: 10, validation: { min: 1, max: 300 } })],
    { collapsed: true },
  );

/** Speak (TTS) or play (audio file) prompt used by voice nodes. */
const playbackFields = (): F[] => [
  select('playType', 'Prompt Type', {
    defaultValue: 'TTS',
    options: opts(['TTS', 'Speak a message'], ['VOICE FILE', 'Play a message']),
  }),
  textarea('question', 'Text To Be Said', { required: true, showWhen: when('playType', 'TTS'), description: VAR_HINT }),
  text('playFileName', 'Audio File', {
    required: true,
    placeholder: 'welcome.wav',
    showWhen: when('playType', 'VOICE FILE'),
  }),
  group('audio', 'Audio', [text('url', 'Audio URL', { inputType: 'url' })], {
    showWhen: when('playType', 'VOICE FILE'),
  }),
];

const dtmfValidateGroup = (withAllowedValues: boolean): F =>
  group('validate', 'Validation', [
    ...(withAllowedValues
      ? [
          group(
            'allowed_values',
            'Allowed Values',
            [
              select('type', 'Rule', {
                defaultValue: 'int',
                options: opts(['int', 'Number Range'], ['length', 'Length'], ['regex', 'Regex']),
              }),
              num('graterthen', 'Greater Than', { showWhen: whenIn('type', ['int', 'length']) }),
              num('lessthen', 'Less Than', { showWhen: whenIn('type', ['int', 'length']) }),
              text('regex', 'Regex Pattern', { required: true, placeholder: '^[0-9]{4}$', showWhen: when('type', 'regex') }),
            ],
            { showWhen: [{ field: '/isValidateText', equals: true }] },
          ),
        ]
      : []),
    group('on_failure', 'On Invalid Input', [
      num('retryCount', 'Retry Count', { defaultValue: 2, validation: { min: 0, max: 10 } }),
      textarea('say', 'Retry Message', { required: true, placeholder: 'Sorry, I did not get that. Please try again.' }),
    ]),
  ]);

const PROVIDERS = opts(
  ['openai', 'OpenAI'],
  ['anthropic', 'Anthropic'],
  ['azure-openai', 'Azure OpenAI'],
  ['google', 'Google'],
  ['bedrock', 'AWS Bedrock'],
  ['custom', 'Custom (OpenAI compatible)'],
);

const modelGroup = (): F =>
  group('model', 'Model', [
    select('provider', 'Provider', { required: true, defaultValue: 'openai', options: PROVIDERS }),
    text('model', 'Model', { required: true, placeholder: 'gpt-4o-mini' }),
    text('url', 'Base URL', { inputType: 'url', showWhen: when('provider', 'custom'), required: true }),
    text('token', 'API Token', { inputType: 'password', showWhen: when('provider', 'custom') }),
    num('temperature', 'Temperature', { defaultValue: 0.7, validation: { min: 0, max: 2 } }),
    num('maxTokens', 'Max Tokens', { defaultValue: 1024, validation: { min: 1, max: 200000 } }),
    num('topP', 'Top P', { defaultValue: 1, validation: { min: 0, max: 1 } }),
    num('presencePenalty', 'Presence Penalty', { defaultValue: 0, validation: { min: -2, max: 2 } }),
    num('frequencyPenalty', 'Frequency Penalty', { defaultValue: 0, validation: { min: -2, max: 2 } }),
    tags('stop', 'Stop Sequences'),
    num('seed', 'Seed'),
  ]);

const REASONING = opts(['default', 'Default'], ['none', 'None'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']);

const agentOutputGroup = (withStream = true): F =>
  group(
    'output',
    'Output',
    [
      ...(withStream ? [sw('streamOutput', 'Stream Output', { defaultValue: true })] : []),
      sw('streamReasoning', 'Stream Reasoning', { defaultValue: false }),
      select('reasoning', 'Reasoning Effort', { defaultValue: 'default', options: REASONING }),
    ],
    { collapsed: true },
  );

const toolCallingGroup = (): F =>
  group(
    'toolCalling',
    'Tool Calling',
    [
      sw('enabled', 'Enable Tool Calling', { defaultValue: true }),
      select('mode', 'Tool Choice', {
        defaultValue: 'auto',
        options: opts(['auto', 'Automatic'], ['none', 'Disabled'], ['required', 'Always']),
        showWhen: when('enabled', true),
      }),
      sw('parallelToolCalls', 'Parallel Tool Calls', { defaultValue: true, showWhen: when('enabled', true) }),
      num('allowedToolIteration', 'Max Tool Iterations', {
        defaultValue: 5,
        validation: { min: 1, max: 50 },
        showWhen: when('enabled', true),
      }),
    ],
    { collapsed: true },
  );

const structuredOutputGroup = (): F =>
  group(
    'structuredOutput',
    'Structured Output',
    [
      sw('enabled', 'Enable Structured Output', { defaultValue: false }),
      select('mode', 'Mode', {
        defaultValue: 'json_schema',
        options: opts(['json_schema', 'JSON Schema'], ['json_object', 'JSON Object']),
        showWhen: when('enabled', true),
      }),
      json('schema', 'JSON Schema', {
        required: true,
        defaultValue: '{\n  "type": "object",\n  "properties": {}\n}',
        showWhen: [
          { field: 'enabled', equals: true },
          { field: 'mode', equals: 'json_schema' },
        ],
      }),
    ],
    { collapsed: true },
  );

const promptLibraryGroup = (): F =>
  group(
    'prompt',
    'Prompt Library',
    [
      sw('enabled', 'Use Saved Prompt', { defaultValue: false }),
      text('prompt', 'Prompt ID', { required: true, showWhen: when('enabled', true) }),
    ],
    { collapsed: true },
  );

const waitForUserInputGroup = (): F =>
  group(
    'waitForUserInput',
    'Wait For User Input',
    [
      sw('enabled', 'Enable', { defaultValue: false }),
      text('trigger', 'Trigger', { showWhen: when('enabled', true) }),
      textarea('prompt', 'Prompt', { showWhen: when('enabled', true) }),
    ],
    { collapsed: true },
  );

const PUNCTUATION = opts(['.', '.'], ['?', '?'], ['!', '!'], [',', ','], [';', ';'], [':', ':'], ['\n', '\\n (Newline)']);

const knowledgeBaseFilterGroup = (): F =>
  group('knowledgeBase', 'Knowledge Base', [
    group('hubProjectsFilter', 'Source', [
      select('knowledgeSelectType', 'Select By', {
        defaultValue: 'project',
        options: opts(['project', 'Project'], ['module', 'Module'], ['document', 'Documents']),
      }),
      text('moduleId', 'Module ID', { required: true, showWhen: when('knowledgeSelectType', 'module') }),
      tags('claimIds', 'Project IDs', { required: true, showWhen: whenIn('knowledgeSelectType', ['project', 'module']) }),
      tags('documentIds', 'Document IDs', { required: true, showWhen: when('knowledgeSelectType', 'document') }),
      tags('pageIds', 'Page IDs'),
      tags('tags', 'Tags'),
    ]),
    num('topK', 'Top K', { defaultValue: 5, validation: { min: 1, max: 50 } }),
    num('scoreThreshold', 'Score Threshold', { defaultValue: 0.5, validation: { min: 0, max: 1 } }),
  ]);

const toolWhitelistGroup = (withDescription: boolean): F =>
  group(
    'toolWhitelist',
    'Tool Whitelist',
    [
      select('mode', 'Mode', { defaultValue: 'allowlist', options: opts(['allowlist', 'Allowlist'], ['denylist', 'Denylist']) }),
      list('tools', 'Tools', 'Tool', [
        text('toolName', 'Tool Name', { required: true }),
        sw('enabled', 'Enabled', { defaultValue: true }),
        text('aliasAs', 'Alias As'),
        ...(withDescription ? [textarea('description', 'Description', { rows: 2 })] : []),
        json('overrideInputSchema', 'Override Input Schema'),
      ]),
    ],
    { collapsed: true },
  );

const toolDiscoveryGroup = (): F =>
  group('toolDiscovery', 'Tool Discovery', [
    select('onDiscoveryFailure', 'On Discovery Failure', {
      defaultValue: 'error',
      options: opts(['error', 'Fail'], ['use_whitelist_only', 'Skip (Use Whitelist Only)']),
    }),
  ]);

const toolPresentationGroup = (): F =>
  group(
    'toolPresentation',
    'Tool Presentation',
    [
      sw('prefixToolNames', 'Prefix Tool Names', { defaultValue: false }),
      text('prefix', 'Prefix', { showWhen: when('prefixToolNames', true) }),
      sw('injectServerContextInDescription', 'Inject Server Context In Description', { defaultValue: false }),
    ],
    { collapsed: true },
  );

const tagListField = (): F =>
  list('tagList', 'Tags', 'Tag', [text('label', 'Label', { required: true }), text('value', 'Value', { required: true })], {
    description: 'Tags the agent can emit; each tag becomes an output branch',
  });

const categoriesField = (minItems = 0, defaultValue: unknown[] = []): F =>
  list(
    'categories',
    'Categories',
    'Category',
    [
      text('categoryName', 'Name', { required: true }),
      textarea('categoryInstruction', 'Instruction', { required: true, rows: 2 }),
    ],
    { minItems, defaultValue },
  );

const linkGenerationFields = (): F[] => [
  sw('enableLinkGeneration', 'Enable Link Generation', { defaultValue: false }),
  text('linkBasePath', 'Link Base Path', { required: true, showWhen: when('enableLinkGeneration', true) }),
  text('linkShortCode', 'Link Short Code', { required: true, showWhen: when('enableLinkGeneration', true) }),
];

const guidewireFilters = (fields: F[]): F => group('apiFilters', 'Filters', fields);

const guidewireResponse = (defaults: Record<string, string>): F =>
  kv('responseSlot', 'Save Response To Variables', {
    defaultValue: defaults,
    description: 'Response field → workflow variable',
  });

const httpOptionsGroup = (): F =>
  group(
    'options',
    'Options',
    [
      text('allowedOrigins', 'Allowed Origins (CORS)', { defaultValue: '*' }),
      text('binaryPropertyName', 'Field Name for Binary Data', { defaultValue: 'data' }),
      sw('ignoreBots', 'Ignore Bots', { defaultValue: false }),
      text('ipWhitelist', 'IP(s) Whitelist', { placeholder: '127.0.0.1, 10.0.0.0/8' }),
      sw('rawBody', 'Raw Body', { defaultValue: false, showWhen: [{ field: 'noResponseBody', truthy: false }] }),
      sw('noResponseBody', 'No Response Body', { defaultValue: false, showWhen: [{ field: 'rawBody', truthy: false }] }),
      text('responsePropertyName', 'Property Name', {
        defaultValue: 'data',
        showWhen: [
          { field: '/responseData', equals: 'firstEntryJson' },
          { field: '/responseMode', equals: 'lastNode' },
        ],
      }),
      select('responseCode', 'Response Code', {
        defaultValue: '200',
        options: opts(
          ['200', '200 OK'],
          ['201', '201 Created'],
          ['204', '204 No Content'],
          ['301', '301 Moved Permanently'],
          ['302', '302 Found'],
          ['304', '304 Not Modified'],
          ['400', '400 Bad Request'],
          ['401', '401 Unauthorized'],
          ['403', '403 Forbidden'],
          ['404', '404 Not Found'],
          ['customCode', 'Custom Code'],
        ),
        showWhen: [{ field: '/responseMode', notIn: ['responseNode'] }],
      }),
      num('customCode', 'Custom Code', { defaultValue: 200, validation: { min: 100, max: 599 }, showWhen: when('responseCode', 'customCode') }),
      text('responseContentType', 'Response Content-Type', { placeholder: 'application/json' }),
      textarea('responseData', 'Response Data', { showWhen: [{ field: '/responseMode', equals: 'onReceived' }] }),
      kv('responseHeaders', 'Response Headers'),
    ],
    { collapsed: true },
  );

const webhookAuthFields = (withOauth = false): F[] => [
  select('authentication', 'Authentication', {
    defaultValue: 'none',
    options: withOauth
      ? opts(['none', 'None'], ['bearerAuth', 'Bearer Auth'], ['headerAuth', 'Header Auth'], ['oauth', 'OAuth'])
      : opts(['none', 'None'], ['basicAuth', 'Basic Auth'], ['headerAuth', 'Header Auth'], ['jwtAuth', 'JWT Auth']),
  }),
  group(
    'credentials',
    'Credentials',
    [
      text('username', 'Username', { required: true, showWhen: [{ field: '/authentication', equals: 'basicAuth' }] }),
      text('password', 'Password', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'basicAuth' }] }),
      text('headerName', 'Header Name', { required: true, placeholder: 'X-Auth-Token', showWhen: [{ field: '/authentication', equals: 'headerAuth' }] }),
      text('headerValue', 'Header Value', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'headerAuth' }] }),
      text('token', 'Bearer Token', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'bearerAuth' }] }),
      text('jwtSecret', 'JWT Secret / Public Key', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'jwtAuth' }] }),
      text('clientId', 'Client ID', { required: true, showWhen: [{ field: '/authentication', equals: 'oauth' }] }),
      text('clientSecret', 'Client Secret', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'oauth' }] }),
      text('tokenUrl', 'Token URL', { inputType: 'url', required: true, showWhen: [{ field: '/authentication', equals: 'oauth' }] }),
    ],
    { showWhen: [{ field: 'authentication', notIn: ['none'] }] },
  ),
];

const HTTP_METHODS_UPPER = opts('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD');

const webhookMethodFields = (): F[] => [
  sw('multipleMethods', 'Allow Multiple HTTP Methods', { defaultValue: false }),
  select('httpMethod', 'HTTP Method', { defaultValue: 'GET', options: HTTP_METHODS_UPPER, showWhen: when('multipleMethods', false) }),
  multi('httpMethods', 'HTTP Methods', {
    defaultValue: ['GET', 'POST'],
    options: HTTP_METHODS_UPPER,
    required: true,
    showWhen: when('multipleMethods', true),
  }),
];

// ------------------------------------------------------------
// Categories
// ------------------------------------------------------------
export const NODE_CATEGORIES: NodeCategoryDefinition[] = [
  { id: 'start', label: 'Start & Triggers', color: '#10b981' },
  { id: 'engage-route', label: 'Engage & Route', color: '#0ea5e9' },
  { id: 'send-message', label: 'Send Message', color: '#3b82f6' },
  { id: 'collect', label: 'Collect', color: '#6366f1' },
  { id: 'logic', label: 'Logic', color: '#8b5cf6' },
  { id: 'built-in-tools', label: 'Built-in Tools', color: '#f59e0b' },
  { id: 'loop', label: 'Loop', color: '#a855f7' },
  { id: 'insights', label: 'Insights', color: '#14b8a6' },
  { id: 'ai', label: 'AI Capabilities', color: '#ec4899' },
  { id: 'data-processing', label: 'Data Processing', color: '#06b6d4' },
  { id: 'contact', label: 'Contact Actions', color: '#22c55e' },
  { id: 'call', label: 'Call', color: '#16a34a' },
  { id: 'listen', label: 'Listen', color: '#0891b2' },
  { id: 'transfer', label: 'Transfer', color: '#ea580c' },
  { id: 'voice', label: 'Voice & Audio', color: '#7c3aed' },
  { id: 'mulesoft', label: 'MuleSoft', color: '#00a0df' },
  { id: 'guidewire', label: 'Guidewire Actions', color: '#1d4ed8' },
  { id: 'snowflake', label: 'Snowflake', color: '#29b5e8' },
  { id: 'legacy', label: 'Legacy', color: '#64748b' },
];

const colorOf = (id: string): string => NODE_CATEGORIES.find((c) => c.id === id)?.color ?? '#64748b';

const BOTH: NodeChannel[] = ['message', 'voice'];
const MSG: NodeChannel[] = ['message'];
const VOICE: NodeChannel[] = ['voice'];

const FAIL_DEFAULT = { defaultStrategy: 'fail-branch' as const };
const NONE_DEFAULT = { defaultStrategy: 'none' as const };

type NodeInput = Omit<NodeTypeDefinition, 'color' | 'inputs' | 'outputs'> &
  Partial<Pick<NodeTypeDefinition, 'color' | 'inputs' | 'outputs'>>;

const node = (d: NodeInput): NodeTypeDefinition => ({
  inputs: 1,
  outputs: 1,
  errorHandling: NONE_DEFAULT,
  ...d,
  color: d.color ?? colorOf(d.category),
});

// ------------------------------------------------------------
// Node definitions
// ------------------------------------------------------------
export const NODE_CATALOG: NodeTypeDefinition[] = [
  // ======================= START & TRIGGERS =======================
  node({
    type: 'start',
    label: 'Start',
    description: 'Entry point of the conversation flow',
    icon: 'Flag',
    category: 'start',
    channels: BOTH,
    inputs: 0,
    errorHandling: false,
    fields: [],
  }),
  node({
    type: 'manual-trigger',
    label: 'Manual Trigger',
    description: 'Run the workflow on demand with typed input variables',
    icon: 'Play',
    category: 'start',
    channels: BOTH,
    inputs: 0,
    errorHandling: false,
    fields: [
      list('variables', 'Input Variables', 'Variable', [
        text('variable', 'Variable Name', {
          required: true,
          placeholder: 'customer_id',
          validation: { pattern: '^[a-zA-Z_][a-zA-Z0-9_]*$', message: 'Variable name must start with a letter or _ and contain only letters, numbers and _.' },
        }),
        text('label', 'Display Label'),
        select('type', 'Type', {
          defaultValue: 'text-input',
          options: opts(['text-input', 'Short Text'], ['paragraph', 'Paragraph'], ['select', 'Select'], ['number', 'Number'], ['file', 'File']),
        }),
        tags('options', 'Options', { required: true, showWhen: when('type', 'select') }),
        sw('required', 'Required', { defaultValue: false }),
      ]),
    ],
  }),
  node({
    type: 'webhook',
    label: 'Webhook',
    description: 'Start the workflow when an HTTP request is received',
    icon: 'Webhook',
    category: 'start',
    channels: BOTH,
    inputs: 0,
    errorHandling: false,
    fields: [
      ...webhookMethodFields(),
      text('path', 'Path', { required: true, placeholder: 'incoming/orders', description: 'Relative path the webhook listens on' }),
      ...webhookAuthFields(),
      select('responseMode', 'Respond', {
        defaultValue: 'onReceived',
        options: opts(
          ['onReceived', 'Immediately'],
          ['lastNode', 'When Last Node Finishes'],
          ['responseNode', "Using 'Respond to Webhook' Node"],
          ['streaming', 'Streaming'],
        ),
      }),
      {
        ...notice('webhookNotice', "Insert a 'Respond to Webhook' node to control when and how you respond."),
        showWhen: when('responseMode', 'responseNode'),
      },
      {
        ...notice('webhookStreamingNotice', 'Insert a node that supports streaming (e.g. AI Agent) and enable streaming to stream the response.'),
        showWhen: when('responseMode', 'streaming'),
      },
      select('responseData', 'Response Data', {
        defaultValue: 'firstEntryJson',
        options: opts(['allEntries', 'All Entries'], ['firstEntryJson', 'First Entry JSON'], ['firstEntryBinary', 'First Entry Binary'], ['noData', 'No Response Body']),
        showWhen: when('responseMode', 'lastNode'),
      }),
      text('responseBinaryPropertyName', 'Property Name', {
        defaultValue: 'data',
        required: true,
        showWhen: [
          { field: 'responseMode', equals: 'lastNode' },
          { field: 'responseData', equals: 'firstEntryBinary' },
        ],
      }),
      httpOptionsGroup(),
    ],
  }),
  node({
    type: 'mcp-server-trigger',
    label: 'MCP Server Trigger',
    description: 'Expose connected tools as an MCP server endpoint',
    icon: 'ServerCog',
    category: 'start',
    channels: BOTH,
    inputs: 0,
    errorHandling: false,
    fields: [
      ...webhookAuthFields(true),
      text('path', 'Path', { required: true, placeholder: 'mcp/my-server' }),
    ],
  }),
  node({
    type: 'mcp-tool-trigger',
    label: 'MCP Tool Trigger',
    description: 'Entry point executed when an MCP client calls this tool',
    icon: 'PlugZap',
    category: 'start',
    channels: BOTH,
    inputs: 0,
    errorHandling: false,
    fields: [
      ...toolDefinitionFields(),
    ],
  }),
  node({
    type: 'answer-call',
    label: 'Answer Call',
    description: 'Answer the incoming phone call',
    icon: 'PhoneIncoming',
    category: 'call',
    channels: VOICE,
    errorHandling: false,
    fields: [],
  }),
  node({
    type: 'end-call',
    label: 'End Call',
    description: 'Hang up the active phone call',
    icon: 'PhoneOff',
    category: 'call',
    channels: VOICE,
    outputs: 0,
    errorHandling: false,
    fields: [],
  }),

  // ======================= ENGAGE & ROUTE =======================
  node({
    type: 'send-to-queue',
    label: 'Human Handoff',
    description: 'Hand the conversation over to a live agent team',
    icon: 'Headset',
    category: 'engage-route',
    channels: MSG,
    outputs: 0,
    errorHandling: false,
    fields: [text('teamId', 'Team', { required: true, placeholder: 'Team ID' })],
  }),
  node({
    type: 'add-to-campaign',
    label: 'Hybrid Engage',
    description: 'Add the contact to an outbound campaign list',
    icon: 'Megaphone',
    category: 'engage-route',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      text('listId', 'Contact List', { required: true, placeholder: 'Campaign contact list ID' }),
      datetime('schedule_timestamp', 'Schedule Timestamp', { required: true }),
      list('fields', 'Contact Details', 'Contact Detail', [
        text('key', 'Key', { required: true, placeholder: 'phone' }),
        text('value', 'Value', { required: true, placeholder: '{{#start.phone#}}' }),
      ], { minItems: 1, defaultValue: [{ key: '', value: '' }] }),
    ],
  }),

  // ======================= CONTACT =======================
  node({
    type: 'get-contact-list',
    label: 'Fetch Contact',
    description: 'Look up a contact from a contact list',
    icon: 'UserSearch',
    category: 'contact',
    channels: BOTH,
    fields: [text('listId', 'Contact List', { required: true, placeholder: 'Contact list ID' })],
  }),
  node({
    type: 'update-contact-list',
    label: 'Modify Contact',
    description: 'Create or update a contact in a contact list',
    icon: 'UserPen',
    category: 'contact',
    channels: BOTH,
    fields: [
      text('listId', 'Contact List', { required: true, placeholder: 'Contact list ID' }),
      list('fields', 'Contact Details', 'Contact Detail', [
        text('key', 'Key', { required: true }),
        text('value', 'Value', { required: true }),
      ], { minItems: 1, defaultValue: [{ key: '', value: '' }] }),
    ],
  }),

  // ======================= SEND MESSAGE =======================
  node({
    type: 'text-message',
    label: 'Send Text Message',
    description: 'Send a text message to the user',
    icon: 'MessageSquareText',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    fields: [
      textarea('question', 'Message', { required: true, rows: 5, description: VAR_HINT }),
      sw('skipTagParsing', 'Skip Tag Parsing', { defaultValue: false, description: 'Send the text as-is without parsing markup tags' }),
    ],
  }),
  node({
    type: 'card',
    label: 'Card',
    description: 'Send a rich card with media and action buttons',
    icon: 'CreditCard',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    outputHandles: [
      { id: 'source', label: 'Next' },
      { list: 'card.choices', labelKey: 'label', fallbackLabel: 'Choice {n}', filter: { key: 'select', equals: 'text' } },
    ],
    fields: [
      group('card', 'Card', [
        text('title', 'Title', { required: true }),
        textarea('description', 'Description', { required: true, rows: 3 }),
        select('mediaOptionSelected', 'Media', {
          defaultValue: 'insert_url',
          options: opts(['insert_url', 'Insert URL'], ['upload_media', 'Upload Media']),
        }),
        text('link', 'Media URL', { inputType: 'url', required: true, showWhen: when('mediaOptionSelected', 'insert_url') }),
        text('fileName', 'Uploaded File Name', { required: true, showWhen: when('mediaOptionSelected', 'upload_media') }),
        list('choices', 'Choices', 'Choice', [
          text('label', 'Button Label', { required: true }),
          select('select', 'Action', { defaultValue: 'url', options: opts(['url', 'Open URL'], ['text', 'Reply Text']) }),
          text('url', 'URL', { inputType: 'url', required: true, showWhen: when('select', 'url') }),
          text('text', 'Text', { required: true, showWhen: when('select', 'text') }),
        ], { maxItems: 3 }),
      ]),
    ],
  }),
  node({
    type: 'carousel',
    label: 'Carousel',
    description: 'Send a horizontally scrollable set of cards',
    icon: 'GalleryHorizontal',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    fields: [
      list('cards', 'Cards', 'Carousel', [
        text('title', 'Title', { required: true }),
        textarea('description', 'Description', { required: true, rows: 2 }),
        select('mediaOptionSelected', 'Media', {
          defaultValue: 'insert_url',
          options: opts(['insert_url', 'Insert URL'], ['upload_media', 'Upload Media']),
        }),
        text('link', 'Media URL', { inputType: 'url', required: true, showWhen: when('mediaOptionSelected', 'insert_url') }),
        text('fileName', 'Uploaded File Name', { required: true, showWhen: when('mediaOptionSelected', 'upload_media') }),
        list('choices', 'Choices', 'Choice', [
          text('label', 'Button Label', { required: true }),
          select('select', 'Action', { defaultValue: 'url', options: opts(['url', 'Open URL'], ['text', 'Reply Text']) }),
          text('url', 'URL', { inputType: 'url', required: true, showWhen: when('select', 'url') }),
          text('text', 'Text', { required: true, showWhen: when('select', 'text') }),
        ], { maxItems: 3 }),
      ], { minItems: 1, maxItems: 10, defaultValue: [{ title: '', description: '', mediaOptionSelected: 'insert_url', choices: [] }] }),
    ],
  }),
  node({
    type: 'media',
    label: 'Media',
    description: 'Send an image, video, audio clip or document',
    icon: 'Image',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    fields: [
      select('mediaKind', 'Media Type', {
        defaultValue: 'image',
        options: opts(['image', 'Image'], ['video', 'Video'], ['audio', 'Audio'], ['document', 'Document']),
      }),
      textarea('caption', 'Caption', { required: true, rows: 2 }),
      select('mediaOptionSelected', 'Source', {
        defaultValue: 'insert_url',
        options: opts(['insert_url', 'Insert URL'], ['upload_media', 'Upload Media']),
      }),
      text('link', 'Media URL', { inputType: 'url', required: true, showWhen: when('mediaOptionSelected', 'insert_url') }),
      group('uploadedMediaData', 'Uploaded Media', [
        text('fileName', 'File Name', { required: true }),
        text('link', 'File URL', { inputType: 'url' }),
      ], { showWhen: when('mediaOptionSelected', 'upload_media') }),
      filesFrom(),
    ],
  }),
  node({
    type: 'location',
    label: 'Location',
    description: 'Send a map location pin',
    icon: 'MapPin',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    fields: [
      text('addressName', 'Location Name', { required: true }),
      textarea('address', 'Full Address', { required: true, rows: 2 }),
      text('latitude', 'Latitude', { required: true, placeholder: '19.0760', validation: { pattern: '^(\\{\\{.*\\}\\}|-?([0-8]?\\d(\\.\\d+)?|90(\\.0+)?))$', message: 'Latitude must be between -90 and 90.' } }),
      text('longitude', 'Longitude', { required: true, placeholder: '72.8777', validation: { pattern: '^(\\{\\{.*\\}\\}|-?((1[0-7]\\d|\\d?\\d)(\\.\\d+)?|180(\\.0+)?))$', message: 'Longitude must be between -180 and 180.' } }),
    ],
  }),
  node({
    type: 'contact',
    label: 'Contact',
    description: 'Send a contact card',
    icon: 'Contact',
    category: 'send-message',
    channels: MSG,
    errorHandling: false,
    fields: [
      text('formatted_name', 'Name', { required: true }),
      text('phone', 'Phone', { required: true, inputType: 'tel', placeholder: '+1 555 0100' }),
    ],
  }),
  node({
    type: 'voice-send-message',
    label: 'Send Message',
    description: 'Send a templated message (SMS / WhatsApp) through a provider',
    icon: 'Send',
    category: 'send-message',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      select('platform', 'Platform', { defaultValue: 'sms', options: opts(['sms', 'SMS'], ['whatsapp', 'WhatsApp']) }),
      text('provider', 'Provider', { required: true, placeholder: 'Provider ID' }),
      text('template', 'Template', { required: true, placeholder: 'Template ID' }),
      textarea('text', 'Message Text', { required: true, rows: 4, description: VAR_HINT }),
    ],
  }),

  // ======================= COLLECT =======================
  node({
    type: 'collect-input',
    label: 'Get User Input',
    description: 'Wait for the user to reply and store the answer',
    icon: 'TextCursorInput',
    category: 'collect',
    channels: MSG,
    errorHandling: false,
    outputHandles: [
      { id: 'source', label: 'Text' },
      { list: 'formate.quick_replies', labelKey: 'title', fallbackLabel: 'Quick Reply {n}' },
    ],
    fields: [
      textarea('question', 'Prompt Message', { rows: 3, description: 'Optional message sent before waiting for input' }),
      text('add_slot', 'Save Answer To Variable', { required: true, placeholder: 'user_answer' }),
      group('formate', 'Quick Replies', [
        list('quick_replies', 'Quick Replies', 'Quick Reply', [
          text('title', 'Title', { required: true }),
          text('payload', 'Payload'),
        ], { maxItems: 10 }),
      ], { collapsed: true }),
    ],
  }),
  node({
    type: 'message-with-button',
    label: 'Message With Buttons',
    description: 'Ask a question with buttons; each button is a branch',
    icon: 'MousePointerClick',
    category: 'collect',
    channels: MSG,
    errorHandling: false,
    outputHandles: [
      { list: 'formate.quick_replies', labelKey: 'title', fallbackLabel: 'Button {n}' },
      { id: 'fail-branch', label: 'Wrong Input', variant: 'error' },
    ],
    fields: [
      textarea('question', 'Message Text', { required: true, rows: 3, description: VAR_HINT }),
      text('slot', 'Save Selection To Variable', { placeholder: 'selected_option' }),
      group('formate', 'Buttons', [
        list('quick_replies', 'Buttons', 'Button', [
          text('title', 'Label', { required: true }),
          text('payload', 'Value', { required: true }),
        ], { minItems: 1, maxItems: 10, defaultValue: [{ title: 'Yes', payload: 'yes' }, { title: 'No', payload: 'no' }] }),
      ]),
    ],
  }),

  // ======================= LOGIC =======================
  node({
    type: 'condition',
    label: 'Condition',
    description: 'Branch to True or False based on conditions',
    icon: 'GitBranch',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    outputHandles: [
      { id: 'true', label: 'True' },
      { id: 'false', label: 'False', variant: 'error' },
    ],
    fields: [logicalOperator(), conditionList()],
  }),
  node({
    type: 'multi-condition',
    label: 'Multi Condition',
    description: 'IF / ELIF / ELSE branching with multiple cases',
    icon: 'GitFork',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    outputHandles: [
      { list: 'cases', labelKey: 'name', fallbackLabel: 'Case {n}' },
      { id: 'false', label: 'ELSE' },
    ],
    fields: [
      list('cases', 'Cases', 'Case', [
        text('name', 'Case Name', { placeholder: 'IF' }),
        logicalOperator(),
        conditionList(),
      ], { minItems: 1, defaultValue: [{ name: 'IF', logical_operator: 'and', conditions: [] }] }),
    ],
  }),
  node({
    type: 'set-variables',
    label: 'Variables',
    description: 'Set, update or clear workflow variables',
    icon: 'Variable',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    fields: [
      list('hardCodedSlots', 'Variables', 'Variable', [
        text('key', 'Variable', { required: true }),
        select('operation', 'Operation', {
          defaultValue: 'SET',
          options: opts('SET', 'ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE'),
        }),
        text('value', 'Value', { description: VAR_HINT }),
        sw('isGlobal', 'Global Variable', { defaultValue: false }),
      ], { minItems: 1, defaultValue: [{ key: '', operation: 'SET', value: '', isGlobal: false }] }),
    ],
  }),
  node({
    type: 'restore-session-variable',
    label: 'Restore Session Variable',
    description: 'Restore variables saved in a previous session',
    icon: 'History',
    category: 'logic',
    channels: BOTH,
    fields: [
      text('sessionId', 'Session ID', { required: true, description: VAR_HINT }),
      tags('responseSlot', 'Variables To Restore', { description: 'Leave empty to restore all variables' }),
    ],
  }),
  node({
    type: 'set-report-variables',
    label: 'Report Variables',
    description: 'Set variables recorded in conversation reports',
    icon: 'ChartColumn',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    fields: [
      list('hardCodedSlots', 'Report Variables', 'Variable', [
        text('key', 'Variable', { required: true }),
        select('operation', 'Operation', { defaultValue: 'SET', options: opts('SET', 'ADD', 'SUBTRACT', 'MULTIPLY', 'DIVIDE') }),
        text('value', 'Value'),
      ], { minItems: 1, defaultValue: [{ key: '', operation: 'SET', value: '' }] }),
    ],
  }),
  node({
    type: 'business-hours',
    label: 'Business Hours',
    description: 'Branch depending on whether the business is open',
    icon: 'CalendarClock',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    outputHandles: [
      { id: 'source', label: 'Open' },
      { id: 'fail-branch', label: 'Closed', variant: 'error' },
    ],
    fields: [
      text('timezone', 'Timezone', { defaultValue: 'UTC', placeholder: 'Asia/Kolkata' }),
      group('config', 'Weekly Schedule', (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const).map((day) =>
        group(day, day.toUpperCase(), [
          sw('isOpen', 'Open', { defaultValue: day !== 'sun' && day !== 'sat' }),
          list('hours', 'Hours', 'Slot', [
            time('startTime', 'Start', { required: true, defaultValue: '09:00' }),
            time('endTime', 'End', { required: true, defaultValue: '17:00' }),
          ], {
            showWhen: when('isOpen', true),
            minItems: 1,
            defaultValue: [{ startTime: '09:00', endTime: '17:00' }],
          }),
        ], { collapsed: true }),
      )),
    ],
  }),

  // ======================= BUILT-IN TOOLS =======================
  node({
    type: 'api-condition',
    label: 'HTTP Request',
    description: 'Call a REST API and map the response into variables',
    icon: 'Globe',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      httpMethodSelect(true),
      text('url', 'URL', { required: true, inputType: 'url', placeholder: 'https://api.example.com/v1/resource', description: VAR_HINT }),
      authorizationGroup(),
      kv('headers', 'Headers'),
      kv('params', 'Query Params'),
      bodyGroup(),
      timeoutGroup(),
      list('responseSlot', 'Save Response To Variables', 'Mapping', [
        text('key', 'Response Path', { required: true, placeholder: 'data.items[0].id' }),
        text('value', 'Variable', { required: true, placeholder: 'item_id' }),
      ]),
      eventGroup(),
    ],
  }),
  node({
    type: 'http-request',
    label: 'Web Request',
    description: 'Advanced HTTP client: auth, query, headers, body, pagination',
    icon: 'Network',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      select('method', 'Method', { defaultValue: 'GET', options: opts('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS') }),
      text('url', 'URL', { required: true, inputType: 'url', placeholder: 'https://api.example.com', description: VAR_HINT }),
      select('authentication', 'Authentication', {
        defaultValue: 'none',
        options: opts(['none', 'None'], ['basicAuth', 'Basic Auth'], ['bearerAuth', 'Bearer Token'], ['headerAuth', 'Header Auth']),
      }),
      group('credentials', 'Credentials', [
        text('username', 'Username', { required: true, showWhen: [{ field: '/authentication', equals: 'basicAuth' }] }),
        text('password', 'Password', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'basicAuth' }] }),
        text('token', 'Token', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'bearerAuth' }] }),
        text('headerName', 'Header Name', { required: true, showWhen: [{ field: '/authentication', equals: 'headerAuth' }] }),
        text('headerValue', 'Header Value', { inputType: 'password', required: true, showWhen: [{ field: '/authentication', equals: 'headerAuth' }] }),
      ], { showWhen: [{ field: 'authentication', notIn: ['none'] }] }),
      sw('sendQuery', 'Send Query Parameters', { defaultValue: false }),
      select('specifyQuery', 'Specify Query Parameters', { defaultValue: 'keypair', options: opts(['keypair', 'Using Fields Below'], ['json', 'Using JSON']), showWhen: when('sendQuery', true) }),
      kv('queryParameters', 'Query Parameters', { showWhen: [{ field: 'sendQuery', equals: true }, { field: 'specifyQuery', equals: 'keypair' }] }),
      json('jsonQuery', 'Query JSON', { required: true, showWhen: [{ field: 'sendQuery', equals: true }, { field: 'specifyQuery', equals: 'json' }] }),
      sw('sendHeaders', 'Send Headers', { defaultValue: false }),
      select('specifyHeaders', 'Specify Headers', { defaultValue: 'keypair', options: opts(['keypair', 'Using Fields Below'], ['json', 'Using JSON']), showWhen: when('sendHeaders', true) }),
      kv('headerParameters', 'Headers', { showWhen: [{ field: 'sendHeaders', equals: true }, { field: 'specifyHeaders', equals: 'keypair' }] }),
      json('jsonHeaders', 'Headers JSON', { required: true, showWhen: [{ field: 'sendHeaders', equals: true }, { field: 'specifyHeaders', equals: 'json' }] }),
      sw('sendBody', 'Send Body', { defaultValue: false }),
      select('contentType', 'Body Content Type', {
        defaultValue: 'json',
        options: opts(['json', 'JSON'], ['form-urlencoded', 'Form Urlencoded'], ['multipart-form-data', 'Form-Data'], ['binaryData', 'n8n Binary File'], ['raw', 'Raw']),
        showWhen: when('sendBody', true),
      }),
      select('specifyBody', 'Specify Body', {
        defaultValue: 'keypair',
        options: opts(['keypair', 'Using Fields Below'], ['json', 'Using JSON']),
        showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', in: ['json', 'form-urlencoded'] }],
      }),
      kv('bodyParameters', 'Body Parameters', {
        showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', in: ['json', 'form-urlencoded', 'multipart-form-data'] }, { field: 'specifyBody', notIn: ['json'] }],
      }),
      json('jsonBody', 'Body JSON', { required: true, showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', equals: 'json' }, { field: 'specifyBody', equals: 'json' }] }),
      text('inputDataFieldName', 'Input Data Field Name', { required: true, showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', equals: 'binaryData' }] }),
      text('rawContentType', 'Content Type', { required: true, placeholder: 'text/plain', showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', equals: 'raw' }] }),
      textarea('body', 'Body', { showWhen: [{ field: 'sendBody', equals: true }, { field: 'contentType', equals: 'raw' }] }),
      group('options', 'Options', [
        sw('allowUnauthorizedCerts', 'Ignore SSL Issues (Insecure)', { defaultValue: false }),
        select('queryParameterArrays', 'Array Format in Query Parameters', {
          defaultValue: 'brackets',
          options: opts(['repeat', 'No Brackets'], ['brackets', 'Brackets Only'], ['indices', 'Brackets with Indices']),
          showWhen: [{ field: '/sendQuery', equals: true }],
        }),
        sw('lowercaseHeaders', 'Lowercase Headers', { defaultValue: true }),
        group('batching', 'Batching', [
          num('batchSize', 'Items per Batch', { defaultValue: 50, validation: { min: 1 } }),
          num('batchInterval', 'Batch Interval (ms)', { defaultValue: 1000, validation: { min: 0 } }),
        ], { collapsed: true }),
        group('redirect', 'Redirects', [
          sw('followRedirects', 'Follow Redirects', { defaultValue: true }),
          num('maxRedirects', 'Max Redirects', { defaultValue: 21, validation: { min: 0 }, showWhen: when('followRedirects', true) }),
        ], { collapsed: true }),
        group('response', 'Response', [
          sw('fullResponse', 'Include Response Headers and Status', { defaultValue: false }),
          sw('neverError', 'Never Error', { defaultValue: false }),
          select('responseFormat', 'Response Format', { defaultValue: 'autodetect', options: opts(['autodetect', 'Autodetect'], ['file', 'File'], ['json', 'JSON'], ['text', 'Text']) }),
          text('outputPropertyName', 'Put Output in Field', { defaultValue: 'data', required: true, showWhen: whenIn('responseFormat', ['file', 'text']) }),
        ], { collapsed: true }),
        group('pagination', 'Pagination', [
          select('paginationMode', 'Pagination Mode', {
            defaultValue: 'off',
            options: opts(['off', 'Off'], ['updateAParameterInEachRequest', 'Update a Parameter in Each Request'], ['responseContainsNextURL', 'Response Contains Next URL']),
          }),
          text('nextURL', 'Next URL', { required: true, showWhen: when('paginationMode', 'responseContainsNextURL') }),
          list('parameters', 'Parameters', 'Parameter', [
            select('type', 'Type', { defaultValue: 'qs', options: opts(['qs', 'Query'], ['body', 'Body'], ['headers', 'Header']) }),
            text('name', 'Name', { required: true }),
            text('value', 'Value', { required: true }),
          ], { showWhen: when('paginationMode', 'updateAParameterInEachRequest') }),
          select('paginationCompleteWhen', 'Pagination Complete When', {
            defaultValue: 'responseIsEmpty',
            options: opts(['responseIsEmpty', 'Response Is Empty'], ['receiveSpecificStatusCodes', 'Receive Specific Status Codes'], ['other', 'Other']),
            showWhen: [{ field: 'paginationMode', notIn: ['off'] }],
          }),
          text('statusCodesWhenComplete', 'Status Code(s) when Complete', { required: true, placeholder: '404, 204', showWhen: when('paginationCompleteWhen', 'receiveSpecificStatusCodes') }),
          text('completeExpression', 'Complete Expression', { required: true, showWhen: when('paginationCompleteWhen', 'other') }),
          sw('limitPagesFetched', 'Limit Pages Fetched', { defaultValue: false, showWhen: [{ field: 'paginationMode', notIn: ['off'] }] }),
          num('maxRequests', 'Max Pages', { defaultValue: 100, validation: { min: 1 }, showWhen: when('limitPagesFetched', true) }),
          num('requestInterval', 'Interval Between Requests (ms)', { defaultValue: 0, validation: { min: 0 }, showWhen: [{ field: 'paginationMode', notIn: ['off'] }] }),
        ], { collapsed: true }),
        text('proxy', 'Proxy', { placeholder: 'http://proxy:8080' }),
        num('timeout', 'Timeout (ms)', { defaultValue: 10000, validation: { min: 1 } }),
        sw('sendCredentialsOnCrossOriginRedirect', 'Send Credentials on Cross-Origin Redirect', { defaultValue: false }),
      ], { collapsed: true }),
      responseSlotKv(),
      filesFrom(),
      notice('infoMessage', "You can view the raw requests this node makes in your browser's developer console."),
    ],
  }),
  node({
    type: 'respond-to-webhook',
    label: 'Respond to Webhook',
    description: 'Return a response to the caller of the Webhook trigger',
    icon: 'Reply',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    outputHandles: [{ id: 'source', label: 'Next' }],
    fields: [
      notice('generalNotice', "Verify that the Webhook node's \"Respond\" option is set to \"Using 'Respond to Webhook' Node\"."),
      sw('enableResponseOutput', 'Enable Response Output Branch', { defaultValue: false }),
      select('respondWith', 'Respond With', {
        defaultValue: 'firstIncomingItem',
        options: opts(
          ['allIncomingItems', 'All Incoming Items'],
          ['binary', 'Binary File'],
          ['firstIncomingItem', 'First Incoming Item'],
          ['json', 'JSON'],
          ['jwt', 'JWT Token'],
          ['noData', 'No Data'],
          ['redirect', 'Redirect'],
          ['text', 'Text'],
        ),
      }),
      text('jwtSecret', 'JWT Secret', { inputType: 'password', required: true, showWhen: when('respondWith', 'jwt') }),
      text('redirectURL', 'Redirect URL', { inputType: 'url', required: true, showWhen: when('respondWith', 'redirect') }),
      json('responseBody', 'Response Body', { defaultValue: '{\n  "myField": "value"\n}', showWhen: when('respondWith', 'json') }),
      json('payload', 'Payload', { defaultValue: '{\n  "myField": "value"\n}', showWhen: when('respondWith', 'jwt') }),
      textarea('responseText', 'Response Body', { showWhen: when('respondWith', 'text') }),
      select('responseDataSource', 'Response Data Source', {
        defaultValue: 'automatically',
        options: opts(['automatically', 'Choose Automatically From Input'], ['set', 'Specify Myself']),
        showWhen: when('respondWith', 'binary'),
      }),
      text('inputFieldName', 'Input Field Name', {
        defaultValue: 'data',
        required: true,
        showWhen: [{ field: 'respondWith', equals: 'binary' }, { field: 'responseDataSource', equals: 'set' }],
      }),
      group('options', 'Options', [
        num('responseCode', 'Response Code', { defaultValue: 200, validation: { min: 100, max: 599 } }),
        kv('responseHeaders', 'Response Headers'),
        text('responseKey', 'Put Response in Field', { showWhen: [{ field: '/respondWith', in: ['allIncomingItems', 'firstIncomingItem'] }] }),
        sw('enableStreaming', 'Enable Streaming', { defaultValue: true, showWhen: [{ field: '/respondWith', in: ['allIncomingItems', 'firstIncomingItem', 'text', 'json', 'jwt'] }] }),
      ], { collapsed: true }),
    ],
  }),
  node({
    type: 'send-and-wait',
    label: 'Send & Wait',
    description: 'Pause the workflow until an external HTTP callback arrives',
    icon: 'Hourglass',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      ...webhookMethodFields(),
      ...webhookAuthFields(),
      select('responseMode', 'Respond', {
        defaultValue: 'onReceived',
        options: opts(['onReceived', 'Immediately'], ['lastNode', 'When Last Node Finishes']),
      }),
      select('responseData', 'Response Data', {
        defaultValue: 'firstEntryJson',
        options: opts(['allEntries', 'All Entries'], ['firstEntryJson', 'First Entry JSON'], ['firstEntryBinary', 'First Entry Binary'], ['noData', 'No Response Body']),
        showWhen: when('responseMode', 'lastNode'),
      }),
      text('responseBinaryPropertyName', 'Property Name', {
        defaultValue: 'data',
        required: true,
        showWhen: [{ field: 'responseMode', equals: 'lastNode' }, { field: 'responseData', equals: 'firstEntryBinary' }],
      }),
      httpOptionsGroup(),
    ],
  }),
  node({
    type: 'sleep',
    label: 'Sleep',
    description: 'Pause execution for a number of seconds',
    icon: 'Timer',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: false,
    fields: [num('seconds', 'Duration (seconds)', { required: true, defaultValue: 5, validation: { min: 1, max: 3600 } })],
  }),
  node({
    type: 'flow-transfer',
    label: 'Flow Transfer',
    description: 'Hand the conversation over to another flow',
    icon: 'Workflow',
    category: 'built-in-tools',
    channels: BOTH,
    outputs: 0,
    errorHandling: false,
    fields: [
      select('transferFlowType', 'Transfer To', { required: true, defaultValue: 'new', options: opts(['parent', 'Parent Flow'], ['new', 'New Flow']) }),
      text('flowId', 'Flow', { required: true, placeholder: 'Flow ID', showWhen: when('transferFlowType', 'new') }),
    ],
  }),
  node({
    type: 'audio-to-text',
    label: 'Audio To Text',
    description: 'Transcribe an audio file into text',
    icon: 'AudioLines',
    category: 'built-in-tools',
    channels: BOTH,
    fields: [
      text('audioUrl', 'Audio URL', { required: true, description: VAR_HINT }),
      text('slot', 'Save Transcript To Variable', { required: true, placeholder: 'transcript' }),
      filesFrom(),
    ],
  }),
  node({
    type: 'code',
    label: 'Code',
    description: 'Run custom JavaScript to transform data',
    icon: 'Code',
    category: 'built-in-tools',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      code('code', 'JavaScript', {
        required: true,
        language: 'javascript',
        rows: 14,
        defaultValue: '// Inputs are available on `input`; return an object to set outputs.\nfunction main(input) {\n  return { result: input };\n}\n',
      }),
      filesFrom(),
    ],
  }),
  node({
    type: 'link-generator',
    label: 'Link Generator',
    description: 'Generate a shareable link from text',
    icon: 'Link',
    category: 'built-in-tools',
    channels: MSG,
    fields: [
      textarea('inputText', 'Input Text', { required: true, rows: 3, description: VAR_HINT }),
      text('basePath', 'Base Path', { required: true, placeholder: 'https://example.com/l' }),
      text('shortCode', 'Short Code', { required: true }),
      text('outputVariable', 'Output Variable', { required: true, placeholder: 'generated_link' }),
    ],
  }),
  node({
    type: 'end-message',
    label: 'End',
    description: 'End the conversation (optionally after a delay)',
    icon: 'CircleStop',
    category: 'built-in-tools',
    channels: MSG,
    outputs: 0,
    errorHandling: false,
    fields: [
      num('seconds', 'Seconds', { required: true, defaultValue: 0, validation: { min: 0, max: 3600 } }),
      kv('parameters', 'Parameters', { description: 'Values returned when the conversation ends' }),
    ],
  }),

  // ======================= LOOP =======================
  node({
    type: 'for-each',
    label: 'Loop',
    description: 'Iterate over a list; the Loop branch runs once per item',
    icon: 'Repeat',
    category: 'loop',
    channels: BOTH,
    errorHandling: false,
    outputHandles: [
      { id: 'loop', label: 'Loop' },
      { id: 'source', label: 'Done' },
    ],
    fields: [
      text('label', 'Loop Label', { required: true, placeholder: 'items_loop', description: 'Referenced by Break / Continue nodes' }),
      group('init', 'Loop Settings', [
        text('loopVariable', 'Loop Variable', { required: true, placeholder: '{{#node.items#}}' }),
        text('counterVariable', 'Counter Variable', { required: true, defaultValue: 'index' }),
        text('responseVariable', 'Output Variable', { required: true, defaultValue: 'item' }),
        num('maxCount', 'Max Count', { required: true, defaultValue: 100, validation: { min: 1, max: 10000 } }),
      ]),
    ],
  }),
  node({
    type: 'break',
    label: 'Break Loop',
    description: 'Exit the loop when conditions match',
    icon: 'SquareX',
    category: 'loop',
    channels: BOTH,
    errorHandling: false,
    fields: [
      text('label', 'Loop Label', { required: true, description: 'Label of the Loop node to break' }),
      logicalOperator(true),
      loopConditionList(),
    ],
  }),
  node({
    type: 'continue',
    label: 'Continue Loop',
    description: 'Skip to the next iteration when conditions match',
    icon: 'SkipForward',
    category: 'loop',
    channels: BOTH,
    errorHandling: false,
    fields: [
      text('label', 'Loop Label', { required: true, description: 'Label of the Loop node to continue' }),
      logicalOperator(true),
      loopConditionList(),
    ],
  }),

  // ======================= INSIGHTS =======================
  ...(
    [
      ['export-html', 'Export HTML', 'FileCode', 'Render content to an HTML document'],
      ['export-pdf', 'Export PDF', 'FileDown', 'Render content to a PDF document'],
      ['export-markdown', 'Export Markdown', 'FileText', 'Render content to a Markdown document'],
    ] as const
  ).map(([type, label, icon, description]) =>
    node({
      type,
      label,
      description,
      icon,
      category: 'insights',
      channels: MSG,
      fields: [
        ...(type === 'export-html'
          ? [select('platform', 'Platform', { defaultValue: 'web', options: opts(['web', 'Web'], ['email', 'Email']) })]
          : []),
        textarea('text', 'Content', { required: true, rows: 8, description: VAR_HINT }),
      ],
    }),
  ),

  // ======================= AI CAPABILITIES =======================
  node({
    type: 'smart-agent',
    label: 'AI Agent',
    description: 'LLM agent with knowledge, tools, MCP servers and tag routing',
    icon: 'Bot',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    outputHandles: [
      { id: 'source', label: 'Next' },
      { list: 'categories', labelKey: 'categoryName', fallbackLabel: 'Category {n}' },
      { list: 'tagList', labelKey: 'label', fallbackLabel: 'Tag {n}' },
    ],
    fields: [
      select('provider', 'Provider', { required: true, defaultValue: 'openai', options: PROVIDERS }),
      text('model', 'Model', { required: true, placeholder: 'gpt-4o-mini' }),
      text('url', 'Base URL', { inputType: 'url', required: true, showWhen: when('provider', 'custom') }),
      text('token', 'API Token', { inputType: 'password', showWhen: when('provider', 'custom') }),
      num('temperature', 'Temperature', { defaultValue: 0.7, validation: { min: 0, max: 2 } }),
      num('outputToken', 'Max Output Tokens', { defaultValue: 1024, validation: { min: 1, max: 200000 } }),
      sw('promptEnabled', 'Use Saved Prompt', { defaultValue: false }),
      text('prompt', 'Prompt ID', { required: true, showWhen: when('promptEnabled', true) }),
      textarea('context', 'System Instructions', { rows: 5, required: true, showWhen: when('promptEnabled', false) }),
      textarea('question', 'User Input', { required: true, rows: 2, defaultValue: '{{#sys.query#}}', description: VAR_HINT }),
      text('add_slot', 'Save Response To Variable', { placeholder: 'agent_response' }),
      tags('knowledgeBase', 'Knowledge Bases', { description: 'Knowledge base IDs to ground answers' }),
      text('knowledgeBaseSlot', 'Knowledge Context Variable'),
      sw('sendMessage', 'Send Response To User', { defaultValue: true }),
      sw('tts', 'Text To Speech', { defaultValue: false }),
      sw('guard', 'Guardrails', { defaultValue: false }),
      sw('skipTagParsing', 'Skip Tag Parsing', { defaultValue: false }),
      agentOutputGroup(false),
      tagListField(),
      tags('skipTtsTag', 'Skip TTS For Tags'),
      categoriesField(),
      group('mcp', 'MCP', [
        sw('isEnable', 'Enable MCP Servers', { defaultValue: false }),
        tags('servers', 'MCP Server IDs', { required: true, showWhen: when('isEnable', true) }),
      ], { collapsed: true }),
      tags('tools', 'Tools', { description: 'Tool IDs the agent can call' }),
      ...linkGenerationFields(),
      filesFrom(),
      eventGroup(),
    ],
  }),
  node({
    type: 'core-agent',
    label: 'Core Agent',
    description: 'Configurable LLM call with tools, structured output and streaming',
    icon: 'BrainCircuit',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    outputHandles: [
      { id: 'source', label: 'Next' },
      { list: 'intent', labelKey: 'name', fallbackLabel: 'Intent {n}' },
    ],
    fields: [
      group('parameters', 'Agent', [
        modelGroup(),
        group('systemPrompt', 'System Prompt', [textarea('content', 'System Prompt', { rows: 6 })]),
        group('contextPrompt', 'Context', [textarea('content', 'Context Prompt', { rows: 3 })], { collapsed: true }),
        group('userMessage', 'User Message', [textarea('content', 'User Input', { required: true, rows: 2, defaultValue: '{{#sys.query#}}' })]),
        text('outputVariable', 'Output Variable', { placeholder: 'agent_output' }),
        promptLibraryGroup(),
        agentOutputGroup(),
        toolCallingGroup(),
        structuredOutputGroup(),
        group('sentenceBuffer', 'Sentence Buffer', [
          sw('enabled', 'Enable', { defaultValue: false }),
          multi('punctuations', 'Punctuations', { required: true, options: PUNCTUATION, defaultValue: ['.', '?', '!'], showWhen: when('enabled', true) }),
        ], { collapsed: true }),
        group('linkParser', 'Link Parser', [
          sw('enabled', 'Enable', { defaultValue: false }),
          text('shortCodeVariable', 'Short Code Variable', { required: true, showWhen: when('enabled', true) }),
          text('basePathVariable', 'Base Path Variable', { required: true, showWhen: when('enabled', true) }),
        ], { collapsed: true }),
        group('passthrough', 'Passthrough', [sw('enabled', 'Pass Input Through', { defaultValue: false })], { collapsed: true }),
        waitForUserInputGroup(),
        filesFrom(),
      ]),
      tags('knowledgeBase', 'Knowledge Bases'),
      text('knowledgeBaseSlot', 'Knowledge Context Variable'),
      sw('sendMessage', 'Send Response To User', { defaultValue: true }),
      sw('tts', 'Text To Speech', { defaultValue: false }),
      sw('guard', 'Guardrails', { defaultValue: false }),
      sw('skipTagParsing', 'Skip Tag Parsing', { defaultValue: false }),
      list('intent', 'Intents', 'Intent', [
        text('name', 'Name', { required: true }),
        textarea('description', 'Description', { required: true, rows: 2 }),
      ], { description: 'Each intent becomes an output branch' }),
      tags('skipTtsTag', 'Skip TTS For Tags'),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'react-agent',
    label: 'ReAct Agent',
    description: 'Reason-and-act agent with workspace file tools',
    icon: 'Cpu',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Agent', [
        text('project', 'Project'),
        modelGroup(),
        group('systemPrompt', 'System Prompt', [textarea('content', 'System Prompt', { rows: 6 })]),
        group('contextPrompt', 'Context', [textarea('content', 'Context Prompt', { rows: 3 })], { collapsed: true }),
        group('userMessage', 'User Message', [textarea('content', 'User Input', { required: true, rows: 2, defaultValue: '{{#sys.query#}}' })]),
        text('outputVariable', 'Output Variable'),
        promptLibraryGroup(),
        agentOutputGroup(),
        toolCallingGroup(),
        structuredOutputGroup(),
        group('react', 'ReAct', [
          num('maxIterations', 'Max Iterations', { defaultValue: 10, validation: { min: 1, max: 100 } }),
          group('loopGuard', 'Loop Guard', [num('maxRepeatThreshold', 'Max Repeat Threshold', { defaultValue: 3, validation: { min: 1, max: 20 } })]),
          group('workspace', 'Workspace', [
            text('rootPath', 'Root Path', { placeholder: '/workspace' }),
            tags('allowedExtensions', 'Allowed Extensions', { defaultValue: ['.md', '.txt', '.json'] }),
            num('maxFileBytes', 'Max File Bytes', { defaultValue: 200000, validation: { min: 1 } }),
            num('maxReadBytesPerTurn', 'Max Read Bytes Per Turn', { defaultValue: 400000, validation: { min: 1 } }),
            num('maxSearchResults', 'Max Search Results', { defaultValue: 50, validation: { min: 1 } }),
            sw('preloadTree', 'Preload File Tree', { defaultValue: false }),
            group('bash', 'Bash', [
              sw('enabled', 'Enable Bash', { defaultValue: false }),
              num('timeoutMs', 'Timeout (ms)', { defaultValue: 30000, validation: { min: 100 }, showWhen: when('enabled', true) }),
            ]),
          ], { collapsed: true }),
        ]),
        group('passthrough', 'Passthrough', [sw('enabled', 'Pass Input Through', { defaultValue: false })], { collapsed: true }),
        waitForUserInputGroup(),
      ]),
      tags('knowledgeBase', 'Knowledge Bases'),
      text('knowledgeBaseSlot', 'Knowledge Context Variable'),
      sw('sendMessage', 'Send Response To User', { defaultValue: true }),
      sw('tts', 'Text To Speech', { defaultValue: false }),
      sw('guard', 'Guardrails', { defaultValue: false }),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'knowledge-base',
    label: 'Knowledge Base',
    description: 'Attach a knowledge source to a connected agent',
    icon: 'BookOpen',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Retrieval', [
        select('retrievalType', 'Retrieval Type', { defaultValue: 'semantic', options: opts(['semantic', 'Semantic'], ['keyword', 'Keyword'], ['hybrid', 'Hybrid']) }),
        knowledgeBaseFilterGroup(),
      ]),
    ],
  }),
  node({
    type: 'tool-definition',
    label: 'Tool Definition',
    description: 'Define a tool (name, description, input schema) for agents',
    icon: 'Wrench',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: toolDefinitionFields(),
  }),
  node({
    type: 'tool-return',
    label: 'Tool Return',
    description: 'Return a result from a tool back to the calling agent',
    icon: 'Undo2',
    category: 'ai',
    channels: BOTH,
    outputs: 0,
    errorHandling: false,
    fields: [
      textarea('question', 'Return Message', { rows: 3, description: VAR_HINT }),
      kv('responseSlot', 'Output Variables', { description: 'Output key → value returned to the agent' }),
    ],
  }),
  node({
    type: 'mcp-server',
    label: 'MCP Server',
    description: 'Connect an MCP server and expose its tools to an agent',
    icon: 'Server',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'MCP Server', [
        group('server', 'Server', [
          text('id', 'Server ID', { required: true }),
          text('name', 'Server Name'),
          tags('tools', 'Selected Tools', { description: 'Leave empty to expose all tools' }),
        ]),
        select('transport', 'Transport', { defaultValue: 'sse', options: opts(['stdio', 'stdio'], ['sse', 'SSE'], ['websocket', 'WebSocket']) }),
        group('edge', 'Connection', [
          text('command', 'Command', { required: true, showWhen: [{ field: '/parameters.transport', equals: 'stdio' }] }),
          text('args', 'Arguments', { showWhen: [{ field: '/parameters.transport', equals: 'stdio' }] }),
          text('url', 'URL', { inputType: 'url', required: true, showWhen: [{ field: '/parameters.transport', in: ['sse', 'websocket'] }] }),
        ]),
        toolDiscoveryGroup(),
        toolPresentationGroup(),
        toolWhitelistGroup(false),
      ]),
    ],
  }),
  node({
    type: 'skill',
    label: 'Skill',
    description: 'Attach a packaged skill (instructions + tools) to an agent',
    icon: 'Sparkles',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Skill', [
        group('skill', 'Skill', [text('id', 'Skill ID', { required: true }), tags('tools', 'Selected Tools')]),
        group('promptInjection', 'Prompt Injection', [
          sw('enabled', 'Inject Skill Instructions', { defaultValue: true }),
          select('mode', 'Mode', { defaultValue: 'lazy', options: opts(['eager', 'Eager'], ['lazy', 'Lazy']), showWhen: when('enabled', true) }),
        ]),
        toolDiscoveryGroup(),
        toolPresentationGroup(),
        toolWhitelistGroup(true),
      ]),
    ],
  }),
  node({
    type: 'memory',
    label: 'Memory',
    description: 'Long-term memory (vector, summary or graph) for agents',
    icon: 'Brain',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Memory', [
        select('memoryType', 'Memory Type', {
          defaultValue: 'VectorStore',
          options: opts(['VectorStore', 'Vector Store'], ['SummaryMemory', 'Summary Memory'], ['GraphStore', 'Graph Store']),
        }),
        group('sessionMapping', 'Session Mapping', [
          select('isolationStrategy', 'Isolation', { defaultValue: 'per_session', options: opts(['per_session', 'Per Session'], ['per_user', 'Per User'], ['global', 'Global']) }),
          text('namespacePrefix', 'Namespace Prefix'),
        ]),
        group('vectorStore', 'Vector Store', [
          text('provider', 'Provider', { required: true, placeholder: 'qdrant' }),
          text('collectionName', 'Collection Name', { required: true }),
          group('embeddingModel', 'Embedding Model', [
            text('provider', 'Provider', { defaultValue: 'openai' }),
            text('modelId', 'Model', { defaultValue: 'text-embedding-3-small' }),
            num('dimensions', 'Dimensions', { defaultValue: 1536, validation: { min: 1 } }),
            text('url', 'URL', { inputType: 'url' }),
            text('token', 'Token', { inputType: 'password' }),
          ]),
          num('topK', 'Top K', { defaultValue: 5, validation: { min: 1, max: 100 } }),
          num('scoreThreshold', 'Score Threshold', { defaultValue: 0.5, validation: { min: 0, max: 1 } }),
        ], { showWhen: [{ field: 'memoryType', equals: 'VectorStore' }] }),
        group('graphStore', 'Graph Store', [text('provider', 'Provider', { required: true, placeholder: 'neo4j' })], {
          showWhen: [{ field: 'memoryType', equals: 'GraphStore' }],
        }),
        group('operations', 'Operations', [
          group('read', 'Read', [
            sw('enabled', 'Enable Read', { defaultValue: true }),
            select('trigger', 'Trigger', { defaultValue: 'on_start', options: opts(['on_start', 'On Execution Start'], ['auto', 'Auto (LLM Tool)']), showWhen: when('enabled', true) }),
            sw('injectIntoPrompt', 'Inject Into Prompt', { defaultValue: true, showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'on_start' }] }),
            select('injectionPosition', 'Injection Position', {
              defaultValue: 'system',
              options: opts(['system', 'System Prompt'], ['user', 'User Message']),
              showWhen: [{ field: 'enabled', equals: true }, { field: 'injectIntoPrompt', equals: true }],
            }),
            text('variableName', 'Variable Name', { showWhen: when('enabled', true) }),
            textarea('toolDescription', 'Tool Description', { rows: 2, showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
            json('toolSchema', 'Tool Schema', { showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
            tags('toolExtractionKeys', 'Tool Extraction Keys', { showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
          ]),
          group('write', 'Write', [
            sw('enabled', 'Enable Write', { defaultValue: true }),
            select('trigger', 'Trigger', { defaultValue: 'on_output', options: opts(['on_output', 'On Output'], ['auto', 'Auto (LLM Tool)']), showWhen: when('enabled', true) }),
            textarea('toolDescription', 'Tool Description', { rows: 2, showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
            json('toolSchema', 'Tool Schema', { showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
            tags('toolExtractionKeys', 'Tool Extraction Keys', { showWhen: [{ field: 'enabled', equals: true }, { field: 'trigger', equals: 'auto' }] }),
            sw('includeToolOutputs', 'Include Tool Outputs', { defaultValue: false, showWhen: when('enabled', true) }),
            sw('deduplicate', 'Deduplicate', { defaultValue: true, showWhen: when('enabled', true) }),
          ]),
        ]),
      ]),
    ],
  }),
  node({
    type: 'intent-classifier',
    label: 'Intent Classifier',
    description: 'Classify the input into categories; each category is a branch',
    icon: 'Tags',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    outputHandles: [{ list: 'categories', labelKey: 'categoryName', fallbackLabel: 'Category {n}' }],
    fields: [
      textarea('inputText', 'User Input', { required: true, rows: 2, defaultValue: '{{#sys.query#}}', description: VAR_HINT }),
      categoriesField(1, [{ categoryName: 'General', categoryInstruction: 'Any other request' }]),
    ],
  }),
  node({
    type: 'smart-assist',
    label: 'Smart Assist',
    description: 'Hand the turn to a pre-built assistant bot',
    icon: 'Wand2',
    category: 'ai',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    outputHandles: [
      { id: 'source', label: 'Next' },
      { list: 'tagList', labelKey: 'label', fallbackLabel: 'Tag {n}' },
    ],
    fields: [
      text('botId', 'Assistant', { required: true, placeholder: 'Bot ID' }),
      text('add_slot', 'Save Response To Variable'),
      sw('guard', 'Guardrails', { defaultValue: false }),
      tagListField(),
      tags('skipTtsTag', 'Skip TTS For Tags'),
    ],
  }),
  node({
    type: 'stream-pipe-group',
    label: 'Stream Pipes',
    description: 'Ordered streaming post-processors for agent output',
    icon: 'Layers',
    category: 'ai',
    channels: BOTH,
    errorHandling: false,
    fields: [tags('sortedChildIds', 'Pipe Order', { description: 'Node IDs of Sentence Buffer / Link Parser in execution order' })],
  }),
  node({
    type: 'sentence-buffer',
    label: 'Sentence Buffer',
    description: 'Buffer streamed text and flush on punctuation',
    icon: 'Pilcrow',
    category: 'ai',
    channels: BOTH,
    errorHandling: false,
    fields: [
      group('parameters', 'Buffer', [
        multi('puncutuations', 'Punctuations', { required: true, options: PUNCTUATION, defaultValue: ['.', '?', '!'] }),
      ]),
    ],
  }),
  node({
    type: 'link-parser',
    label: 'Link Parser',
    description: 'Replace short codes in streamed text with links',
    icon: 'Link2',
    category: 'ai',
    channels: BOTH,
    errorHandling: false,
    fields: [
      group('parameters', 'Link Parser', [
        group('linkParser', 'Variables', [
          text('shortCodeVariable', 'Short Code Variable', { required: true }),
          text('basePathVariable', 'Base Path Variable', { required: true }),
        ]),
      ]),
    ],
  }),

  // ======================= DATA PROCESSING =======================
  node({
    type: 'knowledge-retrieval',
    label: 'Knowledge Retrieval',
    description: 'Search knowledge bases and return matching chunks',
    icon: 'LibraryBig',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Retrieval', [
        textarea('query', 'Query', { required: true, rows: 2, defaultValue: '{{#sys.query#}}', description: VAR_HINT }),
        select('retrievalType', 'Retrieval Type', { defaultValue: 'semantic', options: opts(['semantic', 'Semantic'], ['keyword', 'Keyword'], ['hybrid', 'Hybrid']) }),
        knowledgeBaseFilterGroup(),
      ]),
      text('outputVariable', 'Output Variable', { defaultValue: 'result' }),
    ],
  }),
  node({
    type: 'retrieve-ocr',
    label: 'Get Document Data',
    description: 'Retrieve OCR text of documents in a project',
    icon: 'ScanText',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      sw('claimSelection', 'Select By Claim Number', { defaultValue: false }),
      group('apiFilters', 'Filters', [
        text('claimNumber', 'Claim Number', { required: true, showWhen: [{ field: '/claimSelection', equals: true }] }),
        text('moduleId', 'Module'),
        text('projectId', 'Project', { required: true, showWhen: [{ field: '/claimSelection', equals: false }] }),
        text('docIds', 'Document IDs'),
        text('shortCode', 'Short Code'),
        text('maxLength', 'Max Length', { validation: { pattern: '^(\\{\\{.*\\}\\}|[0-9]{1,6}|[1-5][0-9]{6}|6000000)$', message: 'Max Length cannot exceed 6,000,000.' } }),
        text('tags', 'Tags'),
        text('cursor', 'Pagination Cursor'),
      ]),
      text('reqTimeout', 'Request Timeout (s)', { defaultValue: '30' }),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'retrieve-short-code',
    label: 'Get Document Short Code',
    description: 'Retrieve the short code of a project document',
    icon: 'Hash',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Filters', [text('claim', 'Project', { required: true })]),
      text('reqTimeout', 'Request Timeout (s)', { defaultValue: '30' }),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'retrieve-message-history',
    label: 'Fetch Previous Conversation',
    description: 'Load previous conversation messages for a contact',
    icon: 'MessagesSquare',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Filters', [
        text('identifier', 'Identifier', { required: true, placeholder: '{{#sys.user_id#}}' }),
        text('pageSize', 'Page Size', { defaultValue: '20' }),
        text('responseSlot', 'Save To Variable', { placeholder: 'history' }),
      ]),
      text('reqTimeout', 'Request Timeout (s)', { defaultValue: '30' }),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'document-processing',
    label: 'Document Processing',
    description: 'Upload and OCR documents into a project',
    icon: 'FileCog',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('parameters', 'Document', [
        text('name', 'Name', { required: true }),
        text('filesArray', 'Files', { description: VAR_HINT }),
        text('teamId', 'Team', { placeholder: 'Team ID' }),
        text('docIds', 'Document IDs'),
        text('tags', 'Tags'),
        sw('isFullOcr', 'Full OCR', { defaultValue: false }),
        filesFrom(),
      ]),
      responseSlotKv(),
    ],
  }),
  node({
    type: 'chect-and-create-project',
    label: 'Create Project',
    description: 'Find a project by identifier or create it',
    icon: 'FolderPlus',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Project', [
        text('identifier', 'Identifier'),
        text('name', 'Name', { required: true }),
        text('teamId', 'Team', { placeholder: 'Team ID' }),
        text('claimNumber', 'Claim Number'),
        json('meta', 'Meta'),
      ]),
      responseSlotKv(),
    ],
  }),
  node({
    type: 'create-temporary-ocr',
    label: 'Stage Document Text',
    description: 'OCR files into temporary (staged) storage',
    icon: 'ScanSearch',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Request', [text('requestId', 'Request ID'), text('filesArray', 'Files', { required: true, description: VAR_HINT })]),
      filesFrom(),
      responseSlotKv(),
    ],
  }),
  node({
    type: 'get-temporary-ocr',
    label: 'Read Staged Text',
    description: 'Read OCR text from staged documents',
    icon: 'FileSearch',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Request', [
        text('requestId', 'Request ID', { required: true }),
        text('docIds', 'Document IDs'),
        text('shortCode', 'Short Code'),
        text('maxLength', 'Max Length', { required: true, validation: { pattern: '^(\\{\\{.*\\}\\}|[0-9]{1,6}|[1-5][0-9]{6}|6000000)$', message: 'Max Length cannot exceed 6,000,000.' } }),
        text('tags', 'Search Through Tags', { required: true }),
        text('cursor', 'Pagination Cursor', { required: true }),
      ]),
      text('reqTimeout', 'Request Timeout (s)', { defaultValue: '30' }),
      responseSlotKv(),
      eventGroup(),
    ],
  }),
  node({
    type: 'move-to-project',
    label: 'Commit Staged to Project',
    description: 'Move staged documents into a project',
    icon: 'FolderInput',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Request', [
        text('requestId', 'Request ID', { required: true }),
        text('teamId', 'Team', { placeholder: 'Team ID' }),
        text('projectId', 'Project', { required: true }),
        text('documentIds', 'Document IDs'),
      ]),
      responseSlotKv(),
    ],
  }),
  node({
    type: 'delete-temporary-ocr',
    label: 'Purge Staged File',
    description: 'Delete staged documents',
    icon: 'FileX',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      group('apiFilters', 'Request', [text('requestId', 'Request ID', { required: true }), text('documentIds', 'Document IDs')]),
      responseSlotKv(),
    ],
  }),
  node({
    type: 'document-extractor',
    label: 'Document Extractor',
    description: 'Extract text content from a document URL',
    icon: 'FileText',
    category: 'data-processing',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      text('file_url', 'File URL', { required: true, inputType: 'url', description: VAR_HINT }),
      sw('is_array_file', 'Input Is A List Of Files', { defaultValue: false }),
    ],
  }),

  // ======================= LISTEN (VOICE) =======================
  node({
    type: 'collect-speech-response',
    label: 'Collect Speech Response',
    description: 'Listen to the caller and capture the spoken response',
    icon: 'Mic',
    category: 'listen',
    channels: VOICE,
    errorHandling: false,
    fields: [
      text('slot', 'Save Response To Variable', { required: true }),
      select('responseIdentification', 'Response Length', { defaultValue: 'Short', options: opts('Long', 'Short') }),
      num('isASRTimeout', 'ASR Silence Timeout (ms)', { defaultValue: 1500, validation: { min: 100 }, showWhen: when('responseIdentification', 'Long') }),
      select('isNeedToIntrupptPromt', 'Interrupt Prompt While Responding', { defaultValue: 'DISABLE', options: opts('ENABLE', 'DISABLE') }),
      text('timeout', 'Timeout (s)', { defaultValue: '10' }),
    ],
  }),
  node({
    type: 'gather-dtmf',
    label: 'Gather DTMF',
    description: 'Prompt the caller and branch on the key pressed or intent spoken',
    icon: 'Grid3x3',
    category: 'listen',
    channels: VOICE,
    errorHandling: false,
    outputHandles: [
      { list: 'intentExtract.intents', labelKey: 'name', fallbackLabel: 'Option {n}' },
      { id: 'default-value', label: 'User Press Or Say Something' },
      { id: 'fail-branch', label: 'Invalid Input', variant: 'error' },
    ],
    fields: [
      ...playbackFields(),
      group('intentExtract', 'Options', [
        list('intents', 'Keypad / Intent Options', 'Option', [
          text('name', 'Label', { required: true }),
          text('digit', 'Key', { placeholder: '1', validation: { pattern: '^[0-9*#]$', message: 'Key must be a single digit, * or #.' } }),
          text('intent', 'Spoken Intent'),
        ]),
      ]),
      dtmfValidateGroup(false),
    ],
  }),
  node({
    type: 'gather-dynamic-dtmf',
    label: 'Gather Dynamic DTMF',
    description: 'Collect a variable-length digit sequence ending with a key',
    icon: 'Binary',
    category: 'listen',
    channels: VOICE,
    errorHandling: false,
    outputHandles: [
      { id: 'default-value', label: 'User Press Or Say Something' },
      { id: 'fail-branch', label: 'Invalid Input', variant: 'error' },
    ],
    fields: [
      ...playbackFields(),
      text('slot', 'Save Digits To Variable', { required: true }),
      text('lastDigit', 'Finish Key', { defaultValue: '#', validation: { pattern: '^[0-9*#]$', message: 'Finish key must be a single digit, * or #.' } }),
      sw('isValidateText', 'Validate Input', { defaultValue: false }),
      dtmfValidateGroup(true),
    ],
  }),
  node({
    type: 'gather-fix-dtmf',
    label: 'Gather Fix DTMF',
    description: 'Collect a fixed number of digits',
    icon: 'Keyboard',
    category: 'listen',
    channels: VOICE,
    errorHandling: false,
    outputHandles: [
      { id: 'default-value', label: 'User Press Or Say Something' },
      { id: 'fail-branch', label: 'Invalid Input', variant: 'error' },
    ],
    fields: [
      ...playbackFields(),
      text('slot', 'Save Digits To Variable', { required: true }),
      text('noOfDTMFNeedToCollect', 'Number Of Digits', { required: true, defaultValue: '4', validation: { pattern: '^([1-9]|[1-3][0-9]|40)$', message: 'Number of digits must be between 1 and 40.' } }),
      sw('isValidateText', 'Validate Input', { defaultValue: false }),
      dtmfValidateGroup(true),
    ],
  }),

  // ======================= TRANSFER (VOICE) =======================
  node({
    type: 'simple-phone-transfer',
    label: 'Simple Phone Transfer',
    description: 'Transfer the call to a phone number',
    icon: 'PhoneForwarded',
    category: 'transfer',
    channels: VOICE,
    outputs: 0,
    errorHandling: false,
    fields: [
      text('transferNumber', 'Transfer Number', { required: true, inputType: 'tel', placeholder: '+15550100' }),
      tags('callerIds', 'Caller IDs', { required: true }),
    ],
  }),
  node({
    type: 'transfer-to-queue',
    label: 'Transfer To Queue',
    description: 'Route the call to an agent queue with sticky routing and skills',
    icon: 'ListOrdered',
    category: 'transfer',
    channels: VOICE,
    errorHandling: false,
    outputHandles: [
      { id: 'default-value', label: 'Queue Timeout' },
      { id: 'fail-branch', label: 'Off Hours', variant: 'error' },
    ],
    fields: [
      text('teamId', 'Team', { required: true, placeholder: 'Team ID' }),
      sw('stickyAgent', 'Sticky Agent', { defaultValue: false }),
      select('stickyType', 'Sticky Type', { required: true, defaultValue: 'LOOSELY_BIND', options: opts(['STRICTLY_BIND', 'Strictly Bind'], ['LOOSELY_BIND', 'Loosely Bind']), showWhen: when('stickyAgent', true) }),
      text('expireTime', 'Routing Expire Time (hours)', { required: true, defaultValue: '24', showWhen: when('stickyAgent', true) }),
      num('stickyQueueTime', 'Sticky Queue Timeout (s)', { required: true, defaultValue: 30, validation: { min: 1 }, showWhen: when('stickyAgent', true) }),
      sw('skillEnable', 'Skill Based Routing', { defaultValue: false }),
      text('skillLable', 'Language Skill Label', { defaultValue: 'Language', showWhen: when('skillEnable', true) }),
      tags('skillSelected', 'Language Skills', { required: true, showWhen: when('skillEnable', true) }),
      text('skillOtherLable', 'Other Skill Label', { defaultValue: 'Other', showWhen: when('skillEnable', true) }),
      tags('skillOtherSelected', 'Other Skills', { showWhen: when('skillEnable', true) }),
    ],
  }),

  // ======================= VOICE & AUDIO =======================
  node({
    type: 'play-audio-file',
    label: 'Play Audio File',
    description: 'Play a pre-recorded audio file to the caller',
    icon: 'Volume2',
    category: 'voice',
    channels: VOICE,
    errorHandling: false,
    fields: [
      text('playFileName', 'Audio File', { required: true, placeholder: 'greeting.wav' }),
      group('audio', 'Audio', [text('url', 'Audio URL', { inputType: 'url' })]),
    ],
  }),
  node({
    type: 'text-to-speak',
    label: 'Text To Speak',
    description: 'Speak text to the caller using TTS',
    icon: 'Speech',
    category: 'voice',
    channels: VOICE,
    errorHandling: false,
    fields: [textarea('question', 'Text Message', { required: true, rows: 4, description: VAR_HINT })],
  }),

  // ======================= MULESOFT =======================
  node({
    type: 'mulesoft',
    label: 'MuleSoft',
    description: 'Call a MuleSoft API endpoint',
    icon: 'Cable',
    category: 'mulesoft',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      httpMethodSelect(),
      text('url', 'URL', { required: true, inputType: 'url' }),
      authorizationGroup(),
      kv('headers', 'Headers'),
      kv('params', 'Query Params'),
      bodyGroup(),
      timeoutGroup(false),
      sw('combineDigits', 'Combine Digits', { defaultValue: false }),
      addToSlot(),
    ],
  }),
  node({
    type: 'data-flow',
    label: 'Data Flow',
    description: 'Send data to another flow through its webhook',
    icon: 'ArrowRightLeft',
    category: 'mulesoft',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      text('flow', 'Flow', { required: true, placeholder: 'Flow ID' }),
      text('webhook', 'Webhook', { required: true, placeholder: 'Webhook ID' }),
      httpMethodSelect(),
      kv('headers', 'Headers'),
      kv('params', 'Query Params'),
      bodyGroup(),
      timeoutGroup(),
      sw('combineDigits', 'Combine Digits', { defaultValue: false }),
      addToSlot(),
    ],
  }),
  node({
    type: 'time-validation',
    label: 'Time Validation',
    description: 'Branch on work hours vs off hours',
    icon: 'Clock',
    category: 'logic',
    channels: BOTH,
    errorHandling: false,
    outputHandles: [
      { id: 'source', label: 'Work Hours' },
      { id: 'fail-branch', label: 'Off Hours', variant: 'error' },
    ],
    fields: [
      time('startTime', 'Start Time', { required: true, defaultValue: '09:00' }),
      time('endTime', 'End Time', { required: true, defaultValue: '18:00' }),
      multi('workDays', 'Work Days', {
        required: true,
        defaultValue: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
        options: opts('SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'),
      }),
      text('timezone', 'Timezone', { defaultValue: 'UTC', placeholder: 'Asia/Kolkata' }),
    ],
  }),

  // ======================= GUIDEWIRE =======================
  node({
    type: 'guide-wire-account',
    label: 'Select Account',
    description: 'Choose the Guidewire account used by following nodes',
    icon: 'Building2',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: false,
    fields: [text('Guidewire', 'Guidewire Account', { required: true, placeholder: 'Account ID' })],
  }),
  node({
    type: 'search-contact',
    label: 'Lookup Contact',
    description: 'Search Guidewire contacts',
    icon: 'UserSearch',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      guidewireFilters([
        text('FirstName', 'First Name'),
        text('LastName', 'Last Name'),
        text('TaxId', 'Tax ID'),
        text('EmailAddress', 'Email'),
        text('PhoneNumber', 'Phone'),
      ]),
      guidewireResponse({ ContactList: '', ContactNames: '', ContactListCount: '' }),
    ],
  }),
  node({
    type: 'get-contact-detail',
    label: 'Fetch Contact Detail',
    description: 'Get a Guidewire contact by link ID',
    icon: 'IdCard',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [guidewireFilters([text('linkID', 'Link ID', { required: true })]), guidewireResponse({})],
  }),
  node({
    type: 'search-account',
    label: 'Lookup Account',
    description: 'Search Guidewire accounts',
    icon: 'Search',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      guidewireFilters([
        text('AccountNumber', 'Account Number'),
        text('FirstName', 'First Name'),
        text('LastName', 'Last Name'),
        text('CompanyName', 'Company Name'),
        text('PhoneNumber', 'Phone'),
        text('PostalCode', 'Postal Code'),
      ]),
      guidewireResponse({ AccountNumberList: '', AccountNumberListCount: '' }),
    ],
  }),
  node({
    type: 'search-policy',
    label: 'Lookup Policy',
    description: 'Search Guidewire policies of an account',
    icon: 'FileSearch2',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      guidewireFilters([text('AccountNumber', 'Account Number', { required: true }), date('AsOfDate', 'As Of Date')]),
      kv('responseFilters', 'Response Filters', { description: 'Field → value filters applied to returned policies' }),
      guidewireResponse({ PolicyList: '', PolicyVehicles: '', PolicyListCount: '' }),
    ],
  }),
  node({
    type: 'get-policy',
    label: 'Fetch Policy',
    description: 'Get a Guidewire policy by number',
    icon: 'ScrollText',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [guidewireFilters([text('policyNumber', 'Policy Number', { required: true })]), guidewireResponse({})],
  }),
  node({
    type: 'search-claim',
    label: 'Lookup Claim',
    description: 'Search Guidewire claims',
    icon: 'ClipboardList',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      guidewireFilters([text('PolicyNumbers', 'Policy Numbers'), text('ClaimNumber', 'Claim Number'), text('LossDate', 'Loss Date')]),
      guidewireResponse({ ClaimList: '', ClaimNumbers: '', ClaimListCount: '' }),
    ],
  }),
  node({
    type: 'get-claim-detail',
    label: 'Get Claim Detail',
    description: 'Get a Guidewire claim by claim number',
    icon: 'ClipboardCheck',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [guidewireFilters([text('claimNumber', 'Claim Number', { required: true })]), guidewireResponse({})],
  }),
  node({
    type: 'get-claim-detail-by-public-id',
    label: 'Lookup Claim ID',
    description: 'Get a Guidewire claim by public ID',
    icon: 'Fingerprint',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [guidewireFilters([text('claimPublicId', 'Claim Public ID', { required: true })]), guidewireResponse({})],
  }),
  node({
    type: 'create-claim',
    label: 'File a Claim',
    description: 'Create a new Guidewire claim (FNOL)',
    icon: 'FilePlus',
    category: 'guidewire',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [
      guidewireFilters([
        text('PolicyNumber', 'Policy Number', { required: true }),
        text('PolicyType', 'Policy Type', { required: true, placeholder: 'PersonalAuto' }),
        datetime('LossDate', 'Loss Date', { required: true }),
        text('LossType', 'Loss Type', { required: true, placeholder: 'AUTO' }),
        textarea('Description', 'Description', { required: true, rows: 3 }),
      ]),
      guidewireResponse({ ClaimNumber: '' }),
    ],
  }),

  // ======================= SNOWFLAKE =======================
  node({
    type: 'snowflake-account',
    label: 'Select Snowflake Account',
    description: 'Choose the Snowflake account used by following queries',
    icon: 'Snowflake',
    category: 'snowflake',
    channels: BOTH,
    errorHandling: false,
    fields: [text('Snowflake', 'Snowflake Account', { required: true, placeholder: 'Account ID' })],
  }),
  node({
    type: 'snowflake-query',
    label: 'Snowflake Query',
    description: 'Run a SQL query on Snowflake',
    icon: 'Database',
    category: 'snowflake',
    channels: BOTH,
    errorHandling: FAIL_DEFAULT,
    fields: [code('query', 'SQL Query', { required: true, language: 'sql', rows: 8, placeholder: 'SELECT * FROM ...' }), addToSlot()],
  }),

  // ======================= LEGACY (kept for existing workflows) =======================
  ...legacyNodes(),
];

/** Tool name/description/schema fields shared by Tool Definition & MCP Tool Trigger. */
function toolDefinitionFields(): F[] {
  return [
    group('parameters', 'Tool', [
      text('toolName', 'Tool Name', {
        required: true,
        placeholder: 'lookup_order',
        validation: { pattern: '^[a-zA-Z0-9_-]{1,64}$', message: 'Tool name may only contain letters, numbers, _ and - (max 64).' },
      }),
      textarea('description', 'Description', { required: true, rows: 3, description: 'Tells the agent when to use this tool' }),
      json('inputSchema', 'Input Schema (JSON Schema)', {
        defaultValue: '{\n  "type": "object",\n  "properties": {},\n  "required": []\n}',
      }),
      text('responseVariable', 'Response Variable'),
    ]),
    kv('responseSlot', 'Save Inputs To Variables', { description: 'Tool input key → workflow variable' }),
  ];
}

function legacyNodes(): NodeTypeDefinition[] {
  const legacy = (d: Omit<NodeInput, 'category' | 'hidden'>): NodeTypeDefinition =>
    node({ ...d, category: 'legacy', hidden: true });
  return [
    legacy({
      type: 'schedule',
      label: 'Schedule (Cron)',
      description: 'Execute workflow on a recurring time interval',
      icon: 'Clock',
      inputs: 0,
      errorHandling: false,
      fields: [
        cron('cronExpression', 'Cron Expression', { required: true, defaultValue: '0 * * * *' }),
        select('timezone', 'Timezone', { defaultValue: 'UTC', options: opts('UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo') }),
      ],
    }),
    legacy({
      type: 'send-email',
      label: 'Send Email',
      description: 'Send an email message',
      icon: 'Mail',
      fields: [
        text('to', 'To', { required: true, inputType: 'email' }),
        text('subject', 'Subject', { required: true }),
        textarea('body', 'Body'),
      ],
    }),
    legacy({
      type: 'database-query',
      label: 'Database Query',
      description: 'Run a database query',
      icon: 'Database',
      fields: [
        select('database', 'Database', { defaultValue: 'postgres', options: opts('postgres', 'mysql', 'mongodb') }),
        code('query', 'Query', { language: 'sql', required: true }),
        json('params', 'Parameters'),
      ],
    }),
    legacy({
      type: 'set-variable',
      label: 'Set Variable',
      description: 'Set a workflow variable',
      icon: 'Variable',
      fields: [text('variableName', 'Variable Name', { required: true }), text('value', 'Value')],
    }),
    legacy({
      type: 'if-condition',
      label: 'If Condition',
      description: 'Branch on a condition',
      icon: 'GitBranch',
      outputs: 2,
      fields: [text('field', 'Field'), select('operator', 'Operator', { options: COMPARISON_OPERATORS }), text('value', 'Value')],
    }),
    legacy({
      type: 'switch',
      label: 'Switch',
      description: 'Route by value',
      icon: 'Split',
      outputs: 3,
      fields: [text('field', 'Field'), text('cases', 'Cases')],
    }),
    legacy({
      type: 'loop',
      label: 'Loop',
      description: 'Iterate over items',
      icon: 'Repeat',
      fields: [text('items', 'Items Path'), num('maxIterations', 'Max Iterations', { defaultValue: 100 })],
    }),
    legacy({
      type: 'delay',
      label: 'Delay',
      description: 'Wait before continuing',
      icon: 'Timer',
      fields: [num('duration', 'Duration', { defaultValue: 5 }), select('unit', 'Unit', { defaultValue: 'seconds', options: opts('seconds', 'minutes', 'hours') })],
    }),
    legacy({
      type: 'log-note',
      label: 'Log / Note',
      description: 'Log a message',
      icon: 'StickyNote',
      fields: [textarea('message', 'Message'), select('logLevel', 'Log Level', { defaultValue: 'info', options: opts('info', 'warn', 'error', 'debug') })],
    }),
  ];
}

export const NODE_CATALOG_MAP: Record<string, NodeTypeDefinition> = Object.fromEntries(
  NODE_CATALOG.map((d) => [d.type, d]),
);

export function findNodeDefinition(type: string): NodeTypeDefinition | undefined {
  return NODE_CATALOG_MAP[type];
}
