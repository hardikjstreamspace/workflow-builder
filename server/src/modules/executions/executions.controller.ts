import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User as IUser } from '@workflow-builder/shared';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RunWorkflowDto } from './dto/run-workflow.dto';
import { ExecutionsService } from './executions.service';

@ApiTags('Executions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('executions')
export class ExecutionsController {
  constructor(@Inject(ExecutionsService) private readonly service: ExecutionsService) {}

  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run a workflow, or the nodes needed to reach one node (destinationNodeId)',
    description: 'Runs the graph sent in the body (unsaved edits included). With workflowId the run is stored in its history.',
  })
  @ApiResponse({ status: 200, description: 'Execution finished; status is success or error' })
  async run(@GetUser() user: IUser, @Body() dto: RunWorkflowDto) {
    const result = await this.service.run(dto, user.id);
    return {
      success: true,
      message: result.status === 'success' ? 'Execution finished' : `Execution failed: ${result.error?.message ?? 'unknown error'}`,
      data: result,
    };
  }

  @Get('workflow/:workflowId')
  @ApiOperation({ summary: 'List recent executions of a workflow' })
  async list(@GetUser() user: IUser, @Param('workflowId') workflowId: string) {
    return { success: true, message: 'Executions retrieved successfully', data: await this.service.list(workflowId, user.id) };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one execution with its run data' })
  async get(@GetUser() user: IUser, @Param('id') id: string) {
    return { success: true, message: 'Execution retrieved successfully', data: await this.service.get(id, user.id) };
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an execution' })
  async delete(@GetUser() user: IUser, @Param('id') id: string) {
    await this.service.delete(id, user.id);
    return { success: true, message: 'Execution deleted successfully', data: null };
  }
}
