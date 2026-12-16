import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import configuration from './config/configuration';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { ExecutionsModule } from './modules/executions/executions.module';
import { NodeTypesModule } from './modules/node-types/node-types.module';
import { WorkflowsModule } from './modules/workflows/workflows.module';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        uri: configService.get<string>(
          'mongodb.uri',
          'mongodb://admin:password123@localhost:27017/workflow_builder?authSource=admin',
        ),
      }),
      inject: [ConfigService],
    }),
    RedisModule,
    AuthModule,
    WorkflowsModule,
    ExecutionsModule,
    NodeTypesModule,
    HealthModule,
  ],
})
export class AppModule {}
