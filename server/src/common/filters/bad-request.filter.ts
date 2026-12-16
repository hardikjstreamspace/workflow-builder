import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
} from '@nestjs/common';
import { Response } from 'express';

interface DeveloperError {
  key?: string;
  error_type: string;
  actual_error: string;
  display_error: string;
}

@Catch(BadRequestException)
export class BadRequestExceptionFilter implements ExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const resPayload = exception.getResponse();
    const payloadObj =
      typeof resPayload === 'object' && resPayload !== null
        ? (resPayload as Record<string, unknown>)
        : {};
    const rawMessage = payloadObj.message || exception.message;

    const messages = Array.isArray(rawMessage) ? rawMessage : [rawMessage];

    const errors: Array<{ field: string; message: string }> = [];
    const developerErrors: DeveloperError[] = [];

    for (const msg of messages) {
      if (typeof msg === 'string') {
        const parts = msg.split('&&&');
        if (parts.length > 2) {
          developerErrors.push({
            key: parts[1],
            error_type: 'system',
            actual_error: parts[0] ?? '',
            display_error: parts[2] ?? '',
          });
          errors.push({ field: parts[1] ?? 'field', message: parts[2] ?? '' });
        } else if (parts.length === 2) {
          developerErrors.push({
            key: parts[1],
            error_type: 'ui',
            actual_error: parts[0] ?? '',
            display_error: parts[0] ?? '',
          });
          errors.push({ field: parts[1] ?? 'field', message: parts[0] ?? '' });
        } else {
          // Standard validation pipe message (e.g. "email must be an email")
          const firstWord = msg.split(' ')[0] || 'field';
          developerErrors.push({
            key: firstWord,
            error_type: 'validation',
            actual_error: msg,
            display_error: msg,
          });
          errors.push({ field: firstWord, message: msg });
        }
      } else {
        errors.push({ field: 'unknown', message: String(msg) });
      }
    }

    const firstMsg =
      developerErrors[0]?.display_error ||
      errors[0]?.message ||
      'Validation failed';

    response.status(422).json({
      success: false,
      statusCode: 422,
      message: firstMsg,
      errors,
      developer_errors: developerErrors,
    });
  }
}
