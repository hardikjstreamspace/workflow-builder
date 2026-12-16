import type {
  ExecutionItem,
  ExecutionNodeInput,
  NodeTypeDefinition,
  ResolvedOutputHandle,
} from '@workflow-builder/shared';
import type { ExpressionScope } from './expression';
import type { Obj } from './utils';

export interface LoopState {
  label: string;
  values: unknown[];
  index: number;
  results: ExecutionItem[];
  broken: boolean;
  counterVariable: string;
  responseVariable: string;
  responseListVariable: string;
}

export interface NodeExecContext {
  node: ExecutionNodeInput;
  def: NodeTypeDefinition;
  config: Obj;
  items: ExecutionItem[];
  handles: ResolvedOutputHandle[];
  vars: Obj;
  sys: Obj;
  loops: Record<string, Obj>;
  loopStates: Map<string, LoopState>;
  userReply?: string;
  /** True when the node already ran earlier in this execution (e.g. a retry loop). */
  isRevisit: boolean;
  executionId: string;
  scope: (itemIndex: number) => ExpressionScope;
  resolve: <T>(value: T, itemIndex?: number) => T;
  resolveVar: (value: unknown, itemIndex?: number) => unknown;
  log: (level: 'info' | 'warn' | 'error' | 'debug', message: string) => void;
}

export interface LoopSignal {
  kind: 'break' | 'continue';
  /** Loop label from the Break / Continue node (empty = innermost loop). */
  label: string;
  items: ExecutionItem[];
}

export interface NodeExecOutcome {
  /** Items per output port key (`main` = default port). */
  outputs: Record<string, ExecutionItem[]>;
  simulated?: boolean;
  /** Response for the caller (Respond to Webhook, End, Tool Return...). */
  response?: unknown;
  loopSignal?: LoopSignal;
}

/** Thrown by nodes that need a user reply which the test run does not have. */
export class WaitingForInput extends Error {
  constructor() {
    super('Waiting for user input');
  }
}

export type NodeExecutor = (ctx: NodeExecContext) => Promise<NodeExecOutcome>;
