import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { LIST_TTL, RedisService, WORKFLOW_TTL } from '../../redis/redis.service';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { ToggleStatusDto } from './dto/toggle-status.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { WorkflowDocument } from './schemas/workflow.schema';
import { WorkflowVersionDocument } from './schemas/workflow-version.schema';
import { WorkflowsRepository } from './workflows.repository';
import type {
  DashboardStats,
  PaginationMeta,
  Workflow,
  WorkflowStatus,
  WorkflowVersion,
} from '@workflow-builder/shared';

export interface WorkflowListResult {
  workflows: Workflow[];
  meta: PaginationMeta;
}

@Injectable()
export class WorkflowsService {
  private readonly logger = new Logger(WorkflowsService.name);

  constructor(
    @Inject(WorkflowsRepository) private readonly repository: WorkflowsRepository,
    @Inject(RedisService) private readonly redisService: RedisService,
  ) {}

  async create(dto: CreateWorkflowDto, ownerId: string): Promise<Workflow> {
    const doc = await this.repository.create(dto, ownerId);

    // Invalidate list cache for this user
    await this.redisService.delByPattern(
      this.redisService.buildWorkflowListPattern(ownerId),
    );

    this.logger.log(`Created workflow: ${doc._id.toString()} for owner ${ownerId}`);
    return this.toWorkflowDTO(doc);
  }

  async getById(id: string, ownerId: string): Promise<Workflow> {
    const cacheKey = this.redisService.buildWorkflowKey(id);

    return this.redisService.wrap<Workflow>(
      cacheKey,
      async () => {
        const doc = await this.repository.findByIdAndOwner(id, ownerId);
        if (!doc) {
          throw new NotFoundException(`Workflow with ID ${id} not found`);
        }
        return this.toWorkflowDTO(doc);
      },
      WORKFLOW_TTL,
    );
  }

  async list(ownerId: string, query: WorkflowQueryDto): Promise<WorkflowListResult> {
    const queryHash = JSON.stringify({
      page: query.page || 1,
      limit: query.limit || 10,
      search: query.search || '',
      status: query.status || '',
      tags: query.tags ? [...query.tags].sort() : [],
      sortBy: query.sortBy || 'updatedAt',
      sortOrder: query.sortOrder || 'desc',
    });

    const cacheKey = this.redisService.buildWorkflowListKey(ownerId, queryHash);

    return this.redisService.wrap<WorkflowListResult>(
      cacheKey,
      async () => {
        const { workflows, total } = await this.repository.findByOwner(ownerId, query);
        const page = Math.max(1, query.page || 1);
        const limit = Math.max(1, Math.min(100, query.limit || 10));
        const totalPages = Math.ceil(total / limit) || 1;

        const meta: PaginationMeta = {
          total,
          page,
          limit,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1,
        };

        return {
          workflows: workflows.map((w) => this.toWorkflowDTO(w)),
          meta,
        };
      },
      LIST_TTL,
    );
  }

  async update(id: string, ownerId: string, dto: UpdateWorkflowDto): Promise<Workflow> {
    const existing = await this.repository.findByIdAndOwner(id, ownerId);
    if (!existing) {
      throw new NotFoundException(`Workflow with ID ${id} not found`);
    }

    // Save previous state as version snapshot
    await this.repository.createVersion({
      workflowId: id,
      version: existing.version,
      nodes: existing.nodes,
      edges: existing.edges,
      viewport: existing.viewport,
      settings: existing.settings,
    });

    const nextVersion = existing.version + 1;
    const updated = await this.repository.update(id, ownerId, {
      ...dto,
      version: nextVersion,
    });

    if (!updated) {
      throw new NotFoundException(`Workflow with ID ${id} could not be updated`);
    }

    // Invalidate caches
    await this.redisService.del(this.redisService.buildWorkflowKey(id));
    await this.redisService.delByPattern(
      this.redisService.buildWorkflowListPattern(ownerId),
    );

    this.logger.log(`Updated workflow ${id} to version ${nextVersion}`);
    return this.toWorkflowDTO(updated);
  }

  async delete(id: string, ownerId: string): Promise<void> {
    const success = await this.repository.delete(id, ownerId);
    if (!success) {
      throw new NotFoundException(`Workflow with ID ${id} not found`);
    }

    // Invalidate caches
    await this.redisService.del(this.redisService.buildWorkflowKey(id));
    await this.redisService.delByPattern(
      this.redisService.buildWorkflowListPattern(ownerId),
    );

    this.logger.log(`Deleted workflow ${id}`);
  }

  async duplicate(id: string, ownerId: string): Promise<Workflow> {
    const existing = await this.repository.findByIdAndOwner(id, ownerId);
    if (!existing) {
      throw new NotFoundException(`Workflow with ID ${id} not found`);
    }

    const duplicated = await this.repository.create(
      {
        name: `${existing.name} (Copy)`,
        description: existing.description,
        tags: [...existing.tags],
        nodes: JSON.parse(JSON.stringify(existing.nodes)),
        edges: JSON.parse(JSON.stringify(existing.edges)),
        viewport: { ...existing.viewport },
        settings: { ...existing.settings },
        status: 'draft',
      },
      ownerId,
    );

    await this.redisService.delByPattern(
      this.redisService.buildWorkflowListPattern(ownerId),
    );

    this.logger.log(`Duplicated workflow ${id} -> ${duplicated._id.toString()}`);
    return this.toWorkflowDTO(duplicated);
  }

  async toggleStatus(
    id: string,
    ownerId: string,
    dto?: ToggleStatusDto,
  ): Promise<Workflow> {
    const existing = await this.repository.findByIdAndOwner(id, ownerId);
    if (!existing) {
      throw new NotFoundException(`Workflow with ID ${id} not found`);
    }

    let newStatus: WorkflowStatus;
    if (dto?.status) {
      newStatus = dto.status;
    } else {
      newStatus = existing.status === 'active' ? 'inactive' : 'active';
    }

    const updated = await this.repository.update(id, ownerId, {
      status: newStatus,
    });

    if (!updated) {
      throw new NotFoundException(`Workflow with ID ${id} not found`);
    }

    await this.redisService.del(this.redisService.buildWorkflowKey(id));
    await this.redisService.delByPattern(
      this.redisService.buildWorkflowListPattern(ownerId),
    );

    this.logger.log(`Updated workflow ${id} status to ${newStatus}`);
    return this.toWorkflowDTO(updated);
  }

  async getVersions(workflowId: string, ownerId: string): Promise<WorkflowVersion[]> {
    const existing = await this.repository.findByIdAndOwner(workflowId, ownerId);
    if (!existing) {
      throw new NotFoundException(`Workflow with ID ${workflowId} not found`);
    }

    const versions = await this.repository.getVersions(workflowId);
    return versions.map((v) => this.toVersionDTO(v));
  }

  async getDashboardStats(ownerId: string): Promise<DashboardStats> {
    const [counts, recent] = await Promise.all([
      this.repository.countByStatus(ownerId),
      this.repository.findRecentByOwner(ownerId, 5),
    ]);

    return {
      totalWorkflows: counts.total,
      activeWorkflows: counts.active,
      draftWorkflows: counts.draft,
      inactiveWorkflows: counts.inactive,
      recentWorkflows: recent.map((w) => this.toWorkflowDTO(w)),
    };
  }

  private toWorkflowDTO(doc: WorkflowDocument | Workflow): Workflow {
    if ('toDTO' in doc && typeof (doc as { toDTO?: () => Workflow }).toDTO === 'function') {
      return (doc as { toDTO: () => Workflow }).toDTO();
    }
    const raw = doc as unknown as {
      _id?: { toString(): string };
      id?: string;
      name: string;
      description?: string;
      status: WorkflowStatus;
      nodes?: unknown[];
      edges?: unknown[];
      viewport?: { x: number; y: number; zoom: number };
      settings?: Record<string, unknown>;
      pinData?: Record<string, unknown>;
      version?: number;
      tags?: string[];
      owner?: { toString(): string } | string;
      createdAt?: Date | string;
      updatedAt?: Date | string;
    };
    const id = raw.id || (raw._id ? raw._id.toString() : '');
    const owner =
      typeof raw.owner === 'object' && raw.owner ? raw.owner.toString() : String(raw.owner || '');
    return {
      id,
      name: raw.name,
      description: raw.description || '',
      status: raw.status || 'draft',
      nodes: (raw.nodes as Workflow['nodes']) || [],
      edges: (raw.edges as Workflow['edges']) || [],
      viewport: raw.viewport || { x: 0, y: 0, zoom: 1 },
      settings: (raw.settings as Workflow['settings']) || {},
      pinData: (raw.pinData as Workflow['pinData']) || {},
      version: raw.version || 1,
      tags: raw.tags || [],
      owner,
      createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date().toISOString(),
    };
  }

  private toVersionDTO(doc: WorkflowVersionDocument | WorkflowVersion): WorkflowVersion {
    if ('toDTO' in doc && typeof (doc as { toDTO?: () => WorkflowVersion }).toDTO === 'function') {
      return (doc as { toDTO: () => WorkflowVersion }).toDTO();
    }
    const raw = doc as unknown as {
      _id?: { toString(): string };
      id?: string;
      workflowId?: { toString(): string } | string;
      version: number;
      nodes?: unknown[];
      edges?: unknown[];
      viewport?: { x: number; y: number; zoom: number };
      settings?: Record<string, unknown>;
      createdAt?: Date | string;
    };
    const id = raw.id || (raw._id ? raw._id.toString() : '');
    const workflowId =
      typeof raw.workflowId === 'object' && raw.workflowId
        ? raw.workflowId.toString()
        : String(raw.workflowId || '');
    return {
      id,
      workflowId,
      version: raw.version,
      nodes: (raw.nodes as WorkflowVersion['nodes']) || [],
      edges: (raw.edges as WorkflowVersion['edges']) || [],
      viewport: raw.viewport || { x: 0, y: 0, zoom: 1 },
      settings: (raw.settings as WorkflowVersion['settings']) || {},
      createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : new Date().toISOString(),
    };
  }
}
