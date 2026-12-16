import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { WorkflowsService } from '../modules/workflows/workflows.service';
import { WorkflowsRepository } from '../modules/workflows/workflows.repository';
import { RedisService } from '../redis/redis.service';
import type { Workflow } from '@workflow-builder/shared';

describe('WorkflowsService', () => {
  let service: WorkflowsService;
  let mockRepository: Partial<WorkflowsRepository>;
  let mockRedis: Partial<RedisService>;
  const mockOwnerId = '507f1f77bcf86cd799439011';

  const mockWorkflowDTO: Workflow = {
    id: 'wf-1',
    name: 'Test Workflow',
    description: 'A test workflow',
    status: 'draft',
    tags: ['test', 'ci'],
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    settings: { executionOrder: 'sequential' },
    version: 1,
    owner: mockOwnerId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mockDoc = {
    _id: 'wf-1',
    ...mockWorkflowDTO,
    toDTO: () => mockWorkflowDTO,
  } as unknown as Awaited<ReturnType<NonNullable<typeof mockRepository.create>>>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockRepository = {
      create: vi.fn(),
      findByIdAndOwner: vi.fn(),
      findByOwner: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      createVersion: vi.fn(),
      getVersions: vi.fn(),
      countByStatus: vi.fn(),
      findRecentByOwner: vi.fn().mockResolvedValue([mockDoc]),
    };

    mockRedis = {
      wrap: vi.fn().mockImplementation((_key, fetcher) => fetcher()),
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      delByPattern: vi.fn(),
      buildWorkflowKey: vi.fn((id) => `workflow:${id}`),
      buildWorkflowListKey: vi.fn((ownerId, hash) => `workflows:${ownerId}:${hash}`),
      buildWorkflowListPattern: vi.fn((ownerId) => `workflows:${ownerId}:*`),
      isHealthy: vi.fn().mockReturnValue(true),
    };

    service = new WorkflowsService(
      mockRepository as WorkflowsRepository,
      mockRedis as RedisService,
    );
  });

  describe('create', () => {
    it('creates a new workflow and invalidates cache', async () => {
      const createDto = {
        name: 'Test Workflow',
        description: 'A test workflow',
        tags: ['test'],
      };

      vi.mocked(mockRepository.create!).mockResolvedValue(mockDoc);

      const result = await service.create(createDto, mockOwnerId);

      expect(mockRepository.create).toHaveBeenCalledWith(createDto, mockOwnerId);
      expect(mockRedis.delByPattern).toHaveBeenCalled();
      expect(result.id).toBe('wf-1');
      expect(result.name).toBe('Test Workflow');
    });
  });

  describe('getById', () => {
    it('returns the workflow if found', async () => {
      vi.mocked(mockRepository.findByIdAndOwner!).mockResolvedValue(mockDoc);

      const result = await service.getById('wf-1', mockOwnerId);

      expect(result.id).toBe('wf-1');
      expect(mockRedis.wrap).toHaveBeenCalled();
    });

    it('throws NotFoundException if workflow does not exist', async () => {
      vi.mocked(mockRepository.findByIdAndOwner!).mockResolvedValue(null);

      await expect(service.getById('wf-missing', mockOwnerId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('creates a version snapshot and updates the workflow', async () => {
      vi.mocked(mockRepository.findByIdAndOwner!).mockResolvedValue(mockDoc);
      vi.mocked(mockRepository.createVersion!).mockResolvedValue({} as unknown as Awaited<ReturnType<NonNullable<typeof mockRepository.createVersion>>>);
      vi.mocked(mockRepository.update!).mockResolvedValue({
        ...mockDoc,
        version: 2,
        toDTO: () => ({ ...mockWorkflowDTO, version: 2 }),
      } as unknown as Awaited<ReturnType<NonNullable<typeof mockRepository.update>>>);

      const result = await service.update('wf-1', mockOwnerId, { name: 'Updated Name' });

      expect(mockRepository.createVersion).toHaveBeenCalledWith(
        expect.objectContaining({
          workflowId: 'wf-1',
          version: 1,
        }),
      );
      expect(mockRepository.update).toHaveBeenCalledWith(
        'wf-1',
        mockOwnerId,
        expect.objectContaining({
          name: 'Updated Name',
          version: 2,
        }),
      );
      expect(mockRedis.del).toHaveBeenCalled();
      expect(mockRedis.delByPattern).toHaveBeenCalled();
      expect(result.version).toBe(2);
    });
  });

  describe('delete', () => {
    it('deletes workflow and invalidates cache', async () => {
      vi.mocked(mockRepository.delete!).mockResolvedValue(true);

      await service.delete('wf-1', mockOwnerId);

      expect(mockRepository.delete).toHaveBeenCalledWith('wf-1', mockOwnerId);
      expect(mockRedis.del).toHaveBeenCalled();
      expect(mockRedis.delByPattern).toHaveBeenCalled();
    });

    it('throws NotFoundException if workflow cannot be deleted', async () => {
      vi.mocked(mockRepository.delete!).mockResolvedValue(false);

      await expect(service.delete('wf-missing', mockOwnerId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('toggleStatus', () => {
    it('toggles draft to active', async () => {
      vi.mocked(mockRepository.findByIdAndOwner!).mockResolvedValue({
        ...mockDoc,
        status: 'draft',
      } as unknown as Awaited<ReturnType<NonNullable<typeof mockRepository.findByIdAndOwner>>>);
      vi.mocked(mockRepository.update!).mockResolvedValue({
        ...mockDoc,
        status: 'active',
        toDTO: () => ({ ...mockWorkflowDTO, status: 'active' }),
      } as unknown as Awaited<ReturnType<NonNullable<typeof mockRepository.update>>>);

      const result = await service.toggleStatus('wf-1', mockOwnerId);

      expect(result.status).toBe('active');
      expect(mockRedis.del).toHaveBeenCalled();
    });
  });

  describe('getDashboardStats', () => {
    it('returns workflow count statistics', async () => {
      vi.mocked(mockRepository.countByStatus!).mockResolvedValue({
        total: 10,
        active: 6,
        draft: 3,
        inactive: 1,
      });

      const stats = await service.getDashboardStats(mockOwnerId);

      expect(stats.totalWorkflows).toBe(10);
      expect(stats.activeWorkflows).toBe(6);
      expect(stats.draftWorkflows).toBe(3);
      expect(stats.inactiveWorkflows).toBe(1);
    });
  });
});
