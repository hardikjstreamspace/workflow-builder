// ============================================================
// Execution model (n8n-style)
//
// Data flows between nodes as arrays of items. Each item carries a
// `json` payload (plus optional binary and lineage). A node run
// receives the items that arrived on its input and emits items on
// each of its output ports.
// ============================================================

export interface ExecutionBinaryData {
  data: string;
  mimeType: string;
  fileName?: string;
}

export interface PairedItem {
  item: number;
  input?: number;
}

export interface ExecutionItem {
  json: Record<string, unknown>;
  binary?: Record<string, ExecutionBinaryData>;
  pairedItem?: PairedItem | PairedItem[];
  /** Set on items routed to the failure branch. */
  error?: { message: string; type?: string };
}

/** Port key used for the default (unnamed) output. */
export const MAIN_OUTPUT = 'main';

export type ExecutionStatus = 'running' | 'success' | 'error' | 'canceled' | 'waiting';
export type NodeRunStatus = 'success' | 'error';
export type ExecutionMode = 'workflow' | 'node';

export interface NodeRunSource {
  /** Node that produced the input. */
  previousNode: string;
  /** Output port on that node (`main` for the default port). */
  previousNodeOutput: string;
}

export interface NodeRunLog {
  level: 'info' | 'warn' | 'error' | 'debug';
  message: string;
  time: string;
}

export interface NodeRunData {
  nodeId: string;
  nodeLabel: string;
  nodeType: string;
  /** 0-based index of this run of the node within the execution. */
  runIndex: number;
  status: NodeRunStatus;
  startedAt: string;
  executionTime: number;
  /** Where the input came from (empty for trigger nodes). */
  source: NodeRunSource[];
  inputItems: ExecutionItem[];
  /** Items per output port: `main` for the default port, otherwise the handle id. */
  outputs: Record<string, ExecutionItem[]>;
  error?: { message: string; description?: string; stack?: string };
  logs: NodeRunLog[];
  /** True when no live backend exists and the output was simulated. */
  simulated?: boolean;
  /** True when the output came from pinned data rather than running the node. */
  pinned?: boolean;
  /** True when the output was reused from an earlier run (partial execution). */
  reused?: boolean;
  /** How many attempts were needed (retry on fail). */
  attempts?: number;
  /** The node stopped the run because it is waiting for user input. */
  waiting?: boolean;
}

export interface ExecutionResult {
  id?: string;
  workflowId?: string;
  mode: ExecutionMode;
  status: ExecutionStatus;
  startedAt: string;
  finishedAt: string;
  /** Node the run was aimed at (node mode). */
  destinationNodeId?: string;
  /** Runs per node, in execution order. */
  runData: Record<string, NodeRunData[]>;
  /** Node ids in the order they ran. */
  executionOrder: string[];
  /** Workflow variables at the end of the run. */
  variables: Record<string, unknown>;
  /** Response produced by a Respond to Webhook / End node, if any. */
  response?: unknown;
  /** Set when status is `waiting`: the node waiting for the next user reply. */
  waitingNodeId?: string;
  error?: { message: string; nodeId?: string };
}

export interface ExecutionNodeInput {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data: {
    label: string;
    type: string;
    config: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export interface ExecutionEdgeInput {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface RunWorkflowRequest {
  /** Saved workflow id; when given, the execution is stored in its history. */
  workflowId?: string;
  /** Current (possibly unsaved) editor graph. */
  nodes: ExecutionNodeInput[];
  edges: ExecutionEdgeInput[];
  /** Run up to and including this node only ("Execute step"). */
  destinationNodeId?: string;
  /** Payload given to the trigger node (`$json` of the first node). */
  triggerData?: Record<string, unknown>;
  /** Pinned outputs per node: used instead of running the node. */
  pinData?: Record<string, ExecutionItem[]>;
  /** Earlier run results: reused for upstream nodes in node mode. */
  runData?: Record<string, NodeRunData[]>;
  /** Replace the input of the destination node with these items. */
  inputOverride?: ExecutionItem[];
  /**
   * Simulated user replies for nodes that wait for input, per node id.
   * A list gives one reply per visit (e.g. when a "wrong input" branch loops back).
   */
  userReplies?: Record<string, string | string[]>;
  /** Variables available before the run starts. */
  variables?: Record<string, unknown>;
}

export interface ExecutionSummary {
  id: string;
  workflowId: string;
  mode: ExecutionMode;
  status: ExecutionStatus;
  startedAt: string;
  finishedAt: string;
  destinationNodeId?: string;
  nodeCount: number;
  error?: { message: string; nodeId?: string };
}

/** Output port key for a resolved handle id (`null` = default port). */
export function outputKey(handleId: string | null | undefined): string {
  return handleId ?? MAIN_OUTPUT;
}

/** Latest run of a node, if any. */
export function lastRun(runData: Record<string, NodeRunData[]> | undefined, nodeId: string): NodeRunData | undefined {
  const runs = runData?.[nodeId];
  return runs && runs.length > 0 ? runs[runs.length - 1] : undefined;
}

/** Total items a run emitted across all ports. */
export function countOutputItems(run: NodeRunData | undefined): number {
  if (!run) return 0;
  return Object.values(run.outputs).reduce((n, items) => n + items.length, 0);
}
