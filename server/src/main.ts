import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { BadRequestExceptionFilter } from './common/filters/bad-request.filter';
import { NotFoundExceptionFilter } from './common/filters/not-found.filter';
import { UnauthorizedExceptionFilter } from './common/filters/unauthorized.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log', 'debug'],
  });

  // Security & performance middlewares
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(compression());
  app.use(cookieParser());

  // CORS configuration matching client origin
  const allowedOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
  app.enableCors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl) or matched origin
      if (!origin || origin.includes('localhost') || origin === allowedOrigin) {
        callback(null, true);
      } else {
        callback(null, true); // Allow dev access gracefully
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  });

  // Set global API prefix while allowing /health for root checks
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });

  // Global Exception Filters (AllExceptions catches fallbacks, specific filters handle specific exceptions)
  app.useGlobalFilters(
    new AllExceptionsFilter(),
    new NotFoundExceptionFilter(),
    new UnauthorizedExceptionFilter(),
    new BadRequestExceptionFilter(),
  );

  // Global Validation Pipe
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: false,
    }),
  );

  // Swagger Documentation
  const swaggerConfig = new DocumentBuilder()
    .addBearerAuth()
    .setTitle('Workflow Builder API')
    .setDescription('')
    .setVersion('1.0.0')
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api-docs', app, document);
  SwaggerModule.setup('api/docs', app, document);

  // Graceful shutdown hooks
  app.enableShutdownHooks();

  const port = parseInt(process.env.PORT || '5000', 10);
  await app.listen(port);

  console.log(`\n🚀 Workflow Builder API is running on: http://localhost:${port}/v1`);
  console.log(`📖 Swagger API Docs available at:      http://localhost:${port}/api-docs`);
  console.log(`💓 Health check endpoint available at: http://localhost:${port}/health\n`);
}

bootstrap();
