import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { NodeTypesService } from './node-types.service';

@ApiTags('Node Types')
@Controller('node-types')
export class NodeTypesController {
  constructor(
    @Inject(NodeTypesService) private readonly nodeTypesService: NodeTypesService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'List all available node type definitions' })
  @ApiResponse({ status: 200, description: 'Node types retrieved successfully' })
  async getAll() {
    const data = await this.nodeTypesService.getAll();
    return {
      success: true,
      message: 'Node types retrieved successfully',
      data,
    };
  }

  @Public()
  @Get(':type')
  @ApiOperation({ summary: 'Get a specific node type definition by its type key' })
  @ApiResponse({ status: 200, description: 'Node type retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Node type definition not found' })
  async getByType(@Param('type') type: string) {
    const data = await this.nodeTypesService.getByType(type);
    return {
      success: true,
      message: 'Node type retrieved successfully',
      data,
    };
  }
}
