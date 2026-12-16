import { create } from 'zustand';
import type {
  ExecutionItem,
  ExecutionResult,
  NodeRunData,
  RunWorkflowRequest,
} from '@workflow-builder/shared';
import { executionsApi } from '@/api/executions';
import { useEditorStore } from '@/features/workflow-editor/store/editor-store';
import { toast } from '@/components/ui/toast';

interface ExecutionState {
  /** Result of the latest run (workflow or node) shown on the canvas. */
  lastExecution: ExecutionResult | null;
  /** Run data merged across node runs, like n8n keeps per-node results between "Execute step" runs. */
  runData: Record<string, NodeRunData[]>;
  variables: Record<string, unknown>;
  isRunning: boolean;
  /** Node being executed in node mode (null for a workflow run). */
  runningNodeId: string | null;

  /** Test payload for the trigger node (JSON text). */
  triggerDataText: string;
  /** Simulated user replies for nodes that wait for input. */
  userReplies: Record<string, string>;
  /** Custom input items per node, used instead of the upstream output. */
  inputOverrides: Record<string, ExecutionItem[]>;

  setTriggerDataText: (text: string) => void;
  setUserReply: (nodeId: string, reply: string | null) => void;
  setInputOverride: (nodeId: string, items: ExecutionItem[] | null) => void;
  runWorkflow: () => Promise<ExecutionResult | null>;
  runNode: (nodeId: string) => Promise<ExecutionResult | null>;
  showExecution: (execution: ExecutionResult) => void;
  clear: () => void;
  /** Forget everything (when another workflow is opened). */
  reset: () => void;
}

function parseTriggerData(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  const parsed = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Test data must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function graph(): Pick<RunWorkflowRequest, 'nodes' | 'edges' | 'pinData' | 'workflowId'> {
  const s = useEditorStore.getState();
  return {
    workflowId: s.workflowId && s.workflowId !== 'new' ? s.workflowId : undefined,
    nodes: s.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: { label: n.data.label, type: n.data.type, config: n.data.config ?? {} },
    })),
    edges: s.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    })),
    pinData: s.pinData,
  };
}

/** Replies are typed one per line: send them as a list (one reply per visit). */
function repliesPayload(replies: Record<string, string>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(replies).map(([id, text]) => [id, text.split('\n').map((l) => l.trim()).filter(Boolean)]),
  );
}

function waitingMessage(result: ExecutionResult): string {
  const label = useEditorStore.getState().nodes.find((n) => n.id === result.waitingNodeId)?.data.label ?? result.waitingNodeId;
  return `Paused at "${label}": it needs another user reply. Add replies (one per line) in its Input tab.`;
}

function errorMessage(e: unknown): string {
  const ax = e as { response?: { data?: { message?: string } }; message?: string };
  return ax.response?.data?.message ?? ax.message ?? 'Execution failed';
}

export const useExecutionStore = create<ExecutionState>()((set, get) => ({
  lastExecution: null,
  runData: {},
  variables: {},
  isRunning: false,
  runningNodeId: null,
  triggerDataText: '{\n  "query": "Hello"\n}',
  userReplies: {},
  inputOverrides: {},

  setTriggerDataText: (text) => set({ triggerDataText: text }),
  setUserReply: (nodeId, reply) =>
    set((s) => {
      const next = { ...s.userReplies };
      if (reply === null) delete next[nodeId];
      else next[nodeId] = reply;
      return { userReplies: next };
    }),
  setInputOverride: (nodeId, items) =>
    set((s) => {
      const next = { ...s.inputOverrides };
      if (items === null) delete next[nodeId];
      else next[nodeId] = items;
      return { inputOverrides: next };
    }),

  runWorkflow: async () => {
    if (get().isRunning) return null;
    let triggerData: Record<string, unknown>;
    try {
      triggerData = parseTriggerData(get().triggerDataText);
    } catch (e) {
      toast.error(`Test data: ${(e as Error).message}`);
      return null;
    }
    set({ isRunning: true, runningNodeId: null });
    try {
      const result = await executionsApi.run({ ...graph(), triggerData, userReplies: repliesPayload(get().userReplies) });
      set({ lastExecution: result, runData: result.runData, variables: result.variables });
      if (result.status === 'success') toast.success(`Workflow executed: ${new Set(result.executionOrder).size} node(s) ran`);
      else if (result.status === 'waiting') toast.info(waitingMessage(result));
      else toast.error(result.error?.message ?? 'Workflow execution failed');
      return result;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      set({ isRunning: false, runningNodeId: null });
    }
  },

  runNode: async (nodeId) => {
    if (get().isRunning) return null;
    let triggerData: Record<string, unknown>;
    try {
      triggerData = parseTriggerData(get().triggerDataText);
    } catch (e) {
      toast.error(`Test data: ${(e as Error).message}`);
      return null;
    }
    // Reuse successful earlier results of upstream nodes (n8n partial execution).
    const reusable: Record<string, NodeRunData[]> = {};
    for (const [id, runs] of Object.entries(get().runData)) {
      if (id !== nodeId && runs.length && runs[runs.length - 1]!.status === 'success') reusable[id] = runs;
    }
    set({ isRunning: true, runningNodeId: nodeId });
    try {
      const result = await executionsApi.run({
        ...graph(),
        destinationNodeId: nodeId,
        triggerData,
        runData: reusable,
        inputOverride: get().inputOverrides[nodeId],
        userReplies: repliesPayload(get().userReplies),
        variables: get().variables,
      });
      set((s) => ({
        lastExecution: result,
        runData: { ...s.runData, ...result.runData },
        variables: result.variables,
      }));
      const run = result.runData[nodeId];
      const last = run?.[run.length - 1];
      if (result.status === 'waiting') toast.info(waitingMessage(result));
      else if (result.status === 'success') {
        toast.success(last?.error ? `Node ran; routed to failure branch: ${last.error.message}` : 'Node executed successfully');
      } else toast.error(result.error?.message ?? 'Node execution failed');
      return result;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    } finally {
      set({ isRunning: false, runningNodeId: null });
    }
  },

  showExecution: (execution) => set({ lastExecution: execution, runData: execution.runData, variables: execution.variables }),

  clear: () => set({ lastExecution: null, runData: {}, variables: {} }),
  reset: () => set({ lastExecution: null, runData: {}, variables: {}, userReplies: {}, inputOverrides: {} }),
}));
