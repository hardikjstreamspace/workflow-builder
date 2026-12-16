import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FlaskConical,
  Pin,
  PinOff,
  RotateCcw,
  ScrollText,
} from 'lucide-react';
import {
  getOutputHandles,
  lastRun,
  outputKey,
  type ExecutionItem,
  type NodeRunData,
} from '@workflow-builder/shared';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { getNodeDefinition } from '@/features/workflow-editor/nodes/node-registry';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';
import { ItemsView, ViewModeSwitch, type ItemsViewMode } from './items-view';

/** Node types that wait for the user (or caller) in a real conversation. */
export const WAITING_NODE_TYPES = new Set([
  'collect-input',
  'message-with-button',
  'card',
  'gather-dtmf',
  'gather-dynamic-dtmf',
  'gather-fix-dtmf',
  'collect-speech-response',
  'send-and-wait',
]);

function parseItems(text: string): ExecutionItem[] {
  const parsed = JSON.parse(text);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  return arr.map((v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'json' in v && typeof v.json === 'object') return v as ExecutionItem;
    if (v && typeof v === 'object' && !Array.isArray(v)) return { json: v as Record<string, unknown> };
    return { json: { value: v } };
  });
}

const itemsToText = (items: ExecutionItem[]): string => JSON.stringify(items.map((i) => i.json), null, 2);

function JsonItemsEditor({
  initial,
  onSave,
  onCancel,
  saveLabel,
}: {
  initial: string;
  onSave: (items: ExecutionItem[]) => void;
  onCancel?: () => void;
  saveLabel: string;
}): React.JSX.Element {
  const [text, setText] = React.useState(initial);
  const [error, setError] = React.useState<string | null>(null);
  const save = (): void => {
    try {
      onSave(parseItems(text));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="space-y-1.5">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="font-mono text-[11px]" spellCheck={false} />
      {error && <p className="text-[11px] text-destructive">Invalid JSON: {error}</p>}
      <div className="flex gap-1.5">
        <Button size="sm" className="h-7 text-xs" onClick={save}>
          {saveLabel}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Input
// ------------------------------------------------------------------

export function NodeInputPanel({ nodeId }: { nodeId: string }): React.JSX.Element {
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === nodeId));
  const nodes = useEditorStore((s) => s.nodes);
  const edges = useEditorStore((s) => s.edges);
  const runData = useExecutionStore((s) => s.runData);
  const triggerDataText = useExecutionStore((s) => s.triggerDataText);
  const setTriggerDataText = useExecutionStore((s) => s.setTriggerDataText);
  const userReply = useExecutionStore((s) => s.userReplies[nodeId]);
  const setUserReply = useExecutionStore((s) => s.setUserReply);
  const override = useExecutionStore((s) => s.inputOverrides[nodeId]);
  const setInputOverride = useExecutionStore((s) => s.setInputOverride);
  const [mode, setMode] = React.useState<ItemsViewMode>('table');
  const [sourceIdx, setSourceIdx] = React.useState(0);
  const [editingOverride, setEditingOverride] = React.useState(false);

  if (!node) return <></>;
  const def = getNodeDefinition(node.data.type);
  const isTrigger = def.inputs === 0;

  // Input = what the node received in its last run, else what its parents emitted.
  const own = lastRun(runData, nodeId);
  const sources = edges
    .filter((e) => e.target === nodeId)
    .map((e) => {
      const parent = nodes.find((n) => n.id === e.source);
      const run = lastRun(runData, e.source);
      const key = outputKey(e.sourceHandle ?? null);
      const handle = parent
        ? getOutputHandles(getNodeDefinition(parent.data.type), parent.data.config).find((h) => outputKey(h.id) === key)
        : undefined;
      return {
        id: `${e.source}:${key}`,
        label: `${parent?.data.label ?? e.source}${handle?.label ? ` → ${handle.label}` : ''}`,
        items: run?.outputs[key] ?? [],
        ran: Boolean(run),
      };
    });
  const selected = sources[Math.min(sourceIdx, Math.max(sources.length - 1, 0))];
  const items = override ?? (own && own.inputItems.length ? own.inputItems : selected?.items ?? []);

  return (
    <div className="space-y-4">
      {isTrigger ? (
        <div className="space-y-1.5">
          <Label className="flex items-center gap-1.5 text-xs font-semibold">
            <FlaskConical className="h-3.5 w-3.5" /> Test trigger data (JSON)
          </Label>
          <Textarea
            value={triggerDataText}
            onChange={(e) => setTriggerDataText(e.target.value)}
            rows={7}
            className="font-mono text-[11px]"
            spellCheck={false}
          />
          <p className="text-[11px] text-muted-foreground">
            Becomes the trigger's output item. <code>query</code> is also available as <code>{'{{#sys.query#}}'}</code>.
          </p>
        </div>
      ) : (
        <>
          {sources.length > 1 && !override && (
            <div className="flex flex-wrap gap-1">
              {sources.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSourceIdx(i)}
                  className={cn(
                    'rounded-md border px-2 py-0.5 text-[11px]',
                    i === sourceIdx ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground',
                  )}
                >
                  {s.label} ({s.items.length})
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              {override ? 'Custom input' : sources.length === 0 ? 'No connected input' : selected?.label}
              <span className="ml-1.5 font-normal text-muted-foreground">
                {items.length} item{items.length === 1 ? '' : 's'}
              </span>
            </span>
            <ViewModeSwitch mode={mode} onChange={setMode} />
          </div>

          {items.length === 0 && !override ? (
            <p className="rounded-md border border-dashed p-3 text-center text-[11px] text-muted-foreground">
              {sources.length === 0
                ? 'This node has no input connection. Run it with custom input below.'
                : selected?.ran
                  ? 'The previous node produced no items on this branch.'
                  : 'No input data yet. Execute the previous nodes, or this step (it runs what it needs).'}
            </p>
          ) : (
            <ItemsView items={items} mode={mode} />
          )}

          <div className="space-y-2 rounded-md border p-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Use custom input</Label>
              <Switch
                checked={Boolean(override) || editingOverride}
                onCheckedChange={(on) => {
                  if (on) setEditingOverride(true);
                  else {
                    setEditingOverride(false);
                    setInputOverride(nodeId, null);
                  }
                }}
              />
            </div>
            {(editingOverride || override) && (
              <JsonItemsEditor
                key={override ? 'set' : 'new'}
                initial={override ? itemsToText(override) : itemsToText(items.length ? items : [{ json: {} }])}
                saveLabel="Use as input"
                onSave={(next) => {
                  setInputOverride(nodeId, next);
                  setEditingOverride(false);
                  toast.success(`Custom input set: ${next.length} item(s)`);
                }}
              />
            )}
            <p className="text-[10px] text-muted-foreground">
              When on, "Execute step" runs only this node with these items instead of the upstream output.
            </p>
          </div>
        </>
      )}

      {WAITING_NODE_TYPES.has(node.data.type) && (
        <div className="space-y-1.5 rounded-md border p-2.5">
          <Label className="text-xs font-semibold">Simulated user replies</Label>
          <Textarea
            value={userReply ?? ''}
            onChange={(e) => setUserReply(nodeId, e.target.value === '' ? null : e.target.value)}
            placeholder={node.data.type.startsWith('gather') ? 'Digits, e.g. 1' : 'What the user answers, e.g. Yes'}
            rows={2}
            className="text-xs"
          />
          <p className="text-[10px] text-muted-foreground">
            This node waits for the user in a live conversation. One reply per line, used one per visit (for retry loops).
            Empty: the first visit uses the trigger's query, later visits pause the run.
          </p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Output
// ------------------------------------------------------------------

function RunStatus({ run }: { run: NodeRunData }): React.JSX.Element {
  const routedToFailure = run.status === 'success' && run.error;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      {run.waiting ? (
        <span className="flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-700">
          <Clock className="h-3 w-3" /> Waiting for user input
        </span>
      ) : run.status === 'error' ? (
        <span className="flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
          <AlertCircle className="h-3 w-3" /> Error
        </span>
      ) : routedToFailure ? (
        <span className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700">
          <AlertCircle className="h-3 w-3" /> Failure branch
        </span>
      ) : (
        <span className="flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-700">
          <CheckCircle2 className="h-3 w-3" /> Success
        </span>
      )}
      <span className="flex items-center gap-1 text-muted-foreground">
        <Clock className="h-3 w-3" /> {run.executionTime} ms
      </span>
      {run.attempts && run.attempts > 1 && <span className="text-muted-foreground">{run.attempts} attempts</span>}
      {run.simulated && <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-700">Simulated</span>}
      {run.pinned && <span className="rounded bg-violet-500/15 px-1.5 py-0.5 font-medium text-violet-700">Pinned data</span>}
      {run.reused && <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">From earlier run</span>}
    </div>
  );
}

export function NodeOutputPanel({ nodeId }: { nodeId: string }): React.JSX.Element {
  const node = useEditorStore((s) => s.nodes.find((n) => n.id === nodeId));
  const pinned = useEditorStore((s) => s.pinData[nodeId]);
  const setPinData = useEditorStore((s) => s.setPinData);
  const runs = useExecutionStore((s) => s.runData[nodeId]);
  const variables = useExecutionStore((s) => s.variables);
  const [mode, setMode] = React.useState<ItemsViewMode>('table');
  const [port, setPort] = React.useState<string | null>(null);
  const [runIndex, setRunIndex] = React.useState<number | null>(null);
  const [editingPin, setEditingPin] = React.useState(false);

  if (!node) return <></>;
  const def = getNodeDefinition(node.data.type);
  const handles = getOutputHandles(def, node.data.config);
  const run = runs?.[runIndex ?? runs.length - 1] ?? runs?.[runs.length - 1];

  // Ports: configured handles plus anything the run emitted (e.g. a terminal node's `main`).
  const portKeys = Array.from(new Set([...handles.map((h) => outputKey(h.id)), ...Object.keys(run?.outputs ?? {})]));
  const labelOf = (key: string): string => {
    const h = handles.find((x) => outputKey(x.id) === key);
    return h?.label || (key === 'main' ? 'Output' : key);
  };
  const firstWithData = portKeys.find((k) => (run?.outputs[k]?.length ?? 0) > 0) ?? portKeys[0] ?? 'main';
  const activePort = port && portKeys.includes(port) ? port : firstWithData;
  const items = run?.outputs[activePort] ?? [];
  const userVars = Object.fromEntries(Object.entries(variables).filter(([k]) => !k.startsWith('__')));
  const transcript = Array.isArray(variables.__transcript) ? (variables.__transcript as Array<Record<string, unknown>>) : [];

  return (
    <div className="space-y-4">
      {/* Pin data */}
      <div className="flex items-center justify-between rounded-md border p-2">
        <span className="text-[11px] text-muted-foreground">
          {pinned ? `${pinned.length} pinned item(s) replace this node in runs` : 'Pin output to reuse it without running the node'}
        </span>
        <div className="flex gap-1">
          {pinned ? (
            <>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditingPin((v) => !v)}>
                Edit
              </Button>
              <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={() => setPinData(nodeId, null)}>
                <PinOff className="h-3.5 w-3.5" /> Unpin
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 gap-1 text-xs"
              onClick={() => {
                if (items.length) {
                  setPinData(nodeId, items);
                  toast.success(`Pinned ${items.length} item(s) (save the workflow to keep them)`);
                } else setEditingPin(true);
              }}
            >
              <Pin className="h-3.5 w-3.5" /> {items.length ? 'Pin output' : 'Set pinned data'}
            </Button>
          )}
        </div>
      </div>
      {editingPin && (
        <JsonItemsEditor
          initial={itemsToText(pinned ?? (items.length ? items : [{ json: {} }]))}
          saveLabel="Save pinned data"
          onCancel={() => setEditingPin(false)}
          onSave={(next) => {
            setPinData(nodeId, next);
            setEditingPin(false);
          }}
        />
      )}

      {!run ? (
        <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
          No output yet. Click <strong>Execute step</strong> to run this node (and the nodes it needs), or execute the workflow.
        </p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <RunStatus run={run} />
            {runs && runs.length > 1 && (
              <select
                className="h-6 rounded border bg-background px-1 text-[11px]"
                value={runIndex ?? runs.length - 1}
                onChange={(e) => setRunIndex(Number(e.target.value))}
              >
                {runs.map((_r, i) => (
                  <option key={i} value={i}>
                    Run {i + 1} of {runs.length}
                  </option>
                ))}
              </select>
            )}
          </div>

          {run.error && (
            <div
              className={cn(
                'rounded-md border p-2.5 text-[11px]',
                run.status === 'error' ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-amber-500/40 bg-amber-500/10 text-amber-800',
              )}
            >
              <p className="font-semibold">{run.error.message}</p>
              {run.error.description && <p className="mt-0.5 opacity-80">{run.error.description}</p>}
            </div>
          )}

          {portKeys.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {portKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPort(k)}
                  className={cn(
                    'rounded-md border px-2 py-0.5 text-[11px]',
                    k === activePort ? 'border-primary bg-primary/10 text-primary' : 'text-muted-foreground',
                    (run.outputs[k]?.length ?? 0) === 0 && 'opacity-60',
                  )}
                >
                  {labelOf(k)} ({run.outputs[k]?.length ?? 0})
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              {labelOf(activePort)}
              <span className="ml-1.5 font-normal text-muted-foreground">
                {items.length} item{items.length === 1 ? '' : 's'}
              </span>
            </span>
            <ViewModeSwitch mode={mode} onChange={setMode} />
          </div>
          <ItemsView items={items} mode={mode} />

          {run.logs.length > 0 && (
            <div className="space-y-1">
              <Label className="flex items-center gap-1.5 text-xs font-semibold">
                <ScrollText className="h-3.5 w-3.5" /> Logs
              </Label>
              <ul className="max-h-40 space-y-0.5 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[10.5px]">
                {run.logs.map((l, i) => (
                  <li
                    key={i}
                    className={cn(
                      l.level === 'error' && 'text-destructive',
                      l.level === 'warn' && 'text-amber-700',
                      l.level === 'debug' && 'text-muted-foreground',
                    )}
                  >
                    [{l.level}] {l.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {(Object.keys(userVars).length > 0 || transcript.length > 0) && (
        <details className="rounded-md border p-2 text-[11px]">
          <summary className="cursor-pointer font-semibold">
            <RotateCcw className="mr-1 inline h-3 w-3" />
            Run state: {Object.keys(userVars).length} variable(s), {transcript.length} message(s)
          </summary>
          {transcript.length > 0 && (
            <ul className="mt-2 space-y-1">
              {transcript.map((m, i) => (
                <li key={i} className={cn('rounded px-2 py-1', m.from === 'user' ? 'ml-6 bg-primary/10' : 'mr-6 bg-muted')}>
                  <span className="font-semibold">{m.from === 'user' ? 'User' : 'Bot'}:</span>{' '}
                  {String(m.text ?? m.title ?? m.caption ?? m.type ?? '')}
                </li>
              ))}
            </ul>
          )}
          <pre className="mt-2 overflow-auto font-mono text-[10.5px]">{JSON.stringify(userVars, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
