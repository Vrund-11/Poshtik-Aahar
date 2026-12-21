import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

// Load .env from workspace root
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const envSchema = z.object({
  PORT: z.coerce.number().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().optional(),
  REDIS_URL: z.string().optional().default('redis://localhost:6379'),
  USE_MEMORY_CACHE: z.enum(['true', 'false']).optional().default('false'),
  DISABLE_RATE_LIMIT: z.enum(['true', 'false']).optional().default('false'),
  JWT_ACCESS_SECRET: z.string().min(1, 'JWT_ACCESS_SECRET is required'),
  JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET is required'),
  JWT_ACCESS_EXPIRY: z.string().default('15m'),
  JWT_REFRESH_EXPIRY: z.string().default('30d'),
  AUTH_PEPPER: z.string().min(1, 'AUTH_PEPPER is required'),
  PASSWORD_RESET_SECRET: z.string().min(1, 'PASSWORD_RESET_SECRET is required'),
  CUSTOMER_APP_URL: z.string().optional().default('http://localhost:3000'),
  PARTNER_APP_URL: z.string().optional().default('http://localhost:8000'),
  ADMIN_APP_URL: z.string().optional().default('http://localhost:7070'),
  WEB_APP_URL: z.string().optional().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().optional().default(''),
  ADMIN_EMAIL: z.string().optional().default('admin@foodmart.com'),
  ADMIN_PASSWORD: z.string().optional(),
  ENCRYPTION_KEY: z.string().optional().default('foodmart_dev_aes256_key_32bytes!'),
  TRUST_PROXY: z.enum(['true', 'false']).optional().default('false'),
  ALLOW_MOCK_PAYMENTS: z.enum(['true', 'false']).optional().default('false'),
  ENABLE_TEST_REFUNDS: z.enum(['true', 'false']).optional().default('false'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional().default('mailto:support@postikkaaharr.in'),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().optional(),
  R2_PUBLIC_URL: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM: z.string().optional().default('noreply@foodmart.com'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production') {
  const minSecretChecks: Array<[string, string]> = [
    ['JWT_ACCESS_SECRET', env.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', env.JWT_REFRESH_SECRET],
    ['AUTH_PEPPER', env.AUTH_PEPPER],
    ['PASSWORD_RESET_SECRET', env.PASSWORD_RESET_SECRET],
    ['ENCRYPTION_KEY', env.ENCRYPTION_KEY],
  ];
  for (const [name, val] of minSecretChecks) {
    if (!val || val.length < 32) {
      console.error(`❌ Production secret ${name} must be at least 32 characters`);
      process.exit(1);
    }
  }
  if (env.ENCRYPTION_KEY === 'foodmart_dev_aes256_key_32bytes!') {
    console.error('❌ Refusing to boot in production with default dev ENCRYPTION_KEY');
    process.exit(1);
  }
  if (env.DISABLE_RATE_LIMIT === 'true') {
    console.error('Refusing to boot in production with DISABLE_RATE_LIMIT=true');
    process.exit(1);
  }
  if (env.ALLOW_MOCK_PAYMENTS === 'true') {
    console.error('❌ Refusing to boot in production with ALLOW_MOCK_PAYMENTS=true');
    process.exit(1);
  }
}

export const isMockPaymentsAllowed = (): boolean =>
  env.NODE_ENV === 'development' && env.ALLOW_MOCK_PAYMENTS === 'true';

export type Env = z.infer<typeof envSchema>;
