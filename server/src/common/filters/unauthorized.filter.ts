import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  UnauthorizedException,
} from '@nestjs/common';
import { Response } from 'express';

@Catch(UnauthorizedException)
export class UnauthorizedExceptionFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const resPayload = exception.getResponse();
    const payloadObj =
      typeof resPayload === 'object' && resPayload !== null
        ? (resPayload as Record<string, unknown>)
        : {};
    const message =
      (payloadObj.message as string) ||
      exception.message ||
      'Authentication required';

    const displayMsg = Array.isArray(message) ? message[0] : message;

    response.status(401).json({
      success: false,
      statusCode: 401,
      message: displayMsg,
      data: null,
    });
  }
}
