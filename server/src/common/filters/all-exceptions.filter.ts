import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

interface MongoErrorLike {
  code?: number;
  name?: string;
  message?: string;
  stack?: string;
  path?: string;
  keyPattern?: Record<string, number>;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected internal error occurred';
    let errors: unknown = undefined;

    const err = exception as MongoErrorLike;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const obj = res as Record<string, unknown>;
        message = (obj.message as string) || exception.message;
        errors = obj.errors;
      }
    } else if (err?.code === 11000) {
      // MongoDB duplicate key error
      status = HttpStatus.CONFLICT;
      const field = Object.keys(err.keyPattern || {})[0] || 'field';
      message = `A record with this ${field} already exists`;
      errors = [{ field, message }];
    } else if (err?.name === 'CastError') {
      status = HttpStatus.BAD_REQUEST;
      message = `Invalid ID format for ${err.path}`;
    } else if (err?.name === 'ValidationError') {
      status = HttpStatus.BAD_REQUEST;
      message = err.message || 'Validation error';
    } else if (err?.message) {
      message = err.message;
    }

    if (status >= 500) {
      this.logger.error(`Unhandled Exception: ${err?.message || String(exception)}`, err?.stack);
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      message: Array.isArray(message) ? message[0] : message,
      ...(errors ? { errors } : {}),
      data: null,
    });
  }
}
