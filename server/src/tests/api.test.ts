import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { BadRequestExceptionFilter } from '../common/filters/bad-request.filter';
import { NotFoundExceptionFilter } from '../common/filters/not-found.filter';
import { UnauthorizedExceptionFilter } from '../common/filters/unauthorized.filter';
import { HealthController } from '../modules/health/health.controller';
import { HealthService } from '../modules/health/health.service';
import { NodeTypesController } from '../modules/node-types/node-types.controller';
import { NodeTypesService } from '../modules/node-types/node-types.service';
import { WorkflowsController } from '../modules/workflows/workflows.controller';
import { WorkflowsService } from '../modules/workflows/workflows.service';
import { RedisService } from '../redis/redis.service';

describe('API Endpoints (NestJS)', () => {
  let app: INestApplication;

  const mockRedisService = {
    wrap: <T>(_key: string, fn: () => Promise<T> | T) => fn(),
    get: () => Promise.resolve(null),
    set: () => Promise.resolve(),
    del: () => Promise.resolve(),
    delByPattern: () => Promise.resolve(),
    buildNodeTypesKey: () => 'nodetypes:all',
    buildNodeTypeKey: (type: string) => `nodetypes:${type}`,
    buildWorkflowKey: (id: string) => `workflow:${id}`,
    buildWorkflowListKey: (owner: string, hash: string) => `workflows:${owner}:${hash}`,
    buildWorkflowListPattern: (owner: string) => `workflows:${owner}:*`,
    isHealthy: () => true,
  };

  const mockHealthService = {
    checkHealth: () => ({
      status: 'ok',
      mongodb: 'connected',
      redis: 'connected',
      uptime: 100,
      timestamp: new Date().toISOString(),
    }),
  };

  const mockWorkflowsService = {
    list: () => Promise.resolve({ workflows: [], meta: {} }),
    getById: () => Promise.resolve({}),
    create: () => Promise.resolve({}),
    update: () => Promise.resolve({}),
    delete: () => Promise.resolve(),
    duplicate: () => Promise.resolve({}),
    toggleStatus: () => Promise.resolve({}),
    getVersions: () => Promise.resolve([]),
    getDashboardStats: () => Promise.resolve({}),
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController, NodeTypesController, WorkflowsController],
      providers: [
        Reflector,
        { provide: HealthService, useValue: mockHealthService },
        { provide: NodeTypesService, useClass: NodeTypesService },
        { provide: WorkflowsService, useValue: mockWorkflowsService },
        { provide: RedisService, useValue: mockRedisService },
      ],
    }).compile();

    app = moduleRef.createNestApplication();

    app.setGlobalPrefix('api/v1', {
      exclude: ['health'],
    });

    app.useGlobalFilters(
      new AllExceptionsFilter(),
      new NotFoundExceptionFilter(),
      new UnauthorizedExceptionFilter(),
      new BadRequestExceptionFilter(),
    );

    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
      }),
    );

    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('GET /health', () => {
    it('returns 200 with health status information', async () => {
      const res = await request(app.getHttpServer()).get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('success', true);
      expect(res.body.data).toHaveProperty('status', 'ok');
      expect(res.body.data).toHaveProperty('mongodb', 'connected');
      expect(res.body.data).toHaveProperty('redis', 'connected');
    });
  });

  describe('GET /api/v1/node-types', () => {
    it('returns list of available node type definitions', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/node-types');

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('success', true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);

      const firstNode = res.body.data[0];
      expect(firstNode).toHaveProperty('type');
      expect(firstNode).toHaveProperty('label');
      expect(firstNode).toHaveProperty('category');
      expect(firstNode).toHaveProperty('fields');
    });

    it('returns 404 for non-existent node type', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/node-types/non-existent-type');

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('success', false);
    });
  });

  describe('Protected endpoints authentication', () => {
    it('returns 401 when accessing /api/v1/workflows without Authorization header', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/workflows');

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('success', false);
    });
  });

  describe('404 Route handling', () => {
    it('returns 404 for undefined routes', async () => {
      const res = await request(app.getHttpServer()).get('/api/v1/undefined-route-xyz');

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('success', false);
    });
  });
});
