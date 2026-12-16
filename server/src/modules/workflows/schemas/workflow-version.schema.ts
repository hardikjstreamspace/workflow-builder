import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types, Schema as MongooseSchema } from 'mongoose';
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowSettings,
  WorkflowVersion as IWorkflowVersion,
} from '@workflow-builder/shared';

export type WorkflowVersionDocument = WorkflowVersion & Document<Types.ObjectId>;

@Schema({
  timestamps: true,
  toJSON: {
    transform: (_doc, ret: Record<string, unknown>) => {
      ret.id = ret._id ? String(ret._id) : '';
      delete ret._id;
      delete ret.__v;
      return ret;
    },
  },
})
export class WorkflowVersion {
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'Workflow',
    required: true,
    index: true,
  })
  workflowId: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  version: number;

  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: [],
  })
  nodes: WorkflowNode[];

  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: [],
  })
  edges: WorkflowEdge[];

  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: { x: 0, y: 0, zoom: 1 },
  })
  viewport: { x: number; y: number; zoom: number };

  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: {},
  })
  settings: WorkflowSettings;

  @Prop({
    type: String,
    default: '',
  })
  changeSummary: string;

  createdAt?: Date;
  updatedAt?: Date;

  toDTO(): IWorkflowVersion {
    const doc = this as unknown as { _id?: Types.ObjectId };
    return {
      id: doc._id ? doc._id.toString() : '',
      workflowId: this.workflowId ? this.workflowId.toString() : '',
      version: this.version,
      nodes: this.nodes || [],
      edges: this.edges || [],
      viewport: this.viewport || { x: 0, y: 0, zoom: 1 },
      settings: this.settings || {},
      createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
    };
  }
}

export const WorkflowVersionSchema = SchemaFactory.createForClass(WorkflowVersion);
WorkflowVersionSchema.loadClass(WorkflowVersion);

WorkflowVersionSchema.methods.toDTO = function (this: WorkflowVersionDocument): IWorkflowVersion {
  return {
    id: this._id ? this._id.toString() : '',
    workflowId: this.workflowId ? this.workflowId.toString() : '',
    version: this.version,
    nodes: this.nodes || [],
    edges: this.edges || [],
    viewport: this.viewport || { x: 0, y: 0, zoom: 1 },
    settings: this.settings || {},
    createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
  };
};

// Compound index for querying versions of a workflow sorted
WorkflowVersionSchema.index({ workflowId: 1, version: -1 });
