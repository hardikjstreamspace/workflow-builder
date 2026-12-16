import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import type { WorkflowStatus } from '@workflow-builder/shared';

export class ToggleStatusDto {
  @ApiPropertyOptional({ enum: ['active', 'inactive', 'draft'] })
  @IsOptional()
  @IsEnum(['active', 'inactive', 'draft'], {
    message: 'Status must be active, inactive, or draft',
  })
  status?: WorkflowStatus;
}
