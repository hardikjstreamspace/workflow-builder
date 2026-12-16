import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { RedisService } from '../../redis/redis.service';
import type { HealthStatus } from '@workflow-builder/shared';

@Injectable()
export class HealthService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly redisService: RedisService,
  ) {}

  checkHealth(): HealthStatus {
    const isMongoOk = this.connection.readyState === 1;
    const isRedisOk = this.redisService.isHealthy();

    let overallStatus: HealthStatus['status'] = 'ok';
    if (!isMongoOk) {
      overallStatus = 'down';
    } else if (!isRedisOk) {
      overallStatus = 'degraded';
    }

    return {
      status: overallStatus,
      mongodb: isMongoOk ? 'connected' : 'disconnected',
      redis: isRedisOk ? 'connected' : 'disconnected',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
