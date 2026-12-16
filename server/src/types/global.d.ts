declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined;
    NODE_ENV?: string;
    PORT?: string;
    MONGODB_URI?: string;
    REDIS_URL?: string;
    JWT_ACCESS_SECRET?: string;
    JWT_REFRESH_SECRET?: string;
    JWT_ACCESS_EXPIRY?: string;
    JWT_REFRESH_EXPIRY?: string;
    CORS_ORIGIN?: string;
  }

  interface Process {
    env: ProcessEnv;
    cwd(): string;
    exit(code?: number): never;
    uptime(): number;
    loadEnvFile?(path?: string): void;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }
}

declare const process: NodeJS.Process;
