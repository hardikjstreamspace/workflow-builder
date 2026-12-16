import * as React from 'react';
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
  type Node,
} from '@xyflow/react';
import * as LucideIcons from 'lucide-react';
import { AlertTriangle, CheckCircle2, Loader2, Pin, Play, XCircle } from 'lucide-react';
import {
  NODE_CATEGORIES,
  countOutputItems,
  lastRun,
  getOutputHandles,
  validateNodeConfig,
  type WorkflowNodeData,
} from '@workflow-builder/shared';
import { getNodeDefinition } from '@/features/workflow-editor/nodes/node-registry';
import { cn } from '@/lib/utils';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';

const ICONS = LucideIcons as unknown as Record<string, React.ComponentType<{ className?: string }>>;

export function CustomNode({ id, data, selected }: NodeProps<Node<WorkflowNodeData>>): React.JSX.Element {
  const definition = getNodeDefinition(data.type);
  const IconComponent = ICONS[data.icon || definition.icon] || LucideIcons.Box;
  const categoryLabel = NODE_CATEGORIES.find((c) => c.id === definition.category)?.label ?? definition.category;

  const handles = React.useMemo(() => getOutputHandles(definition, data.config), [definition, data.config]);
  const errors = React.useMemo(() => validateNodeConfig(definition, data.config), [definition, data.config]);

  // Ports change with config (buttons, cases...): let React Flow re-measure them.
  const updateNodeInternals = useUpdateNodeInternals();
  const handleSignature = handles.map((h) => `${h.id}:${h.label}`).join('|');
  React.useEffect(() => {
    updateNodeInternals(id);
  }, [id, handleSignature, updateNodeInternals]);

  const hasLabels = handles.some((h) => h.label);

  // Execution state (latest run of this node).
  const run = useExecutionStore((s) => lastRun(s.runData, id));
  const runCount = useExecutionStore((s) => s.runData[id]?.length ?? 0);
  const isRunningThis = useExecutionStore((s) => s.isRunning && (s.runningNodeId === id || s.runningNodeId === null));
  const isBusy = useExecutionStore((s) => s.isRunning);
  const runNode = useExecutionStore((s) => s.runNode);
  const isPinned = useEditorStore((s) => Boolean(s.pinData[id]));
  const itemCount = countOutputItems(run);
  const failed = run?.status === 'error';
  const toFailure = run?.status === 'success' && Boolean(run.error);

  return (
    <div
      className={cn(
        'group relative min-w-[220px] max-w-[280px] rounded-xl border bg-card shadow-md transition-all duration-200',
        selected
          ? 'border-primary ring-2 ring-primary/40 shadow-lg'
          : 'border-border/80 hover:border-primary/50 hover:shadow-md',
        !selected && run && !failed && !toFailure && 'ring-2 ring-emerald-500/60',
        !selected && (failed || toFailure) && (failed ? 'ring-2 ring-destructive/70' : 'ring-2 ring-amber-500/70'),
        isRunningThis && 'animate-pulse',
      )}
      style={{ borderLeftColor: definition.color, borderLeftWidth: '5px' }}
    >
      {/* Execute step (hover) */}
      <button
        type="button"
        className="nodrag absolute -top-3 right-2 hidden h-6 items-center gap-1 rounded-full border bg-background px-2 text-[10px] font-medium shadow-sm hover:bg-primary hover:text-primary-foreground group-hover:flex disabled:opacity-50"
        title="Execute step"
        disabled={isBusy}
        onClick={(e) => {
          e.stopPropagation();
          void runNode(id);
        }}
      >
        <Play className="h-3 w-3" /> Run
      </button>

      {/* Run badge */}
      {(run || isRunningThis || isPinned) && (
        <div className="absolute -bottom-3 left-3 flex items-center gap-1">
          {isRunningThis && (
            <span className="flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-[10px] shadow-sm">
              <Loader2 className="h-3 w-3 animate-spin" />
            </span>
          )}
          {run && !isRunningThis && (
            <span
              className={cn(
                'flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-[10px] font-medium shadow-sm',
                failed ? 'text-destructive' : toFailure ? 'text-amber-600' : 'text-emerald-600',
              )}
              title={run.error?.message ?? `${itemCount} item(s) in ${run.executionTime} ms`}
            >
              {failed ? <XCircle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
              {failed ? 'Error' : `${itemCount} item${itemCount === 1 ? '' : 's'}`}
              {runCount > 1 && <span className="text-muted-foreground">· {runCount} runs</span>}
              {run.simulated && <span className="text-sky-600">· sim</span>}
            </span>
          )}
          {isPinned && (
            <span className="flex items-center rounded-full border bg-violet-500/15 px-1.5 py-0.5 text-[10px] text-violet-700 shadow-sm" title="Pinned output">
              <Pin className="h-3 w-3" />
            </span>
          )}
        </div>
      )}

      {definition.inputs > 0 && (
        <Handle type="target" position={Position.Left} className="!h-3 !w-3 !-left-[7px]" />
      )}

      <div className="p-3">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm"
            style={{ backgroundColor: definition.color }}
          >
            <IconComponent className="h-4 w-4" />
          </div>

          <div className="flex-1 overflow-hidden">
            <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {categoryLabel}
            </span>
            <p className="truncate text-sm font-semibold text-foreground">{data.label || definition.label}</p>
          </div>

          {errors.length > 0 && (
            <span
              className="flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full bg-amber-500/15 px-1 text-[10px] font-semibold text-amber-600"
              title={errors.join('\n')}
            >
              <AlertTriangle className="h-3 w-3" />
              {errors.length}
            </span>
          )}
        </div>

        {data.description && (
          <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{data.description}</p>
        )}
      </div>

      {/* Output ports */}
      {handles.length > 0 && !hasLabels && (
        <div className="absolute -right-[7px] top-1/2 flex -translate-y-1/2 flex-col gap-3">
          {handles.map((h, i) => (
            <Handle
              key={h.id ?? `default-${i}`}
              type="source"
              position={Position.Right}
              id={h.id ?? undefined}
              className="!relative !right-0 !top-0 !h-3 !w-3 !translate-y-0"
            />
          ))}
        </div>
      )}

      {handles.length > 0 && hasLabels && (
        <div className="border-t">
          {handles.map((h, i) => (
            <div
              key={h.id ?? `default-${i}`}
              className="relative flex h-7 items-center justify-end pr-4 text-[11px] font-medium"
            >
              <span
                className={cn(
                  'truncate',
                  h.variant === 'error' ? 'text-amber-600' : 'text-muted-foreground',
                )}
              >
                {h.label || 'Next'}
              </span>
              <Handle
                type="source"
                position={Position.Right}
                id={h.id ?? undefined}
                className={cn('!h-3 !w-3 !-right-[7px]', h.variant === 'error' && '!bg-amber-500')}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
