import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { WorkflowVersion, WorkflowVersionDocument } from './schemas/workflow-version.schema';
import { Workflow, WorkflowDocument } from './schemas/workflow.schema';

@Injectable()
export class WorkflowsRepository {
  constructor(
    @InjectModel(Workflow.name) private readonly workflowModel: Model<WorkflowDocument>,
    @InjectModel(WorkflowVersion.name) private readonly versionModel: Model<WorkflowVersionDocument>,
  ) {}

  async create(data: Partial<Workflow>, ownerId: string): Promise<WorkflowDocument> {
    const doc = new this.workflowModel({
      ...data,
      owner: new Types.ObjectId(ownerId),
    });
    return doc.save();
  }

  async findByIdAndOwner(id: string, ownerId: string): Promise<WorkflowDocument | null> {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(ownerId)) {
      return null;
    }
    return this.workflowModel.findOne({
      _id: new Types.ObjectId(id),
      owner: new Types.ObjectId(ownerId),
    });
  }

  async findByOwner(
    ownerId: string,
    query: WorkflowQueryDto,
  ): Promise<{ workflows: WorkflowDocument[]; total: number }> {
    if (!Types.ObjectId.isValid(ownerId)) {
      return { workflows: [], total: 0 };
    }

    const filter: FilterQuery<WorkflowDocument> = {
      owner: new Types.ObjectId(ownerId),
    };

    if (query.status) {
      filter.status = query.status;
    }

    if (query.tags && query.tags.length > 0) {
      filter.tags = { $in: query.tags };
    }

    if (query.search && query.search.trim()) {
      filter.$text = { $search: query.search.trim() };
    }

    const page = Math.max(1, query.page || 1);
    const limit = Math.max(1, Math.min(100, query.limit || 10));
    const skip = (page - 1) * limit;

    const sortField = query.sortBy || 'updatedAt';
    const sortOrder = query.sortOrder === 'asc' ? 1 : -1;
    const sort: Record<string, 1 | -1> = { [sortField]: sortOrder };

    const [workflows, total] = await Promise.all([
      this.workflowModel.find(filter).sort(sort).skip(skip).limit(limit).exec(),
      this.workflowModel.countDocuments(filter).exec(),
    ]);

    return { workflows, total };
  }

  async update(
    id: string,
    ownerId: string,
    data: Partial<Workflow>,
  ): Promise<WorkflowDocument | null> {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(ownerId)) {
      return null;
    }
    return this.workflowModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        owner: new Types.ObjectId(ownerId),
      },
      { $set: data },
      { new: true },
    );
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(ownerId)) {
      return false;
    }
    const result = await this.workflowModel.deleteOne({
      _id: new Types.ObjectId(id),
      owner: new Types.ObjectId(ownerId),
    });
    if (result.deletedCount > 0) {
      // Also delete associated version history snapshots
      await this.versionModel.deleteMany({
        workflowId: new Types.ObjectId(id),
      });
      return true;
    }
    return false;
  }

  async createVersion(versionData: {
    workflowId: string;
    version: number;
    nodes: unknown[];
    edges: unknown[];
    viewport: { x: number; y: number; zoom: number };
    settings: unknown;
    changeSummary?: string;
  }): Promise<WorkflowVersionDocument> {
    const doc = new this.versionModel({
      workflowId: new Types.ObjectId(versionData.workflowId),
      version: versionData.version,
      nodes: versionData.nodes,
      edges: versionData.edges,
      viewport: versionData.viewport,
      settings: versionData.settings,
      changeSummary: versionData.changeSummary || '',
    });
    return doc.save();
  }

  async getVersions(workflowId: string): Promise<WorkflowVersionDocument[]> {
    if (!Types.ObjectId.isValid(workflowId)) {
      return [];
    }
    return this.versionModel
      .find({ workflowId: new Types.ObjectId(workflowId) })
      .sort({ version: -1 })
      .exec();
  }

  async countByStatus(ownerId: string): Promise<{
    total: number;
    active: number;
    draft: number;
    inactive: number;
  }> {
    if (!Types.ObjectId.isValid(ownerId)) {
      return { total: 0, active: 0, draft: 0, inactive: 0 };
    }
    const ownerObjId = new Types.ObjectId(ownerId);
    const [total, active, draft, inactive] = await Promise.all([
      this.workflowModel.countDocuments({ owner: ownerObjId }),
      this.workflowModel.countDocuments({ owner: ownerObjId, status: 'active' }),
      this.workflowModel.countDocuments({ owner: ownerObjId, status: 'draft' }),
      this.workflowModel.countDocuments({ owner: ownerObjId, status: 'inactive' }),
    ]);
    return { total, active, draft, inactive };
  }

  async findRecentByOwner(ownerId: string, limit = 5): Promise<WorkflowDocument[]> {
    if (!Types.ObjectId.isValid(ownerId)) {
      return [];
    }
    return this.workflowModel
      .find({ owner: new Types.ObjectId(ownerId) })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .exec();
  }
}
