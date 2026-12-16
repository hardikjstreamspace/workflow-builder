import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export const WORKFLOW_TTL = 300; // 5 minutes
export const LIST_TTL = 60; // 1 minute
export const NODE_TYPES_TTL = 3600; // 1 hour

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  public client: Redis | null = null;
  private isConnected = false;

  constructor(@Inject(ConfigService) private readonly configService: ConfigService) {}

  onModuleInit() {
    const redisUrl = this.configService.get<string>(
      'redis.url',
      'redis://:redis123@localhost:6379',
    );

    try {
      this.client = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => {
          if (times > 3) {
            this.logger.warn('Redis reconnection stopped after 3 attempts');
            return null; // stop reconnecting
          }
          return Math.min(times * 200, 1000);
        },
        lazyConnect: true,
      });

      this.client.on('connect', () => {
        this.isConnected = true;
        this.logger.log('Connected to Redis successfully');
      });

      this.client.on('error', (err) => {
        this.isConnected = false;
        this.logger.warn(`Redis connection issue: ${err.message}`);
      });

      this.client.on('close', () => {
        this.isConnected = false;
      });

      // Non-blocking connect
      this.client.connect().catch((err) => {
        this.logger.warn(`Redis initial connection failed: ${err.message}. Cache-aside will gracefully degrade.`);
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Could not initialize Redis client: ${msg}`);
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
    }
  }

  isHealthy(): boolean {
    return this.isConnected && this.client?.status === 'ready';
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.isHealthy() || !this.client) return null;
    try {
      const data = await this.client.get(key);
      if (!data) return null;
      return JSON.parse(data) as T;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Redis error during get(${key}): ${msg}`);
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
    if (!this.isHealthy() || !this.client) return;
    try {
      const serialized = JSON.stringify(value);
      await this.client.set(key, serialized, 'EX', ttlSeconds);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Redis error during set(${key}): ${msg}`);
    }
  }

  async del(key: string): Promise<void> {
    if (!this.isHealthy() || !this.client) return;
    try {
      await this.client.del(key);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Redis error during del(${key}): ${msg}`);
    }
  }

  async delByPattern(pattern: string): Promise<void> {
    if (!this.isHealthy() || !this.client) return;
    try {
      const keys = await this.client.keys(pattern);
      if (keys.length > 0) {
        await this.client.del(...keys);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Redis error during delByPattern(${pattern}): ${msg}`);
    }
  }

  async wrap<T>(key: string, fetcher: () => Promise<T>, ttlSeconds = 300): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      this.logger.debug(`Cache HIT for key: ${key}`);
      return cached;
    }

    this.logger.debug(`Cache MISS for key: ${key}`);
    const result = await fetcher();
    if (result !== null && result !== undefined) {
      await this.set(key, result, ttlSeconds);
    }
    return result;
  }

  // Key builders
  buildWorkflowKey(id: string): string {
    return `workflow:${id}`;
  }

  buildWorkflowListKey(ownerId: string, queryStr: string): string {
    return `workflows:list:${ownerId}:${queryStr}`;
  }

  buildWorkflowListPattern(ownerId?: string): string {
    return ownerId ? `workflows:list:${ownerId}:*` : 'workflows:list:*';
  }

  buildNodeTypesKey(): string {
    return 'nodetypes:all';
  }

  buildNodeTypeKey(type: string): string {
    return `nodetypes:${type}`;
  }
}
