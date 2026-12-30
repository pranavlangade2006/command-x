import { z } from 'zod';

export const databaseUrl = z.string().refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === 'mysql:' && url.pathname === '/command_x_db' &&
      !!url.hostname && !!url.username && !!url.password &&
      decodeURIComponent(url.username).toLowerCase() !== 'root' &&
      !!decodeURIComponent(url.password) && !url.search && !url.hash &&
      (!url.port || Number(url.port) > 0);
  } catch {
    return false;
  }
}, 'Expected a dedicated MySQL account for command_x_db');

const settings = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  DATABASE_URL: databaseUrl,
  JWT_SECRET: z.string().min(43).max(256),
  ACCESS_TTL_SECONDS: z.coerce.number().int().min(1).max(900).default(600),
  REFRESH_TTL_SECONDS: z.coerce.number().int().min(60).max(2592000).default(604800),
  MYSQL_PUBLIC_KEY: z.string().optional(),
  FRONTEND_ORIGIN: z.string().refine(value => {
    const url = URL.parse(value);
    return url && ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  }).default('http://localhost:3000'),
  WS_PING_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  WS_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  WS_SESSION_CHECK_MS: z.coerce.number().int().min(500).max(30000).default(5000),
  WS_EVENTS_PER_MINUTE: z.coerce.number().int().min(1).max(2000).default(120),
  WS_CONNECTIONS_PER_MINUTE: z.coerce.number().int().min(1).max(2000).default(90),
  RATE_LIMIT: z.coerce.number().int().positive().default(100),
  RATE_WINDOW_MS: z.coerce.number().int().positive().default(60000),
});

export type Environment = z.infer<typeof settings>;

export function validateEnvironment(input: Record<string, unknown>): Environment {
  const result = settings.safeParse(input);
  if (!result.success) {
    const keys = result.error.issues.map(issue => issue.path.join('.'));
    throw new Error('Invalid environment variables: ' + keys.join(', '));
  }
  return result.data;
}

export function requireDevelopment(url: string | undefined, env = process.env): URL {
  if (env.NODE_ENV !== 'development' || env.ALLOW_DEV_DB_WRITES !== 'true'
    || !databaseUrl.safeParse(url).success) {
    throw new Error('An approved development connection is required');
  }
  return new URL(url!);
}
