import * as React from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from '@xyflow/react';
import { X } from 'lucide-react';
import { lastRun, outputKey } from '@workflow-builder/shared';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';

export function CustomEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
  label,
  source,
  target,
  sourceHandleId,
}: EdgeProps): React.JSX.Element {
  // Items that travelled along this edge in the latest run (n8n shows these counts on connections).
  const count = useExecutionStore((s) => {
    const targetRun = lastRun(s.runData, target);
    if (!targetRun) return null;
    const key = outputKey(sourceHandleId ?? null);
    const fromThis = targetRun.source.some((src) => src.previousNode === source && src.previousNodeOutput === key);
    if (!fromThis) return null;
    return lastRun(s.runData, source)?.outputs[key]?.length ?? null;
  });
  const { setEdges } = useReactFlow();
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const [isHovered, setIsHovered] = React.useState(false);

  const onEdgeClick = (e: React.MouseEvent): void => {
    e.stopPropagation();
    setEdges((edges) => edges.filter((edge) => edge.id !== id));
  };

  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          strokeWidth: isHovered ? 2.5 : 2,
          ...(count !== null ? { stroke: '#10b981' } : {}),
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan flex items-center gap-1 group/edge"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {count !== null && (
            <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-sm">
              {count} item{count === 1 ? '' : 's'}
            </span>
          )}
          {label && (
            <span className="rounded bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground border shadow-sm">
              {label}
            </span>
          )}

          <button
            onClick={onEdgeClick}
            className="flex h-5 w-5 items-center justify-center rounded-full bg-background border border-border text-muted-foreground opacity-0 shadow-sm transition-all hover:bg-destructive hover:text-destructive-foreground hover:border-destructive group-hover/edge:opacity-100"
            title="Delete connection"
            aria-label="Delete edge connection"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
