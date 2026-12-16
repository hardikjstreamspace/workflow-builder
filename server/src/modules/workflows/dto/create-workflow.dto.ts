import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { WorkflowEdge, WorkflowNode, WorkflowStatus } from '@workflow-builder/shared';

export class CreateWorkflowDto {
  @ApiProperty({ example: 'My Automation Workflow', description: 'Name of the workflow' })
  @IsString()
  @IsNotEmpty({ message: 'Workflow name is required' })
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ example: 'Automates customer onboarding pipeline', description: 'Description' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ['active', 'inactive', 'draft'], default: 'draft' })
  @IsOptional()
  @IsEnum(['active', 'inactive', 'draft'], { message: 'Status must be active, inactive, or draft' })
  status?: WorkflowStatus;

  @ApiPropertyOptional({ type: Array, default: [] })
  @IsOptional()
  @IsArray()
  nodes?: WorkflowNode[];

  @ApiPropertyOptional({ type: Array, default: [] })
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

  @ApiPropertyOptional({ type: [String], default: [] })
  @IsOptional()
  @IsArray()
  tags?: string[];
}
