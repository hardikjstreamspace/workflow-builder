import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WorkflowsModule } from '../workflows/workflows.module';
import { ExecutionsController } from './executions.controller';
import { ExecutionsService } from './executions.service';
import { Execution, ExecutionSchema } from './schemas/execution.schema';

@Module({
  imports: [MongooseModule.forFeature([{ name: Execution.name, schema: ExecutionSchema }]), WorkflowsModule],
  controllers: [ExecutionsController],
  providers: [ExecutionsService],
})
export class ExecutionsModule {}
