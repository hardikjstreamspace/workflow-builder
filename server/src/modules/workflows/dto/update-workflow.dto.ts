import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { WorkflowEdge, WorkflowNode, WorkflowStatus } from '@workflow-builder/shared';

export class UpdateWorkflowDto {
  @ApiPropertyOptional({ example: 'Updated Workflow Name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: 'Updated description' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'draft'] })
  @IsOptional()
  @IsEnum(['active', 'inactive', 'draft'], { message: 'Status must be active, inactive, or draft' })
  status?: WorkflowStatus;

  @ApiPropertyOptional({ type: Array })
  @IsOptional()
  @IsArray()
  nodes?: WorkflowNode[];

  @ApiPropertyOptional({ type: Array })
  @IsOptional()
  @IsArray()
  edges?: WorkflowEdge[];

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  viewport?: { x: number; y: number; zoom: number };

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;

  @ApiPropertyOptional({ type: Object, description: 'Pinned node output items keyed by node id' })
  @IsOptional()
  @IsObject()
  pinData?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  tags?: string[];
}
