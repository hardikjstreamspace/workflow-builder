import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema, Types } from 'mongoose';
import type { ExecutionMode, ExecutionStatus } from '@workflow-builder/shared';

export type ExecutionDocument = Execution & Document<Types.ObjectId> & { createdAt: Date };

@Schema({ timestamps: true, collection: 'executions' })
export class Execution {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  workflowId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  owner: Types.ObjectId;

  @Prop({ type: String, enum: ['workflow', 'node'], required: true })
  mode: ExecutionMode;

  @Prop({ type: String, enum: ['running', 'success', 'error', 'canceled', 'waiting'], required: true })
  status: ExecutionStatus;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: Date })
  finishedAt: Date;

  @Prop({ type: String })
  destinationNodeId?: string;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  runData: Record<string, unknown>;

  @Prop({ type: [String], default: [] })
  executionOrder: string[];

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  variables: Record<string, unknown>;

  @Prop({ type: MongooseSchema.Types.Mixed })
  response?: unknown;

  @Prop({ type: MongooseSchema.Types.Mixed })
  error?: { message: string; nodeId?: string };

  /** True when the stored run data was trimmed to fit the document size limit. */
  @Prop({ type: Boolean, default: false })
  truncated: boolean;
}

export const ExecutionSchema = SchemaFactory.createForClass(Execution);
ExecutionSchema.index({ workflowId: 1, startedAt: -1 });
