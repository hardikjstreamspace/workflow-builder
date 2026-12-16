import * as React from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  useReactFlow,
  ReactFlowProvider,
  type NodeTypes,
  type EdgeTypes,
  type Node,
} from '@xyflow/react';
import { CustomNode } from '@/features/workflow-editor/canvas/custom-node';
import { CustomEdge } from '@/features/workflow-editor/canvas/custom-edge';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { generateId } from '@/lib/utils';
import type { WorkflowNodeData } from '@workflow-builder/shared';
import { useTheme } from '@/hooks/use-theme';

const nodeTypes: NodeTypes = {
  custom: CustomNode,
};

const edgeTypes: EdgeTypes = {
  custom: CustomEdge,
};

export interface FlowCanvasProps {
  onSave?: () => Promise<unknown>;
}

function InnerFlowCanvas({ onSave }: FlowCanvasProps): React.JSX.Element {
  const { resolvedTheme } = useTheme();
  const reactFlow = useReactFlow();

  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const onConnect = useEditorStore((state) => state.onConnect);
  const addNode = useEditorStore((state) => state.addNode);
  const setSelectedNode = useEditorStore((state) => state.setSelectedNode);
  const setViewport = useEditorStore((state) => state.setViewport);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
  const removeNode = useEditorStore((state) => state.removeNode);

  // Drag over handler for HTML5 drag-and-drop
  const onDragOver = React.useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Drop handler
  const onDrop = React.useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const type = event.dataTransfer.getData('application/reactflow/type');
      const rawData = event.dataTransfer.getData('application/reactflow/data');

      if (!type || !rawData) return;

      const nodeData = JSON.parse(rawData) as WorkflowNodeData;

      // Project screen coordinates to flow canvas coordinates
      const position = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode: Node<WorkflowNodeData> = {
        id: generateId(type),
        type: 'custom',
        position,
        data: nodeData,
      };

      addNode(newNode);
    },
    [reactFlow, addNode]
  );

  // Selection handler
  const onNodeClick = React.useCallback(
    (_: React.MouseEvent, node: Node) => {
      setSelectedNode(node.id);
    },
    [setSelectedNode]
  );

  const onPaneClick = React.useCallback(() => {
    setSelectedNode(null);
  }, [setSelectedNode]);

  // Keyboard shortcuts
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if inside input/textarea
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }

      // Save: Ctrl+S or Cmd+S
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        onSave?.();
        return;
      }

      // Undo: Ctrl+Z
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') {
        e.preventDefault();
        undo();
        return;
      }

      // Redo: Ctrl+Y or Ctrl+Shift+Z
      if (
        ((e.ctrlKey || e.metaKey) && e.key === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'z')
      ) {
        e.preventDefault();
        redo();
        return;
      }

      // Delete: Delete or Backspace
      if (e.key === 'Delete' && selectedNodeId) {
        e.preventDefault();
        removeNode(selectedNodeId);
        return;
      }

      // Duplicate: Ctrl+D
      if ((e.ctrlKey || e.metaKey) && e.key === 'd' && selectedNodeId) {
        e.preventDefault();
        const nodeToDuplicate = nodes.find((n) => n.id === selectedNodeId);
        if (nodeToDuplicate) {
          const duplicated: Node<WorkflowNodeData> = {
            ...nodeToDuplicate,
            id: generateId(nodeToDuplicate.data.type),
            position: {
              x: nodeToDuplicate.position.x + 40,
              y: nodeToDuplicate.position.y + 40,
            },
            selected: true,
          };
          addNode(duplicated);
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo, onSave, selectedNodeId, removeNode, nodes, addNode]);

  return (
    <div className="relative h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        onMoveEnd={(_, viewport) => setViewport(viewport)}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={{
          type: 'custom',
          animated: true,
        }}
        fitView
        className="bg-muted/10"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={18}
          size={1.5}
          color={resolvedTheme === 'dark' ? '#334155' : '#cbd5e1'}
        />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          nodeStrokeWidth={3}
          nodeColor={(node) => {
            const n = node as Node<WorkflowNodeData>;
            if (n.data?.type?.includes('trigger')) return '#10b981';
            if (n.data?.type?.includes('if') || n.data?.type?.includes('switch')) return '#8b5cf6';
            return '#3b82f6';
          }}
          zoomable
          pannable
          position="bottom-right"
          className="!bottom-4 !right-4 !m-0"
        />
      </ReactFlow>
    </div>
  );
}

export function FlowCanvas(props: FlowCanvasProps): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <InnerFlowCanvas {...props} />
    </ReactFlowProvider>
  );
}
