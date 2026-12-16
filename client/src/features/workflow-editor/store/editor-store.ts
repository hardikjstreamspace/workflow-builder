import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import {
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Viewport,
} from '@xyflow/react';
import {
  getOutputHandles,
  type ExecutionItem,
  type Workflow,
  type WorkflowNodeData,
  type WorkflowStatus,
} from '@workflow-builder/shared';
import { getNodeDefinition } from '@/features/workflow-editor/nodes/node-registry';

/** Edges whose source port still exists on the node (ports can change with config). */
function isEdgeHandleValid(edge: Edge, nodes: Node<WorkflowNodeData>[]): boolean {
  const source = nodes.find((n) => n.id === edge.source);
  if (!source) return false;
  const handles = getOutputHandles(getNodeDefinition(source.data.type), source.data.config);
  return handles.some((h) => h.id === (edge.sourceHandle ?? null));
}

export interface HistorySnapshot {
  nodes: Node<WorkflowNodeData>[];
  edges: Edge[];
}

interface EditorState {
  // Workflow Metadata
  workflowId: string | null;
  workflowName: string;
  workflowDescription: string;
  workflowStatus: WorkflowStatus;
  workflowTags: string[];
  workflowVersion: number;

  // Flow State
  nodes: Node<WorkflowNodeData>[];
  edges: Edge[];
  viewport: Viewport;
  /** Pinned node outputs (saved with the workflow), keyed by node id. */
  pinData: Record<string, ExecutionItem[]>;

  // UI State
  selectedNodeId: string | null;
  isPaletteOpen: boolean;
  isConfigPanelOpen: boolean;
  isDirty: boolean;

  // History State
  past: HistorySnapshot[];
  future: HistorySnapshot[];

  // Actions - Initialization
  loadWorkflow: (workflow: Workflow) => void;
  resetWorkflow: (id?: string) => void;
  setMetadata: (meta: {
    name?: string;
    description?: string;
    status?: WorkflowStatus;
    tags?: string[];
  }) => void;
  markSaved: () => void;

  // Actions - Flow
  onNodesChange: (changes: NodeChange<Node<WorkflowNodeData>>[]) => void;
  onEdgesChange: (changes: EdgeChange<Edge>[]) => void;
  onConnect: (connection: Connection) => void;
  addNode: (node: Node<WorkflowNodeData>) => void;
  removeNode: (nodeId: string) => void;
  updateNodeData: (nodeId: string, partialData: Partial<WorkflowNodeData>) => void;
  setViewport: (viewport: Viewport) => void;
  setPinData: (nodeId: string, items: ExecutionItem[] | null) => void;

  // Actions - UI
  setSelectedNode: (nodeId: string | null) => void;
  togglePalette: () => void;
  toggleConfigPanel: () => void;
  setConfigPanelOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;

  // Actions - History
  pushToHistory: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

const MAX_HISTORY = 30;

export const useEditorStore = create<EditorState>()(
  immer((set, get) => ({
    workflowId: null,
    workflowName: 'Untitled Workflow',
    workflowDescription: '',
    workflowStatus: 'draft',
    workflowTags: [],
    workflowVersion: 1,

    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    pinData: {},

    selectedNodeId: null,
    isPaletteOpen: true,
    isConfigPanelOpen: false,
    isDirty: false,

    past: [],
    future: [],

    loadWorkflow: (workflow: Workflow) => {
      // Map shared nodes to react flow nodes
      const flowNodes: Node<WorkflowNodeData>[] = workflow.nodes.map((n) => ({
        id: n.id,
        type: 'custom',
        position: { x: n.position.x, y: n.position.y },
        data: {
          label: n.data.label,
          type: n.data.type,
          icon: n.data.icon,
          config: n.data.config || {},
          description: n.data.description,
        },
        selected: false,
      }));

      const flowEdges: Edge[] = workflow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        type: e.type || 'custom',
        animated: e.animated ?? true,
        label: e.label,
      }));

      set((state) => {
        state.workflowId = workflow.id;
        state.workflowName = workflow.name;
        state.workflowDescription = workflow.description;
        state.workflowStatus = workflow.status;
        state.workflowTags = workflow.tags || [];
        state.workflowVersion = workflow.version;
        state.nodes = flowNodes;
        state.edges = flowEdges;
        state.viewport = workflow.viewport || { x: 0, y: 0, zoom: 1 };
        state.pinData = workflow.pinData || {};
        state.selectedNodeId = null;
        state.isConfigPanelOpen = false;
        state.isDirty = false;
        state.past = [];
        state.future = [];
      });
    },

    resetWorkflow: (id?: string) => {
      set((state) => {
        state.workflowId = id || null;
        state.workflowName = 'Untitled Workflow';
        state.workflowDescription = '';
        state.workflowStatus = 'draft';
        state.workflowTags = [];
        state.workflowVersion = 1;
        state.nodes = [];
        state.edges = [];
        state.viewport = { x: 0, y: 0, zoom: 1 };
        state.pinData = {};
        state.selectedNodeId = null;
        state.isConfigPanelOpen = false;
        state.isDirty = false;
        state.past = [];
        state.future = [];
      });
    },

    setMetadata: (meta) => {
      set((state) => {
        if (meta.name !== undefined) state.workflowName = meta.name;
        if (meta.description !== undefined) state.workflowDescription = meta.description;
        if (meta.status !== undefined) state.workflowStatus = meta.status;
        if (meta.tags !== undefined) state.workflowTags = meta.tags;
        state.isDirty = true;
      });
    },

    markSaved: () => {
      set((state) => {
        state.isDirty = false;
      });
    },

    onNodesChange: (changes: NodeChange<Node<WorkflowNodeData>>[]) => {
      const currentNodes = get().nodes;
      const updatedNodes = applyNodeChanges(changes, currentNodes);

      // Check if any change was a removal or position drag end
      const hasStructuralChange = changes.some(
        (c) => c.type === 'remove' || (c.type === 'position' && !c.dragging)
      );

      // Only mark dirty for real changes, NOT for internal measurement 'dimensions' or 'select'
      const hasContentChange = changes.some(
        (c) => c.type === 'remove' || (c.type === 'position' && !c.dragging) || c.type === 'add'
      );

      if (hasStructuralChange) {
        get().pushToHistory();
      }

      set((state) => {
        state.nodes = updatedNodes;
        if (hasContentChange) {
          state.isDirty = true;
        }
      });
    },

    onEdgesChange: (changes: EdgeChange<Edge>[]) => {
      const currentEdges = get().edges;
      const updatedEdges = applyEdgeChanges(changes, currentEdges);

      // Only mark dirty for real edge modifications, NOT for 'select'
      const hasStructuralChange = changes.some((c) => c.type === 'remove' || c.type === 'add');
      if (hasStructuralChange) {
        get().pushToHistory();
      }

      set((state) => {
        state.edges = updatedEdges;
        if (hasStructuralChange) {
          state.isDirty = true;
        }
      });
    },

    onConnect: (connection: Connection) => {
      // Edge validation: no self-loops
      if (connection.source === connection.target) {
        return;
      }

      const currentEdges = get().edges;

      // No duplicate edges
      const isDuplicate = currentEdges.some(
        (e) =>
          e.source === connection.source &&
          e.target === connection.target &&
          e.sourceHandle === (connection.sourceHandle ?? null) &&
          e.targetHandle === (connection.targetHandle ?? null)
      );

      if (isDuplicate) {
        return;
      }

      get().pushToHistory();

      const newEdge: Edge = {
        id: `e_${connection.source}-${connection.target}_${Date.now()}`,
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        type: 'custom',
        animated: true,
      };

      set((state) => {
        state.edges = addEdge(newEdge, state.edges);
        state.isDirty = true;
      });
    },

    addNode: (node: Node<WorkflowNodeData>) => {
      get().pushToHistory();
      set((state) => {
        state.nodes.push(node);
        state.selectedNodeId = node.id;
        state.isConfigPanelOpen = true;
        state.isDirty = true;
      });
    },

    removeNode: (nodeId: string) => {
      get().pushToHistory();
      set((state) => {
        state.nodes = state.nodes.filter((n) => n.id !== nodeId);
        state.edges = state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
        delete state.pinData[nodeId];
        if (state.selectedNodeId === nodeId) {
          state.selectedNodeId = null;
          state.isConfigPanelOpen = false;
        }
        state.isDirty = true;
      });
    },

    updateNodeData: (nodeId: string, partialData: Partial<WorkflowNodeData>) => {
      set((state) => {
        const node = state.nodes.find((n) => n.id === nodeId);
        if (node) {
          // The config form always emits the complete config object, so replace it
          // (merging would resurrect fields the user cleared).
          node.data = {
            ...node.data,
            ...partialData,
            config: partialData.config ? { ...partialData.config } : node.data.config,
          };
          if (partialData.config) {
            // Drop edges attached to output ports that no longer exist
            // (e.g. a removed button, case or category).
            const nodesSnapshot = state.nodes as Node<WorkflowNodeData>[];
            state.edges = state.edges.filter(
              (e) => e.source !== nodeId || isEdgeHandleValid(e as Edge, nodesSnapshot)
            );
          }
          state.isDirty = true;
        }
      });
    },

    setViewport: (viewport: Viewport) => {
      set((state) => {
        state.viewport = viewport;
      });
    },

    setPinData: (nodeId: string, items: ExecutionItem[] | null) => {
      set((state) => {
        if (items) state.pinData[nodeId] = items;
        else delete state.pinData[nodeId];
        state.isDirty = true;
      });
    },

    setSelectedNode: (nodeId: string | null) => {
      set((state) => {
        state.selectedNodeId = nodeId;
        state.isConfigPanelOpen = Boolean(nodeId);
      });
    },

    togglePalette: () => {
      set((state) => {
        state.isPaletteOpen = !state.isPaletteOpen;
      });
    },

    toggleConfigPanel: () => {
      set((state) => {
        state.isConfigPanelOpen = !state.isConfigPanelOpen;
      });
    },

    setConfigPanelOpen: (open: boolean) => {
      set((state) => {
        state.isConfigPanelOpen = open;
      });
    },

    setPaletteOpen: (open: boolean) => {
      set((state) => {
        state.isPaletteOpen = open;
      });
    },

    pushToHistory: () => {
      const currentNodes = get().nodes;
      const currentEdges = get().edges;

      set((state) => {
        const snapshot: HistorySnapshot = {
          nodes: JSON.parse(JSON.stringify(currentNodes)),
          edges: JSON.parse(JSON.stringify(currentEdges)),
        };
        state.past = [...state.past.slice(-MAX_HISTORY + 1), snapshot];
        state.future = [];
      });
    },

    undo: () => {
      const past = get().past;
      if (past.length === 0) return;

      const previous = past[past.length - 1];
      if (!previous) return;

      const currentSnapshot: HistorySnapshot = {
        nodes: JSON.parse(JSON.stringify(get().nodes)),
        edges: JSON.parse(JSON.stringify(get().edges)),
      };

      set((state) => {
        state.past.pop();
        state.future.unshift(currentSnapshot);
        state.nodes = previous.nodes;
        state.edges = previous.edges;
        state.isDirty = true;
      });
    },

    redo: () => {
      const future = get().future;
      if (future.length === 0) return;

      const next = future[0];
      if (!next) return;

      const currentSnapshot: HistorySnapshot = {
        nodes: JSON.parse(JSON.stringify(get().nodes)),
        edges: JSON.parse(JSON.stringify(get().edges)),
      };

      set((state) => {
        state.future.shift();
        state.past.push(currentSnapshot);
        state.nodes = next.nodes;
        state.edges = next.edges;
        state.isDirty = true;
      });
    },

    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,
  }))
);
