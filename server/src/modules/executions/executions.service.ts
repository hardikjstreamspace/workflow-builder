import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { ExecutionResult, ExecutionSummary, NodeRunData } from '@workflow-builder/shared';
import { WorkflowsRepository } from '../workflows/workflows.repository';
import { WorkflowRunner } from './engine/runner';
import { RunWorkflowDto } from './dto/run-workflow.dto';
import { Execution, ExecutionDocument } from './schemas/execution.schema';

/** Stay well below MongoDB's 16 MB document limit. */
const MAX_STORED_BYTES = 4 * 1024 * 1024;
const MAX_HISTORY = 50;

@Injectable()
export class ExecutionsService {
  private readonly logger = new Logger(ExecutionsService.name);

  constructor(
    @InjectModel(Execution.name) private readonly model: Model<ExecutionDocument>,
    @Inject(WorkflowsRepository) private readonly workflows: WorkflowsRepository,
  ) {}

  async run(dto: RunWorkflowDto, ownerId: string): Promise<ExecutionResult> {
    if (!Array.isArray(dto.nodes) || dto.nodes.length === 0) throw new BadRequestException('The workflow has no nodes to run.');
    if (dto.workflowId) {
      const wf = await this.workflows.findByIdAndOwner(dto.workflowId, ownerId);
      if (!wf) throw new NotFoundException('Workflow not found');
    }

    const runner = new WorkflowRunner(dto);
    const result = await runner.run();
    this.logger.log(
      `Execution ${result.id} (${result.mode}${result.destinationNodeId ? ` → ${result.destinationNodeId}` : ''}): ${result.status}, ${result.executionOrder.length} node run(s)`,
    );

    if (dto.workflowId) {
      try {
        const saved = await this.save(result, dto.workflowId, ownerId);
        result.id = saved;
      } catch (e) {
        this.logger.warn(`Could not store execution: ${(e as Error).message}`);
      }
    }
    return result;
  }

  private async save(result: ExecutionResult, workflowId: string, ownerId: string): Promise<string> {
    let runData: Record<string, NodeRunData[]> = result.runData;
    let truncated = false;
    if (Buffer.byteLength(JSON.stringify(runData)) > MAX_STORED_BYTES) {
      truncated = true;
      runData = Object.fromEntries(
        Object.entries(runData).map(([id, runs]) => [
          id,
          runs.map((r) => ({
            ...r,
            inputItems: r.inputItems.slice(0, 5),
            outputs: Object.fromEntries(Object.entries(r.outputs).map(([k, v]) => [k, v.slice(0, 5)])),
          })),
        ]),
      );
    }
    const doc = await this.model.create({
      workflowId: new Types.ObjectId(workflowId),
      owner: new Types.ObjectId(ownerId),
      mode: result.mode,
      status: result.status,
      startedAt: new Date(result.startedAt),
      finishedAt: new Date(result.finishedAt),
      destinationNodeId: result.destinationNodeId,
      runData,
      executionOrder: result.executionOrder,
      variables: result.variables,
      response: result.response,
      error: result.error,
      truncated,
    });

    // Keep only the most recent executions per workflow.
    const old = await this.model
      .find({ workflowId: doc.workflowId }, { _id: 1 })
      .sort({ startedAt: -1 })
      .skip(MAX_HISTORY)
      .lean();
    if (old.length) await this.model.deleteMany({ _id: { $in: old.map((o) => o._id) } });
    return String(doc._id);
  }

  async list(workflowId: string, ownerId: string): Promise<ExecutionSummary[]> {
    if (!Types.ObjectId.isValid(workflowId)) throw new NotFoundException('Workflow not found');
    const docs = await this.model
      .find({ workflowId: new Types.ObjectId(workflowId), owner: new Types.ObjectId(ownerId) }, { runData: 0, variables: 0, response: 0 })
      .sort({ startedAt: -1 })
      .limit(MAX_HISTORY)
      .lean();
    return docs.map((d) => ({
      id: String(d._id),
      workflowId: String(d.workflowId),
      mode: d.mode,
      status: d.status,
      startedAt: new Date(d.startedAt).toISOString(),
      finishedAt: d.finishedAt ? new Date(d.finishedAt).toISOString() : '',
      destinationNodeId: d.destinationNodeId,
      nodeCount: new Set(d.executionOrder ?? []).size,
      error: d.error,
    }));
  }

  async get(id: string, ownerId: string): Promise<ExecutionResult> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Execution not found');
    const d = await this.model.findOne({ _id: new Types.ObjectId(id), owner: new Types.ObjectId(ownerId) }).lean();
    if (!d) throw new NotFoundException('Execution not found');
    return {
      id: String(d._id),
      workflowId: String(d.workflowId),
      mode: d.mode,
      status: d.status,
      startedAt: new Date(d.startedAt).toISOString(),
      finishedAt: d.finishedAt ? new Date(d.finishedAt).toISOString() : '',
      destinationNodeId: d.destinationNodeId,
      runData: d.runData as Record<string, NodeRunData[]>,
      executionOrder: d.executionOrder,
      variables: d.variables,
      response: d.response,
      error: d.error,
    };
  }

  async delete(id: string, ownerId: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Execution not found');
    const res = await this.model.deleteOne({ _id: new Types.ObjectId(id), owner: new Types.ObjectId(ownerId) });
    if (res.deletedCount === 0) throw new NotFoundException('Execution not found');
  }
}
