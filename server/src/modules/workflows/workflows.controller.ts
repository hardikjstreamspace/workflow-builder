import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CreateWorkflowDto } from './dto/create-workflow.dto';
import { ToggleStatusDto } from './dto/toggle-status.dto';
import { UpdateWorkflowDto } from './dto/update-workflow.dto';
import { WorkflowQueryDto } from './dto/workflow-query.dto';
import { WorkflowsService } from './workflows.service';
import type { User as IUser } from '@workflow-builder/shared';

@ApiTags('Workflows')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('workflows')
export class WorkflowsController {
  constructor(
    @Inject(WorkflowsService) private readonly workflowsService: WorkflowsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List workflows with pagination, search, and filtering' })
  @ApiResponse({ status: 200, description: 'Workflows retrieved successfully' })
  async list(@GetUser() user: IUser, @Query() query: WorkflowQueryDto) {
    const result = await this.workflowsService.list(user.id, query);
    return {
      success: true,
      message: 'Workflows retrieved successfully',
      data: result.workflows,
      meta: result.meta,
    };
  }

  @Get('dashboard/stats')
  @ApiOperation({ summary: 'Get dashboard statistics for current user' })
  @ApiResponse({ status: 200, description: 'Dashboard stats retrieved successfully' })
  async getDashboardStats(@GetUser() user: IUser) {
    const stats = await this.workflowsService.getDashboardStats(user.id);
    return {
      success: true,
      message: 'Dashboard stats retrieved successfully',
      data: stats,
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get workflow by ID' })
  @ApiResponse({ status: 200, description: 'Workflow retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async getById(@GetUser() user: IUser, @Param('id') id: string) {
    const workflow = await this.workflowsService.getById(id, user.id);
    return {
      success: true,
      message: 'Workflow retrieved successfully',
      data: workflow,
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new workflow' })
  @ApiResponse({ status: 201, description: 'Workflow created successfully' })
  @ApiResponse({ status: 422, description: 'Validation failed' })
  async create(@GetUser() user: IUser, @Body() dto: CreateWorkflowDto) {
    const workflow = await this.workflowsService.create(dto, user.id);
    return {
      success: true,
      message: 'Workflow created successfully',
      data: workflow,
    };
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an existing workflow' })
  @ApiResponse({ status: 200, description: 'Workflow updated successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async update(
    @GetUser() user: IUser,
    @Param('id') id: string,
    @Body() dto: UpdateWorkflowDto,
  ) {
    const workflow = await this.workflowsService.update(id, user.id, dto);
    return {
      success: true,
      message: 'Workflow updated successfully',
      data: workflow,
    };
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a workflow' })
  @ApiResponse({ status: 200, description: 'Workflow deleted successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async delete(@GetUser() user: IUser, @Param('id') id: string) {
    await this.workflowsService.delete(id, user.id);
    return {
      success: true,
      message: 'Workflow deleted successfully',
      data: null,
    };
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Duplicate an existing workflow' })
  @ApiResponse({ status: 201, description: 'Workflow duplicated successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async duplicate(@GetUser() user: IUser, @Param('id') id: string) {
    const workflow = await this.workflowsService.duplicate(id, user.id);
    return {
      success: true,
      message: 'Workflow duplicated successfully',
      data: workflow,
    };
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update workflow status' })
  @ApiResponse({ status: 200, description: 'Workflow status updated successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async setStatus(
    @GetUser() user: IUser,
    @Param('id') id: string,
    @Body() dto: ToggleStatusDto,
  ) {
    const workflow = await this.workflowsService.toggleStatus(id, user.id, dto);
    return {
      success: true,
      message: 'Workflow status updated successfully',
      data: workflow,
    };
  }

  @Patch(':id/toggle-status')
  @ApiOperation({ summary: 'Toggle workflow status (active/inactive)' })
  @ApiResponse({ status: 200, description: 'Workflow status toggled successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async toggleStatus(
    @GetUser() user: IUser,
    @Param('id') id: string,
    @Body() dto: ToggleStatusDto,
  ) {
    const workflow = await this.workflowsService.toggleStatus(id, user.id, dto);
    return {
      success: true,
      message: 'Workflow status updated successfully',
      data: workflow,
    };
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'Get workflow version history snapshots' })
  @ApiResponse({ status: 200, description: 'Workflow versions retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  async getVersions(@GetUser() user: IUser, @Param('id') id: string) {
    const versions = await this.workflowsService.getVersions(id, user.id);
    return {
      success: true,
      message: 'Workflow versions retrieved successfully',
      data: versions,
    };
  }
}
