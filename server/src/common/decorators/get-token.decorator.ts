import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const GetAuthToken = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest();
    const authorization =
      request.headers?.authorization ||
      request.headers?.Authorization ||
      '';
    if (authorization.startsWith('Bearer ')) {
      return authorization.slice(7);
    }
    return authorization;
  },
);
