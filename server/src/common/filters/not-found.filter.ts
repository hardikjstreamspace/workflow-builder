import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  NotFoundException,
} from '@nestjs/common';
import { Response } from 'express';

@Catch(NotFoundException)
export class NotFoundExceptionFilter implements ExceptionFilter {
  catch(exception: NotFoundException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const resPayload = exception.getResponse();
    const payloadObj =
      typeof resPayload === 'object' && resPayload !== null
        ? (resPayload as Record<string, unknown>)
        : {};
    const message = (payloadObj.message as string) || exception.message || 'Resource not found';

    const displayMsg = Array.isArray(message) ? message[0] : message;

    response.status(404).json({
      success: false,
      statusCode: 404,
      message: displayMsg,
      data: null,
    });
  }
}
