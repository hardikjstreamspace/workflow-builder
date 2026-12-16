import { randomUUID } from 'crypto';
import {
  FAIL_BRANCH_HANDLE_ID,
  findNodeDefinition,
  getErrorStrategy,
  getOutputHandles,
  outputKey,
  supportsErrorHandling,
  validateNodeConfig,
  type ExecutionEdgeInput,
  type ExecutionItem,
  type ExecutionNodeInput,
  type ExecutionResult,
  type NodeRunData,
  type NodeRunLog,
  type NodeRunSource,
  type NodeTypeDefinition,
  type RunWorkflowRequest,
} from '@workflow-builder/shared';
import { resolveDeep, resolveVariableField, type ExpressionScope } from './expression';
import { EXECUTORS } from './executors';
import { WaitingForInput, type LoopState, type NodeExecContext, type NodeExecOutcome } from './types';
import { clip, isObj, sleep, toNumber, type Obj } from './utils';

/** Hard limits that keep a test run from hanging the server. */
const MAX_NODE_RUNS = 2000;
const MAX_RUNTIME_MS = 5 * 60 * 1000;

interface Task {
  nodeId: string;
  items: ExecutionItem[];
  source: NodeRunSource[];
}

class PauseExecution extends Error {
  constructor(public readonly nodeId: string) {
    super('Waiting for user input');
  }
}

class StopExecution extends Error {
  constructor(
    message: string,
    public readonly nodeId?: string,
  ) {
    super(message);
  }
}

const unknownDefinition = (type: string): NodeTypeDefinition => ({
  type,
  label: type,
  description: '',
  icon: 'Box',
  category: 'legacy',
  color: '#64748b',
  inputs: 1,
  outputs: 1,
  fields: [],
});

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * Runs a workflow graph (or the part of it needed to reach one node) the way
 * n8n does: items flow along edges, each node run receives the items on its
 * input and emits items per output port, and every run is recorded.
 */
export class WorkflowRunner {
  private readonly nodes = new Map<string, ExecutionNodeInput>();
  private readonly defs = new Map<string, NodeTypeDefinition>();
  private readonly outgoing = new Map<string, ExecutionEdgeInput[]>();
  private readonly incoming = new Map<string, ExecutionEdgeInput[]>();
  private readonly runData: Record<string, NodeRunData[]> = {};
  private readonly order: string[] = [];
  private readonly vars: Obj;
  private readonly sys: Obj;
  private readonly loops: Record<string, Obj> = {};
  private readonly loopStates = new Map<string, LoopState>();
  private response: unknown;
  private runs = 0;
  private readonly started = Date.now();
  readonly executionId: string;

  constructor(private readonly req: RunWorkflowRequest, executionId?: string) {
    this.executionId = executionId ?? randomUUID();
    for (const n of req.nodes) {
      this.nodes.set(n.id, n);
      this.defs.set(n.id, findNodeDefinition(n.data.type) ?? unknownDefinition(n.data.type));
    }
    for (const e of req.edges) {
      if (!this.nodes.has(e.source) || !this.nodes.has(e.target)) continue;
      (this.outgoing.get(e.source) ?? this.outgoing.set(e.source, []).get(e.source)!).push(e);
      (this.incoming.get(e.target) ?? this.incoming.set(e.target, []).get(e.target)!).push(e);
    }
    const trigger = req.triggerData ?? {};
    this.vars = { ...(req.variables ?? {}) };
    delete this.vars.__transcript;
    this.sys = {
      query: trigger.query ?? trigger.message ?? trigger.text ?? '',
      user_id: trigger.user_id ?? trigger.userId ?? 'test-user',
      __userId_: trigger.user_id ?? 'test-user',
      __sessionId_: this.executionId,
      __uuid_: randomUUID(),
      __date_: new Date().toISOString(),
      __today_: new Date().toISOString().slice(0, 10),
      __flowId_: req.workflowId ?? '',
      __platform_: trigger.platform ?? 'web',
      __now_: trigger.__now,
      ...(isObj(trigger.sys) ? trigger.sys : {}),
    };
  }

  async run(): Promise<ExecutionResult> {
    const startedAt = new Date(this.started).toISOString();
    let error: ExecutionResult['error'];
    let waitingNodeId: string | undefined;
    try {
      const stack = this.initialTasks();
      while (stack.length > 0) {
        const task = stack.pop()!;
        const next = await this.runTask(task);
        // Depth-first like n8n v1: the first output edge runs first.
        for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]!);
      }
    } catch (e) {
      if (e instanceof PauseExecution) waitingNodeId = e.nodeId;
      else {
        const err = e as StopExecution;
        error = { message: err.message, nodeId: err.nodeId };
      }
    }
    return {
      id: this.executionId,
      workflowId: this.req.workflowId,
      mode: this.req.destinationNodeId ? 'node' : 'workflow',
      status: error ? 'error' : waitingNodeId ? 'waiting' : 'success',
      startedAt,
      finishedAt: new Date().toISOString(),
      destinationNodeId: this.req.destinationNodeId,
      runData: this.runData,
      executionOrder: this.order,
      variables: this.vars,
      response: this.response,
      waitingNodeId,
      error,
    };
  }

  // ----------------------------------------------------------------
  // Planning
  // ----------------------------------------------------------------

  private isTrigger(id: string): boolean {
    return (this.defs.get(id)?.inputs ?? 1) === 0;
  }

  private triggerItems(): ExecutionItem[] {
    return [{ json: { ...(this.req.triggerData ?? {}) } }];
  }

  /** Nodes that can reach `target` (cycles allowed). */
  private ancestors(target: string): Set<string> {
    const seen = new Set<string>();
    const queue = [target];
    while (queue.length) {
      const id = queue.shift()!;
      for (const e of this.incoming.get(id) ?? []) {
        if (!seen.has(e.source)) {
          seen.add(e.source);
          queue.push(e.source);
        }
      }
    }
    seen.delete(target);
    return seen;
  }

  /** Nodes allowed to run (undefined = all). Set in node mode. */
  private allowed?: Set<string>;

  private initialTasks(): Task[] {
    const dest = this.req.destinationNodeId;
    if (!dest) {
      const triggers = [...this.nodes.keys()].filter((id) => this.isTrigger(id));
      const starts = triggers.length
        ? triggers
        : [...this.nodes.keys()].filter((id) => (this.incoming.get(id) ?? []).length === 0);
      if (starts.length === 0) throw new StopExecution('The workflow has no trigger node to start from.');
      const start = starts.sort((a, b) => (this.nodes.get(a)!.position?.x ?? 0) - (this.nodes.get(b)!.position?.x ?? 0))[0]!;
      return [{ nodeId: start, items: this.triggerItems(), source: [] }];
    }

    if (!this.nodes.has(dest)) throw new StopExecution(`Node "${dest}" is not in the workflow.`);

    // Test the node on its own with the given input.
    if (this.req.inputOverride) {
      this.allowed = new Set([dest]);
      return [{ nodeId: dest, items: this.req.inputOverride, source: [] }];
    }
    if (this.isTrigger(dest) || (this.incoming.get(dest) ?? []).length === 0) {
      this.allowed = new Set([dest]);
      return [{ nodeId: dest, items: this.triggerItems(), source: [] }];
    }

    // Partial execution: walk back from the destination; stop at nodes whose
    // output is pinned or known from an earlier run and reuse that output.
    const allowed = new Set<string>([dest]);
    const reusable: string[] = [];
    const triggers: string[] = [];
    const queue = [dest];
    const seen = new Set<string>([dest]);
    while (queue.length) {
      const id = queue.shift()!;
      for (const e of this.incoming.get(id) ?? []) {
        const src = e.source;
        if (seen.has(src)) continue;
        seen.add(src);
        if (this.req.pinData?.[src]?.length || this.req.runData?.[src]?.length) {
          reusable.push(src);
          continue;
        }
        allowed.add(src);
        if (this.isTrigger(src) || (this.incoming.get(src) ?? []).length === 0) triggers.push(src);
        else queue.push(src);
      }
    }
    this.allowed = allowed;

    const tasks: Task[] = [];
    for (const id of reusable) tasks.push(...this.emitStored(id));
    for (const id of triggers) tasks.push({ nodeId: id, items: this.triggerItems(), source: [] });
    if (tasks.length === 0) {
      // Upstream nodes never ran and lead to no trigger: run the node with an empty item.
      return [{ nodeId: dest, items: [{ json: {} }], source: [] }];
    }
    return tasks.reverse();
  }

  /** Record a pinned / earlier output for a node and return the tasks it feeds. */
  private emitStored(nodeId: string): Task[] {
    const node = this.nodes.get(nodeId)!;
    const pinned = this.req.pinData?.[nodeId];
    let outputs: Record<string, ExecutionItem[]>;
    let run: NodeRunData;
    if (pinned?.length) {
      outputs = { [this.defaultPort(nodeId)]: pinned };
      run = this.makeRun(node, [], [], outputs, { pinned: true });
    } else {
      const prev = this.req.runData![nodeId]!;
      const last = prev[prev.length - 1]!;
      outputs = last.outputs;
      run = { ...last, runIndex: 0, reused: true };
    }
    this.record(nodeId, run);
    return this.routeOutputs(nodeId, outputs);
  }

  // ----------------------------------------------------------------
  // Execution
  // ----------------------------------------------------------------

  private defaultPort(nodeId: string): string {
    const def = this.defs.get(nodeId)!;
    const handles = getOutputHandles(def, this.nodes.get(nodeId)!.data.config);
    const h = handles.find((x) => x.id !== FAIL_BRANCH_HANDLE_ID && !(x.id ?? '').includes(':'));
    return outputKey(h ? h.id : null);
  }

  private makeRun(
    node: ExecutionNodeInput,
    items: ExecutionItem[],
    source: NodeRunSource[],
    outputs: Record<string, ExecutionItem[]>,
    extra: Partial<NodeRunData> = {},
  ): NodeRunData {
    return {
      nodeId: node.id,
      nodeLabel: node.data.label,
      nodeType: node.data.type,
      runIndex: this.runData[node.id]?.length ?? 0,
      status: 'success',
      startedAt: new Date().toISOString(),
      executionTime: 0,
      source,
      inputItems: clip(items),
      outputs: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, clip(v)])),
      logs: [],
      ...extra,
    };
  }

  private record(nodeId: string, run: NodeRunData): void {
    (this.runData[nodeId] ??= []).push(run);
    this.order.push(nodeId);
  }

  private nodeItems = (ref: string): ExecutionItem[] | undefined => {
    let id = this.nodes.has(ref) ? ref : undefined;
    if (!id) {
      const want = slug(ref);
      for (const n of this.nodes.values()) {
        if (n.data.label === ref || slug(n.data.label) === want) {
          id = n.id;
          break;
        }
      }
    }
    const runs = id ? this.runData[id] : undefined;
    const last = runs?.[runs.length - 1];
    return last ? Object.values(last.outputs).flat() : undefined;
  };

  private scopeFor(items: ExecutionItem[]) {
    return (itemIndex: number): ExpressionScope => ({
      items,
      itemIndex,
      vars: this.vars,
      sys: this.sys,
      loops: this.loops,
      nodeItems: this.nodeItems,
      executionId: this.executionId,
      mode: this.req.destinationNodeId ? 'node' : 'workflow',
    });
  }

  private async runTask(task: Task): Promise<Task[]> {
    if (++this.runs > MAX_NODE_RUNS) throw new StopExecution(`Stopped after ${MAX_NODE_RUNS} node runs (possible infinite loop).`, task.nodeId);
    if (Date.now() - this.started > MAX_RUNTIME_MS) throw new StopExecution('Execution exceeded 5 minutes.', task.nodeId);

    const node = this.nodes.get(task.nodeId)!;
    const def = this.defs.get(task.nodeId)!;
    const isDestination = this.req.destinationNodeId === task.nodeId;

    // Pinned data replaces the node (except the node being tested in node mode).
    const pinned = this.req.pinData?.[task.nodeId];
    if (pinned?.length && !isDestination) {
      const outputs = { [this.defaultPort(task.nodeId)]: pinned };
      this.record(task.nodeId, this.makeRun(node, task.items, task.source, outputs, { pinned: true }));
      return this.routeOutputs(task.nodeId, outputs);
    }

    const config = node.data.config ?? {};
    const handles = getOutputHandles(def, config);
    const logs: NodeRunLog[] = [];
    const scope = this.scopeFor(task.items);
    const ctx: NodeExecContext = {
      node,
      def,
      config,
      items: task.items,
      handles,
      vars: this.vars,
      sys: this.sys,
      loops: this.loops,
      loopStates: this.loopStates,
      userReply: this.replyFor(task.nodeId),
      isRevisit: (this.runData[task.nodeId]?.length ?? 0) > 0,
      executionId: this.executionId,
      scope,
      resolve: (value, i = 0) => resolveDeep(value, scope(i)),
      resolveVar: (value, i = 0) => resolveVariableField(value, scope(i)),
      log: (level, message) => logs.push({ level, message, time: new Date().toISOString() }),
    };

    for (const issue of validateNodeConfig(def, config)) ctx.log('warn', `Configuration issue: ${issue}`);

    const executor = EXECUTORS[node.data.type];
    const started = Date.now();
    const startedAt = new Date(started).toISOString();
    const retry = isObj(config.retry_config) ? (config.retry_config as Obj) : {};
    const canRetry = supportsErrorHandling(def) && Boolean(retry.retry_enabled);
    const attemptsAllowed = canRetry ? Math.max(1, (toNumber(retry.max_retries) ?? 3) + 1) : 1;
    const retryWait = Math.min(toNumber(retry.retry_interval) ?? 1000, 5000);

    let outcome: NodeExecOutcome | undefined;
    let waiting = false;
    let failure: Error | undefined;
    let attempts = 0;
    while (attempts < attemptsAllowed) {
      attempts++;
      try {
        if (!executor) throw new Error(`Node type "${node.data.type}" cannot be executed.`);
        outcome = await executor(ctx);
        failure = undefined;
        break;
      } catch (e) {
        if (e instanceof WaitingForInput) {
          waiting = true;
          break;
        }
        failure = e instanceof Error ? e : new Error(String(e));
        ctx.log('error', `Attempt ${attempts} failed: ${failure.message}`);
        if (attempts < attemptsAllowed) await sleep(retryWait);
      }
    }

    const base = {
      startedAt,
      executionTime: Date.now() - started,
      logs,
      attempts,
      runIndex: this.runData[node.id]?.length ?? 0,
    };

    if (waiting) {
      ctx.log('info', 'No reply left for this visit: the run pauses here, as a live conversation would wait for the user.');
      this.record(node.id, { ...this.makeRun(node, task.items, task.source, {}), ...base, waiting: true });
      throw new PauseExecution(node.id);
    }

    if (failure) {
      const strategy = getErrorStrategy(def, config);
      if (strategy === 'fail-branch') {
        const errItems = (task.items.length ? task.items : [{ json: {} }]).map((it, i) => ({
          json: { ...it.json, error_message: failure!.message, error_type: failure!.name === 'Error' ? 'NodeError' : failure!.name },
          error: { message: failure!.message },
          pairedItem: { item: i },
        }));
        const outputs = { [FAIL_BRANCH_HANDLE_ID]: errItems };
        this.record(node.id, {
          ...this.makeRun(node, task.items, task.source, outputs),
          ...base,
          error: { message: failure.message, description: 'Routed to the failure branch' },
        });
        return this.routeOutputs(node.id, outputs);
      }
      this.record(node.id, {
        ...this.makeRun(node, task.items, task.source, {}),
        ...base,
        status: 'error',
        error: { message: failure.message, stack: failure.stack?.split('\n').slice(0, 6).join('\n') },
      });
      throw new StopExecution(`${node.data.label}: ${failure.message}`, node.id);
    }

    const result = outcome!;
    if (result.response !== undefined) this.response = result.response;
    this.record(node.id, {
      ...this.makeRun(node, task.items, task.source, result.outputs),
      ...base,
      simulated: result.simulated || undefined,
    });

    if (result.loopSignal) return this.handleLoopSignal(node.id, result.loopSignal.kind, result.loopSignal.label, result.loopSignal.items);
    if (isDestination) return [];
    return this.routeOutputs(node.id, result.outputs);
  }

  private readonly replyVisits = new Map<string, number>();

  /** Next simulated reply for a waiting node (a list gives one reply per visit). */
  private replyFor(nodeId: string): string | undefined {
    const value = this.req.userReplies?.[nodeId];
    const visit = this.replyVisits.get(nodeId) ?? 0;
    this.replyVisits.set(nodeId, visit + 1);
    if (Array.isArray(value)) return value[visit];
    return visit === 0 ? value : undefined;
  }

  /** Break / Continue: jump back to the loop node (marking it finished on break). */
  private handleLoopSignal(fromId: string, kind: 'break' | 'continue', label: string, items: ExecutionItem[]): Task[] {
    const entries = [...this.loopStates.entries()];
    const hit = label ? entries.find(([, st]) => st.label === label) : entries[entries.length - 1];
    if (!hit) throw new StopExecution(`${kind === 'break' ? 'Break' : 'Continue'} used outside a running loop${label ? ` "${label}"` : ''}.`, fromId);
    const [loopNodeId, state] = hit;
    if (kind === 'break') state.broken = true;
    if (this.allowed && !this.allowed.has(loopNodeId)) return [];
    return [{ nodeId: loopNodeId, items, source: [{ previousNode: fromId, previousNodeOutput: kind }] }];
  }

  /** Turn a node's port outputs into tasks for connected nodes. */
  private routeOutputs(nodeId: string, outputs: Record<string, ExecutionItem[]>): Task[] {
    const tasks: Task[] = [];
    for (const edge of this.outgoing.get(nodeId) ?? []) {
      const key = outputKey(edge.sourceHandle ?? null);
      const items = outputs[key];
      if (!items || items.length === 0) continue; // n8n: empty outputs do not trigger the next node
      if (this.allowed && !this.allowed.has(edge.target)) continue;
      if (this.req.destinationNodeId && this.isDone(edge.target)) continue;
      tasks.push({ nodeId: edge.target, items, source: [{ previousNode: nodeId, previousNodeOutput: key }] });
    }
    return tasks;
  }

  /** In node mode, nodes past the destination never run. */
  private isDone(target: string): boolean {
    const dest = this.req.destinationNodeId!;
    return target !== dest && !this.allowed?.has(target);
  }

}
