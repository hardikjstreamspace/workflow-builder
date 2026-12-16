import * as React from 'react';
import { useParams } from 'react-router-dom';
import { useEditor } from '@/features/workflow-editor/hooks/use-editor';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { useExecutionStore } from '@/features/workflow-editor/store/execution-store';
import { EditorToolbar } from '@/features/workflow-editor/components/editor-toolbar';
import { NodePalette } from '@/features/workflow-editor/palette/node-palette';
import { FlowCanvas } from '@/features/workflow-editor/canvas/flow-canvas';
import { ConfigPanel } from '@/features/workflow-editor/config-panel/config-panel';
import { Loader2, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function WorkflowEditorPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { save, isSaving, isLoading, loadError } = useEditor(id);

  const isPaletteOpen = useEditorStore((state) => state.isPaletteOpen);
  const togglePalette = useEditorStore((state) => state.togglePalette);
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const pushToHistory = useEditorStore((state) => state.pushToHistory);

  // Execution results belong to one workflow (saving a new one keeps them).
  const prevIdRef = React.useRef<string | undefined>(undefined);
  React.useEffect(() => {
    if (prevIdRef.current !== 'new' && prevIdRef.current !== undefined) useExecutionStore.getState().reset();
    if (prevIdRef.current === undefined) useExecutionStore.getState().reset();
    prevIdRef.current = id;
  }, [id]);

  // Auto-layout algorithm: simple topological ranking
  const handleAutoLayout = React.useCallback(() => {
    if (nodes.length === 0) return;

    pushToHistory();

    // Workflows can contain cycles (loop bodies, "retry" branches back to a
    // question). Find the edges that close a cycle with a DFS and ignore them,
    // then rank the remaining acyclic graph by longest path.
    const ids = nodes.map((n) => n.id);
    const adj: Record<string, string[]> = {};
    ids.forEach((id) => (adj[id] = []));
    edges.forEach((e) => {
      if (adj[e.source] && adj[e.target] !== undefined && e.source !== e.target) adj[e.source]!.push(e.target);
    });

    const hasIncoming = new Set(edges.map((e) => e.target));
    const roots = ids.filter((id) => !hasIncoming.has(id));
    const state: Record<string, 0 | 1 | 2> = {}; // 0 new, 1 on stack, 2 done
    const forward: Record<string, string[]> = {};
    ids.forEach((id) => (forward[id] = []));
    const order: string[] = []; // reverse post-order = topological order of the DAG

    const visit = (start: string): void => {
      // Iterative DFS so large graphs cannot overflow the call stack.
      const stack: Array<{ id: string; i: number }> = [{ id: start, i: 0 }];
      state[start] = 1;
      while (stack.length) {
        const top = stack[stack.length - 1]!;
        const next = adj[top.id]![top.i++];
        if (next === undefined) {
          state[top.id] = 2;
          order.push(top.id);
          stack.pop();
        } else if (state[next] === 1) {
          // back edge: closes a cycle, ignored for layout
        } else {
          forward[top.id]!.push(next);
          if (!state[next]) {
            state[next] = 1;
            stack.push({ id: next, i: 0 });
          }
        }
      }
    };
    [...roots, ...ids].forEach((id) => {
      if (!state[id]) visit(id);
    });

    const layer: Record<string, number> = {};
    ids.forEach((id) => (layer[id] = 0));
    for (const id of order.reverse()) {
      for (const next of forward[id]!) layer[next] = Math.max(layer[next]!, layer[id]! + 1);
    }

    // Group nodes by layer
    const layersMap: Record<number, string[]> = {};
    Object.entries(layer).forEach(([nodeId, l]) => {
      if (!layersMap[l]) layersMap[l] = [];
      layersMap[l]!.push(nodeId);
    });

    // Space nodes by their real rendered size: nodes with labelled branches
    // (buttons, cases, DTMF options) are much taller than a plain node.
    const COLUMN_GAP = 120;
    const ROW_GAP = 60;
    const START_X = 100;
    const START_Y = 100;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const sizeOf = (id: string): { w: number; h: number } => {
      const n = byId.get(id);
      return {
        w: n?.measured?.width ?? n?.width ?? 260,
        h: n?.measured?.height ?? n?.height ?? 100,
      };
    };

    // Order each column by the average row of its parents to reduce crossings.
    const parentsOf: Record<string, string[]> = {};
    edges.forEach((e) => (parentsOf[e.target] ??= []).push(e.source));
    const rowIndex: Record<string, number> = {};
    const layerKeys = Object.keys(layersMap).map(Number).sort((a, b) => a - b);
    for (const l of layerKeys) {
      const col = layersMap[l]!;
      const score = (id: string): number => {
        const ps = (parentsOf[id] ?? []).filter((p) => rowIndex[p] !== undefined && (layer[p] ?? 0) < l);
        return ps.length ? ps.reduce((sum, p) => sum + rowIndex[p]!, 0) / ps.length : (byId.get(id)?.position.y ?? 0) / 1000;
      };
      col.sort((a, b) => score(a) - score(b));
      col.forEach((id, idx) => (rowIndex[id] = idx));
    }

    // Column x from the widest node of each previous column; rows stacked by height,
    // each column centred against the tallest one.
    const colX: Record<number, number> = {};
    const colHeight: Record<number, number> = {};
    let x = START_X;
    for (const l of layerKeys) {
      const col = layersMap[l]!;
      colX[l] = x;
      x += Math.max(...col.map((id) => sizeOf(id).w)) + COLUMN_GAP;
      colHeight[l] = col.reduce((sum, id) => sum + sizeOf(id).h, 0) + ROW_GAP * (col.length - 1);
    }
    const tallest = Math.max(...Object.values(colHeight));

    const positions: Record<string, { x: number; y: number }> = {};
    for (const l of layerKeys) {
      let y = START_Y + (tallest - colHeight[l]!) / 2;
      for (const id of layersMap[l]!) {
        positions[id] = { x: colX[l]!, y };
        y += sizeOf(id).h + ROW_GAP;
      }
    }

    const updatedNodes = nodes.map((node) => ({ ...node, position: positions[node.id] ?? node.position }));

    useEditorStore.setState((state) => {
      state.nodes = updatedNodes;
      state.isDirty = true;
    });
  }, [nodes, edges, pushToHistory]);

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-2">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Loading workflow...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background">
        <div className="max-w-md rounded-xl border bg-card p-6 text-center shadow-lg">
          <h2 className="text-lg font-semibold text-destructive">Failed to Load Workflow</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {loadError.message || 'Workflow could not be found or you do not have permission to access it.'}
          </p>
          <Button className="mt-4" onClick={() => window.location.href = '/workflows'}>
            Back to Workflows
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col bg-background">
      {/* Top Editor Toolbar */}
      <EditorToolbar
        onSave={save}
        isSaving={isSaving}
        onAutoLayout={handleAutoLayout}
      />

      {/* Main Workspace: Palette, Canvas, Config Panel */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Toggle button to open palette when collapsed */}
        {!isPaletteOpen && (
          <Button
            variant="outline"
            size="icon"
            className="absolute left-4 top-4 z-20 h-9 w-9 bg-card shadow-md"
            onClick={togglePalette}
            title="Open Node Palette"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        )}

        {/* Left Palette */}
        <NodePalette />

        {/* Central Canvas */}
        <div className="relative flex-1 overflow-hidden">
          <FlowCanvas onSave={save} />
        </div>

        {/* Right Configuration Panel */}
        <ConfigPanel />
      </div>
    </div>
  );
}
