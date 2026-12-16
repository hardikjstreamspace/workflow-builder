import { Controller, Get, Inject, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthService) private readonly healthService: HealthService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Check API service and infrastructure connectivity' })
  @ApiResponse({ status: 200, description: 'Service is healthy or degraded' })
  @ApiResponse({ status: 503, description: 'Service is down' })
  check(@Res() res: Response) {
    const health = this.healthService.checkHealth();
    const httpStatus = health.status === 'down' ? 503 : 200;

    return res.status(httpStatus).json({
      success: health.status !== 'down',
      message: `Service is ${health.status}`,
      data: health,
    });
  }
}
