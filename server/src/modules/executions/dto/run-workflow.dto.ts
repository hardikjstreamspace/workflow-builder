import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsObject, IsOptional, IsString } from 'class-validator';
import type { ExecutionEdgeInput, ExecutionItem, ExecutionNodeInput, NodeRunData } from '@workflow-builder/shared';

export class RunWorkflowDto {
  @ApiPropertyOptional({ description: 'Saved workflow id: the run is stored in its execution history' })
  @IsOptional()
  @IsString()
  workflowId?: string;

  @ApiProperty({ type: [Object], description: 'Nodes of the (possibly unsaved) editor graph' })
  @IsArray()
  nodes: ExecutionNodeInput[];

  @ApiProperty({ type: [Object] })
  @IsArray()
  edges: ExecutionEdgeInput[];

  @ApiPropertyOptional({ description: 'Execute only up to this node ("Execute step")' })
  @IsOptional()
  @IsString()
  destinationNodeId?: string;

  @ApiPropertyOptional({ type: Object, description: 'Payload for the trigger node' })
  @IsOptional()
  @IsObject()
  triggerData?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Object, description: 'Pinned output items per node id' })
  @IsOptional()
  @IsObject()
  pinData?: Record<string, ExecutionItem[]>;

  @ApiPropertyOptional({ type: Object, description: 'Earlier run data reused for upstream nodes' })
  @IsOptional()
  @IsObject()
  runData?: Record<string, NodeRunData[]>;

  @ApiPropertyOptional({ type: [Object], description: 'Input items for the destination node' })
  @IsOptional()
  @IsArray()
  inputOverride?: ExecutionItem[];

  @ApiPropertyOptional({ type: Object, description: 'Simulated user replies per node id' })
  @IsOptional()
  @IsObject()
  userReplies?: Record<string, string>;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  variables?: Record<string, unknown>;
}
