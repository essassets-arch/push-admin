import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4400),
  HOST: z.string().default('127.0.0.1'),
  WORKER_MODE: z.enum(['all', 'api', 'worker']).default('all'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  DATABASE_URL: z.string().min(10),
  REDIS_URL: z.string().default('redis://127.0.0.1:6385'),
  REDIS_DISABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  APP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'APP_ENCRYPTION_KEY must be 64 hex chars (32 bytes)'),
  JWT_ACCESS_TTL_SEC: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_REFRESH_TTL_SEC: z.coerce.number().int().min(3600).max(2592000).default(604800),
  CORS_ALLOWED_ORIGINS: z.string().default('http://127.0.0.1:3400,http://localhost:3400'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  FIREBASE_PROJECT_ID: z.string().default('ess-multigame-notifications'),
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional().default(''),
  FCM_DRY_RUN: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  ALLOW_DEV_UNATTESTED_REGISTRATION: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  DEV_ATTESTATION_TOKEN: z.string().optional().default(''),
  INSTALLATION_CREDENTIAL_TTL_SEC: z.coerce.number().int().min(300).max(604800).default(86400),
  MEDIA_UPLOAD_DIR: z.string().optional().default(''),
  PUBLIC_MEDIA_BASE_URL: z.string().optional().default(''),
  GOOGLE_PLAY_REPORTS_BUCKET: z.string().optional().default(''),
  APPLE_STORE_CONNECT_ISSUER_ID: z.string().optional().default(''),
  APPLE_STORE_CONNECT_KEY_ID: z.string().optional().default(''),
  APPLE_STORE_CONNECT_PRIVATE_KEY_PATH: z.string().optional().default(''),
  APPLE_STORE_CONNECT_VENDOR_NUMBER: z.string().optional().default(''),
  APPLE_APP_ID_MAP_JSON: z.string().optional().default(''),
  STORE_DOWNLOADS_SYNC_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  STORE_DOWNLOADS_SYNC_INTERVAL_HOURS: z.coerce.number().int().min(1).max(24).default(6),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cachedEnv: AppEnv | null = null;

export function getAppEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    if (parsed.data.REDIS_DISABLED) {
      throw new Error('REDIS_DISABLED=true is strictly forbidden in production (BullMQ requires Redis).');
    }
    if (!parsed.data.COOKIE_SECURE) {
      throw new Error('COOKIE_SECURE=true is mandatory in production.');
    }
    if (parsed.data.ALLOW_DEV_UNATTESTED_REGISTRATION) {
      throw new Error(
        'ALLOW_DEV_UNATTESTED_REGISTRATION=true is strictly forbidden in production (use Firebase App Check / Play Integrity).',
      );
    }
    if (
      parsed.data.JWT_ACCESS_SECRET.includes('CHANGE_ME') ||
      parsed.data.JWT_REFRESH_SECRET.includes('CHANGE_ME')
    ) {
      throw new Error('Placeholder JWT secrets detected in production environment.');
    }
  }
  if (
    parsed.data.ALLOW_DEV_UNATTESTED_REGISTRATION &&
    parsed.data.DEV_ATTESTATION_TOKEN.trim().length < 24
  ) {
    throw new Error(
      'DEV_ATTESTATION_TOKEN (minimum 24 chars) is required when ALLOW_DEV_UNATTESTED_REGISTRATION=true.',
    );
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetAppEnvCache(): void {
  cachedEnv = null;
}
