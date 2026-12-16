import { createHash } from 'crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { NODE_CATALOG, findNodeDefinition, type NodeTypeDefinition } from '@workflow-builder/shared';
import { NODE_TYPES_TTL, RedisService } from '../../redis/redis.service';

/**
 * Catalog fingerprint appended to cache keys, so a deploy that changes the
 * node catalog never serves stale definitions from Redis.
 */
const CATALOG_VERSION = createHash('sha1').update(JSON.stringify(NODE_CATALOG)).digest('hex').slice(0, 10);

@Injectable()
export class NodeTypesService {
  constructor(@Inject(RedisService) private readonly redisService: RedisService) {}

  async getAll(): Promise<NodeTypeDefinition[]> {
    const cacheKey = `${this.redisService.buildNodeTypesKey()}:${CATALOG_VERSION}`;
    return this.redisService.wrap<NodeTypeDefinition[]>(cacheKey, async () => NODE_CATALOG, NODE_TYPES_TTL);
  }

  async getByType(type: string): Promise<NodeTypeDefinition> {
    const cacheKey = `${this.redisService.buildNodeTypeKey(type)}:${CATALOG_VERSION}`;
    return this.redisService.wrap<NodeTypeDefinition>(
      cacheKey,
      async () => {
        const found = findNodeDefinition(type);
        if (!found) {
          throw new NotFoundException(`Node type definition '${type}' not found`);
        }
        return found;
      },
      NODE_TYPES_TTL,
    );
  }
}
