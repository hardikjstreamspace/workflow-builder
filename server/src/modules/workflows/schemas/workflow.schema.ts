import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types, Schema as MongooseSchema } from 'mongoose';
import type {
  WorkflowEdge,
  WorkflowNode,
  WorkflowSettings,
  Workflow as IWorkflow,
  WorkflowStatus,
} from '@workflow-builder/shared';

export type WorkflowDocument = Workflow & Document<Types.ObjectId>;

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
export class Workflow {
  @Prop({
    type: String,
    required: true,
    trim: true,
    maxlength: 100,
  })
  name: string;

  @Prop({
    type: String,
    default: '',
    trim: true,
    maxlength: 500,
  })
  description: string;

  @Prop({
    type: String,
    enum: ['active', 'inactive', 'draft'],
    default: 'draft',
    index: true,
  })
  status: WorkflowStatus;

  @Prop({
    type: [MongooseSchema.Types.Mixed],
    default: [],
  })
  nodes: WorkflowNode[];

  @Prop({
    type: [MongooseSchema.Types.Mixed],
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
    default: {
      autoSave: true,
      saveIntervalMs: 4000,
      retries: 3,
      timeoutMs: 30000,
    },
  })
  settings: WorkflowSettings;

  /** Pinned node outputs used instead of executing the node (n8n "pin data"). */
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  pinData: Record<string, unknown>;

  @Prop({
    type: Number,
    default: 1,
    min: 1,
  })
  version: number;

  @Prop({
    type: [String],
    default: [],
    index: true,
  })
  tags: string[];

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  owner: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;

  toDTO(): IWorkflow {
    const doc = this as unknown as { _id?: Types.ObjectId };
    return {
      id: doc._id ? doc._id.toString() : '',
      name: this.name,
      description: this.description || '',
      status: this.status,
      nodes: this.nodes || [],
      edges: this.edges || [],
      viewport: this.viewport || { x: 0, y: 0, zoom: 1 },
      settings: this.settings || {},
      pinData: (this.pinData as IWorkflow['pinData']) || {},
      version: this.version || 1,
      tags: this.tags || [],
      owner: this.owner ? this.owner.toString() : '',
      createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
      updatedAt: this.updatedAt ? this.updatedAt.toISOString() : new Date().toISOString(),
    };
  }
}

export const WorkflowSchema = SchemaFactory.createForClass(Workflow);
WorkflowSchema.loadClass(Workflow);

WorkflowSchema.methods.toDTO = function (this: WorkflowDocument): IWorkflow {
  return {
    id: this._id ? this._id.toString() : '',
    name: this.name,
    description: this.description || '',
    status: this.status,
    nodes: this.nodes || [],
    edges: this.edges || [],
    viewport: this.viewport || { x: 0, y: 0, zoom: 1 },
    settings: this.settings || {},
      pinData: (this.pinData as IWorkflow['pinData']) || {},
    version: this.version || 1,
    tags: this.tags || [],
    owner: this.owner ? this.owner.toString() : '',
    createdAt: this.createdAt ? this.createdAt.toISOString() : new Date().toISOString(),
    updatedAt: this.updatedAt ? this.updatedAt.toISOString() : new Date().toISOString(),
  };
};

// Text search index
WorkflowSchema.index({ name: 'text', description: 'text' });
// Compound index for user queries sorted by recency
WorkflowSchema.index({ owner: 1, updatedAt: -1 });
// Compound index for user + status filter
WorkflowSchema.index({ owner: 1, status: 1 });
