import type { User } from '@workflow-builder/shared';

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export {};
